import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { PairConfirmModal } from "../components/modals/PairConfirmModal";
import { Button } from "../components/ui";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { usePairingFlow } from "../hooks/usePairingFlow";
import { getKeyboardAvoidingConfig } from "../services/layout";
import {
  ALIGNMENT_HOLD_MS,
  IDLE_QR_ALIGNMENT,
  computeScanFrameRect,
  evaluateQrScanDetection,
  getScanFrameVisualState,
  type CameraViewportSize,
  type QrScanAlignment,
} from "../services/qrScanner";
import { COLORS, COMMON_UI } from "../theme";
import type { PairVerifyResponse, PairingQR } from "../types/protocol";

export interface ScanningScreenProps {
  onPaired: (
    qr: PairingQR,
    verified: PairVerifyResponse,
    options?: { pairingConfirmed: boolean },
  ) => void;
  initialError?: string | null;
  retentionHours?: number;
  onOpenSettings?: () => void;
}

export function ScanningScreen({
  onPaired,
  initialError = null,
  retentionHours,
  onOpenSettings,
}: ScanningScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const {
    busy,
    confirming,
    pendingPair,
    error,
    probeQr,
    confirmPendingPair,
    cancelPendingPair,
    pairManual,
  } = usePairingFlow({ initialError, retentionHours, onPaired });

  const [manualMode, setManualMode] = useState(false);
  const [manualForm, setManualForm] = useState({ ip: "", port: "8765", key: "" });
  const [cameraViewport, setCameraViewport] = useState<CameraViewportSize>({ width: 0, height: 0 });
  const [alignment, setAlignment] = useState<QrScanAlignment>(IDLE_QR_ALIGNMENT);
  const staleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const { bottomInset, safeArea } = useBottomInset();

  function clearAlignmentResetTimer() {
    if (staleTimerRef.current !== null) {
      clearTimeout(staleTimerRef.current);
      staleTimerRef.current = null;
    }
  }

  useEffect(() => clearAlignmentResetTimer, []);

  useEffect(() => {
    if (manualMode || busy || pendingPair !== null) {
      clearAlignmentResetTimer();
      if (manualMode) {
        setAlignment(IDLE_QR_ALIGNMENT);
      }
    }
  }, [manualMode, busy, pendingPair]);

  function handleCameraLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    setCameraViewport((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height },
    );
  }

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (busy || pendingPair !== null) {
      return;
    }
    setAlignment(evaluateQrScanDetection(result, computeScanFrameRect(cameraViewport)));
    clearAlignmentResetTimer();
    staleTimerRef.current = setTimeout(() => {
      staleTimerRef.current = null;
      setAlignment(IDLE_QR_ALIGNMENT);
    }, ALIGNMENT_HOLD_MS);
  }

  function handleManualScanPress() {
    if (alignment.status !== "aligned" || !alignment.qr || busy || pendingPair !== null) {
      return;
    }
    clearAlignmentResetTimer();
    void probeQr(alignment.qr);
  }

  const scanFrame = computeScanFrameRect(cameraViewport);
  const scanVisual = getScanFrameVisualState(alignment, {
    busy,
    confirming: pendingPair !== null,
  });
  const hintTop =
    scanFrame !== null
      ? scanFrame.y + scanFrame.size + 44 <= cameraViewport.height
        ? scanFrame.y + scanFrame.size + 12
        : Math.max(8, scanFrame.y - 36)
      : 0;
  const scrimRects = scanFrame
    ? [
        { top: 0, left: 0, right: 0, height: scanFrame.y },
        { top: scanFrame.y + scanFrame.size, left: 0, right: 0, bottom: 0 },
        { top: scanFrame.y, left: 0, width: scanFrame.x, height: scanFrame.size },
        {
          top: scanFrame.y,
          left: scanFrame.x + scanFrame.size,
          right: 0,
          height: scanFrame.size,
        },
      ]
    : [];

  return (
    <KeyboardAvoidingView
      style={[
        COMMON_UI.screen,
        styles.container,
        { paddingTop: safeArea.paddingTop, paddingBottom: 12 + bottomInset },
      ]}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Pair with Laptop</Text>
        {onOpenSettings ? (
          <Pressable
            onPress={onOpenSettings}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
            style={({ pressed }) => [
              styles.settingsButton,
              pressed ? styles.settingsButtonPressed : undefined,
            ]}
          >
            <Ionicons name="settings-outline" size={22} color={COLORS.textBody} />
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.subtitle}>
        Run `brogrammer start` on your laptop, align the QR inside the square until it turns green,
        then tap Scan.
      </Text>

      {error ? (
        <View style={[COMMON_UI.errorBanner, styles.errorBox]}>
          <Text style={COMMON_UI.errorText}>{error}</Text>
        </View>
      ) : null}

      {manualMode ? (
        <ScrollView
          style={styles.formScroll}
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TextInput
            style={COMMON_UI.input}
            placeholder="Host IP (e.g. 192.168.1.53)"
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            value={manualForm.ip}
            onChangeText={(ip) => setManualForm((prev) => ({ ...prev, ip }))}
          />
          <TextInput
            style={COMMON_UI.input}
            placeholder="Port (8765)"
            placeholderTextColor={COLORS.textSubtle}
            keyboardType="number-pad"
            value={manualForm.port}
            onChangeText={(port) => setManualForm((prev) => ({ ...prev, port }))}
          />
          <TextInput
            style={COMMON_UI.input}
            placeholder="64-char API key"
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            secureTextEntry
            value={manualForm.key}
            onChangeText={(key) => setManualForm((prev) => ({ ...prev, key }))}
          />
          <Button
            label={busy ? "Pairing..." : "Connect"}
            variant="primary"
            fullWidth
            loading={busy}
            disabled={busy}
            onPress={() => void pairManual(manualForm.ip, manualForm.port, manualForm.key)}
          />
        </ScrollView>
      ) : !permission?.granted ? (
        <View style={styles.permissionBox}>
          <Text style={styles.permissionText}>
            Camera access is required to scan the Brogrammer pairing QR code.
          </Text>
          <Button
            label="Grant Camera Access"
            variant="primary"
            onPress={() => void requestPermission()}
          />
        </View>
      ) : (
        <>
          <View style={styles.cameraWrapper} onLayout={handleCameraLayout}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={busy || pendingPair !== null ? undefined : handleBarcodeScanned}
            />
            {scanFrame !== null && !busy ? (
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                {scrimRects.map((rect, index) => (
                  <View key={index} style={[styles.scrim, rect]} />
                ))}
                <View
                  style={[
                    styles.scanSquare,
                    {
                      left: scanFrame.x,
                      top: scanFrame.y,
                      width: scanFrame.size,
                      height: scanFrame.size,
                      borderColor: scanVisual.borderColor,
                      backgroundColor: scanVisual.fillTint,
                      borderWidth: alignment.status === "aligned" ? 3 : 2,
                    },
                  ]}
                >
                  {[
                    styles.cornerTopLeft,
                    styles.cornerTopRight,
                    styles.cornerBottomLeft,
                    styles.cornerBottomRight,
                  ].map((cornerStyle, index) => (
                    <View
                      key={index}
                      style={[
                        styles.cornerAccent,
                        cornerStyle,
                        { borderColor: scanVisual.borderColor },
                      ]}
                    />
                  ))}
                </View>
                <View style={[styles.hintRow, { top: hintTop }]}>
                  <View
                    style={[
                      styles.hintPill,
                      alignment.status === "aligned" ? styles.hintPillAligned : undefined,
                    ]}
                  >
                    <Text
                      style={[
                        styles.hintText,
                        alignment.status === "aligned" ? styles.hintTextAligned : undefined,
                      ]}
                    >
                      {alignment.message}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}
            {busy ? (
              <View style={[StyleSheet.absoluteFill, styles.busyOverlay]}>
                <ActivityIndicator size="large" color={COLORS.info} />
                <Text style={styles.busyText}>Verifying host over LAN...</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.scanActionRow}>
            <Button
              label="Scan"
              variant="primary"
              fullWidth
              loading={busy}
              disabled={!scanVisual.canScan}
              onPress={handleManualScanPress}
            />
          </View>
        </>
      )}

      <Button
        label={manualMode ? "Use QR Scanner" : "Enter Host Manually"}
        variant="ghost"
        fullWidth
        onPress={() => setManualMode((v) => !v)}
      />

      <PairConfirmModal
        pending={pendingPair}
        saving={confirming}
        onCancel={cancelPendingPair}
        onConfirm={() => void confirmPendingPair()}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
    gap: 12,
  },
  settingsButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  settingsButtonPressed: {
    opacity: 0.72,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 24,
    fontWeight: "700",
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginBottom: 16,
  },
  errorBox: {
    padding: 12,
    marginBottom: 14,
  },
  cameraWrapper: {
    flex: 1,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: COLORS.surfaceCard,
    marginBottom: 12,
  },
  camera: {
    flex: 1,
  },
  scrim: {
    position: "absolute",
    backgroundColor: COLORS.overlayCamera,
  },
  scanSquare: {
    position: "absolute",
    borderRadius: 12,
  },
  cornerAccent: {
    position: "absolute",
    width: 24,
    height: 24,
  },
  cornerTopLeft: {
    top: -2,
    left: -2,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 12,
  },
  cornerTopRight: {
    top: -2,
    right: -2,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 12,
  },
  cornerBottomLeft: {
    bottom: -2,
    left: -2,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 12,
  },
  cornerBottomRight: {
    bottom: -2,
    right: -2,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 12,
  },
  hintRow: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
  },
  hintPill: {
    backgroundColor: COLORS.overlayPill,
    borderColor: COLORS.overlayBorder,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  hintPillAligned: {
    borderColor: COLORS.overlaySuccessBorder,
  },
  hintText: {
    color: COLORS.textBody,
    fontSize: 12,
    fontWeight: "600",
  },
  hintTextAligned: {
    color: COLORS.successText,
  },
  scanActionRow: {
    marginBottom: 4,
  },
  busyOverlay: {
    backgroundColor: COLORS.overlayCard,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  busyText: {
    color: COLORS.textBody,
    fontSize: 14,
  },
  permissionBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  permissionText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: "center",
  },
  formScroll: {
    flex: 1,
  },
  form: {
    flexGrow: 1,
    gap: 12,
    paddingTop: 12,
    paddingBottom: 16,
  },
});
