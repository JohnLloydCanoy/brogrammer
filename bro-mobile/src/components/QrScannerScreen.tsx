import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import { pairWithHost, parsePairingQR, probePairingHost } from "../services/api";
import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "../services/layout";
import { confirmPendingPairing, type PendingPairingTarget } from "../services/pairingFlow";
import {
  ALIGNMENT_HOLD_MS,
  IDLE_QR_ALIGNMENT,
  computeScanFrameRect,
  evaluateQrScanDetection,
  getScanFrameVisualState,
  type CameraViewportSize,
  type QrScanAlignment,
} from "../services/qrScanner";
import type { PairVerifyResponse, PairingQR } from "../types/protocol";
import { PairConfirmModal } from "./PairConfirmModal";
import { Button } from "./ui";

interface QrScannerScreenProps {
  onPaired: (
    qr: PairingQR,
    verified: PairVerifyResponse,
    options?: { pairingConfirmed: boolean },
  ) => void;
  initialError?: string | null;
  retentionHours?: number;
  onOpenSettings?: () => void;
}

export function QrScannerScreen({
  onPaired,
  initialError = null,
  retentionHours,
  onOpenSettings,
}: QrScannerScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingPair, setPendingPair] = useState<PendingPairingTarget | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [ip, setIp] = useState("");
  const [port, setPort] = useState("8765");
  const [key, setKey] = useState("");
  const [cameraViewport, setCameraViewport] = useState<CameraViewportSize>({
    width: 0,
    height: 0,
  });
  const [alignment, setAlignment] = useState<QrScanAlignment>(IDLE_QR_ALIGNMENT);
  const staleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardVisible = useKeyboardVisible();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);
  const bottomPadding = 12 + getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);

  function clearAlignmentResetTimer() {
    if (staleTimerRef.current !== null) {
      clearTimeout(staleTimerRef.current);
      staleTimerRef.current = null;
    }
  }

  useEffect(() => clearAlignmentResetTimer, []);

  useEffect(() => {
    if (manualMode) {
      clearAlignmentResetTimer();
      setAlignment(IDLE_QR_ALIGNMENT);
      return;
    }
    if (busy || pendingPair !== null) {
      clearAlignmentResetTimer();
    }
  }, [manualMode, busy, pendingPair]);

  async function attemptPair(qr: PairingQR) {
    setBusy(true);
    setError(null);
    try {
      const verified = await pairWithHost(qr, { maxAgeHours: retentionHours });
      onPaired(qr, verified, { pairingConfirmed: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setBusy(false);
    }
  }

  async function probeQrForConfirmation(qr: PairingQR) {
    setBusy(true);
    setError(null);
    try {
      const verified = await probePairingHost(qr, { maxAgeHours: retentionHours });
      setPendingPair({ qr, host: verified });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPair() {
    if (!pendingPair || confirming) {
      return;
    }
    setConfirming(true);
    setError(null);
    try {
      const outcome = await confirmPendingPairing(pendingPair);
      setPendingPair(null);
      onPaired(outcome.qr, outcome.host, { pairingConfirmed: outcome.pairingConfirmed });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save pairing.");
      setPendingPair(null);
    } finally {
      setConfirming(false);
    }
  }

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
    const frame = computeScanFrameRect(cameraViewport);
    setAlignment(evaluateQrScanDetection(result, frame));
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
    void probeQrForConfirmation(alignment.qr);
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

  function handleManualSubmit() {
    if (busy) {
      return;
    }
    try {
      const qr = parsePairingQR(JSON.stringify({ ip, port: Number(port), key }));
      void attemptPair(qr);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid host details.");
    }
  }

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { paddingTop: safeArea.paddingTop, paddingBottom: bottomPadding },
      ]}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Pair with Laptop</Text>
        {onOpenSettings ? (
          <Pressable style={styles.settingsBtn} onPress={onOpenSettings}>
            <Text style={styles.settingsBtnText}>Settings</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.subtitle}>
        Run `brogrammer start` on your laptop, align the QR inside the square until it turns green,
        then tap Scan.
      </Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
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
            style={styles.input}
            placeholder="Host IP (e.g. 192.168.1.53)"
            placeholderTextColor="#64748B"
            autoCapitalize="none"
            value={ip}
            onChangeText={setIp}
          />
          <TextInput
            style={styles.input}
            placeholder="Port (8765)"
            placeholderTextColor="#64748B"
            keyboardType="number-pad"
            value={port}
            onChangeText={setPort}
          />
          <TextInput
            style={styles.input}
            placeholder="64-char API key"
            placeholderTextColor="#64748B"
            autoCapitalize="none"
            secureTextEntry
            value={key}
            onChangeText={setKey}
          />
          <Pressable style={styles.primaryBtn} onPress={handleManualSubmit} disabled={busy}>
            <Text style={styles.primaryBtnText}>{busy ? "Pairing..." : "Connect"}</Text>
          </Pressable>
        </ScrollView>
      ) : !permission?.granted ? (
        <View style={styles.permissionBox}>
          <Text style={styles.permissionText}>
            Camera access is required to scan the Brogrammer pairing QR code.
          </Text>
          <Pressable style={styles.primaryBtn} onPress={() => void requestPermission()}>
            <Text style={styles.primaryBtnText}>Grant Camera Access</Text>
          </Pressable>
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
              <View style={styles.overlayLayer} pointerEvents="none">
                <View style={[styles.scrim, { top: 0, left: 0, right: 0, height: scanFrame.y }]} />
                <View
                  style={[
                    styles.scrim,
                    { top: scanFrame.y + scanFrame.size, left: 0, right: 0, bottom: 0 },
                  ]}
                />
                <View
                  style={[
                    styles.scrim,
                    { top: scanFrame.y, left: 0, width: scanFrame.x, height: scanFrame.size },
                  ]}
                />
                <View
                  style={[
                    styles.scrim,
                    {
                      top: scanFrame.y,
                      left: scanFrame.x + scanFrame.size,
                      right: 0,
                      height: scanFrame.size,
                    },
                  ]}
                />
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
              <View style={styles.busyOverlay}>
                <ActivityIndicator size="large" color="#38BDF8" />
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

      <Pressable style={styles.secondaryBtn} onPress={() => setManualMode((v) => !v)}>
        <Text style={styles.secondaryBtnText}>
          {manualMode ? "Use QR Scanner" : "Enter Host Manually"}
        </Text>
      </Pressable>

      <PairConfirmModal
        pending={pendingPair}
        saving={confirming}
        onCancel={() => setPendingPair(null)}
        onConfirm={() => void handleConfirmPair()}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0B0F17",
    paddingHorizontal: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
    gap: 12,
  },
  title: {
    color: "#F8FAFC",
    fontSize: 24,
    fontWeight: "700",
  },
  settingsBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  settingsBtnText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  subtitle: {
    color: "#94A3B8",
    fontSize: 14,
    marginBottom: 16,
  },
  errorBox: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 13,
  },
  cameraWrapper: {
    flex: 1,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#111827",
    marginBottom: 12,
  },
  camera: {
    flex: 1,
  },
  overlayLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  scrim: {
    position: "absolute",
    backgroundColor: "rgba(11, 19, 43, 0.58)",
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
    backgroundColor: "rgba(11, 19, 43, 0.85)",
    borderColor: "rgba(148, 163, 184, 0.35)",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  hintPillAligned: {
    borderColor: "rgba(34, 197, 94, 0.65)",
  },
  hintText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  hintTextAligned: {
    color: "#86EFAC",
  },
  scanActionRow: {
    marginBottom: 4,
  },
  busyOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(11, 15, 23, 0.78)",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  busyText: {
    color: "#E2E8F0",
    fontSize: 14,
  },
  permissionBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  permissionText: {
    color: "#CBD5E1",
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
  input: {
    backgroundColor: "#1E293B",
    color: "#F8FAFC",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  primaryBtnText: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "600",
  },
  secondaryBtn: {
    paddingVertical: 12,
    alignItems: "center",
  },
  secondaryBtnText: {
    color: "#38BDF8",
    fontSize: 14,
    fontWeight: "500",
  },
});
