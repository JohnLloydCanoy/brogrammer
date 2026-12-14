import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { PairConfirmModal } from "../components/modals/PairConfirmModal";
import { Button } from "../components/ui";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { usePairingFlow } from "../hooks/usePairingFlow";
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
  onBack?: () => void;
}

export function ScanningScreen({
  onPaired,
  initialError = null,
  retentionHours,
  onOpenSettings,
  onBack,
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
  } = usePairingFlow({ initialError, retentionHours, onPaired });

  const [cameraViewport, setCameraViewport] = useState<CameraViewportSize>({ width: 0, height: 0 });
  const [alignment, setAlignment] = useState<QrScanAlignment>(IDLE_QR_ALIGNMENT);
  const staleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { bottomInset, safeArea } = useBottomInset();

  function clearAlignmentResetTimer() {
    if (staleTimerRef.current !== null) {
      clearTimeout(staleTimerRef.current);
      staleTimerRef.current = null;
    }
  }

  useEffect(() => clearAlignmentResetTimer, []);

  useEffect(() => {
    if (busy || pendingPair !== null) {
      clearAlignmentResetTimer();
    }
  }, [busy, pendingPair]);

  useEffect(() => {
    if (!onBack) {
      return;
    }
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (pendingPair !== null) {
        return false;
      }
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, pendingPair]);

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
    <View style={COMMON_UI.screen}>
      {!permission?.granted ? (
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
        <View style={styles.cameraWrapper} onLayout={handleCameraLayout}>
          <CameraView
            style={StyleSheet.absoluteFill}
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
            </View>
          ) : null}
          {busy ? (
            <View style={[StyleSheet.absoluteFill, styles.busyOverlay]}>
              <ActivityIndicator size="large" color={COLORS.info} />
              <Text style={styles.busyText}>Verifying host over LAN...</Text>
            </View>
          ) : null}
        </View>
      )}

      <View style={[styles.topOverlay, { top: safeArea.paddingTop + 8 }]} pointerEvents="box-none">
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back to Home"
            hitSlop={8}
            style={({ pressed }) => [
              styles.circleIconButton,
              pressed ? styles.circleIconButtonPressed : undefined,
            ]}
          >
            <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.circleIconSpacer} />
        )}
        {onOpenSettings ? (
          <Pressable
            onPress={onOpenSettings}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
            style={({ pressed }) => [
              styles.circleIconButton,
              pressed ? styles.circleIconButtonPressed : undefined,
            ]}
          >
            <Ionicons name="settings-outline" size={22} color={COLORS.textPrimary} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={[COMMON_UI.errorBanner, styles.errorOverlay, { top: safeArea.paddingTop + 60 }]}>
          <Text style={COMMON_UI.errorText}>{error}</Text>
        </View>
      ) : null}

      {permission?.granted ? (
        <View style={[styles.bottomOverlay, { bottom: 24 + bottomInset }]} pointerEvents="box-none">
          <Pressable
            onPress={handleManualScanPress}
            disabled={!scanVisual.canScan}
            accessibilityRole="button"
            accessibilityLabel="Scan QR code"
            accessibilityState={{ disabled: !scanVisual.canScan, busy }}
            style={({ pressed }) => [
              styles.scanIconButton,
              {
                borderColor: scanVisual.canScan ? COLORS.qrAligned : COLORS.overlayBorder,
              },
              !scanVisual.canScan ? styles.scanIconButtonDisabled : undefined,
              pressed && scanVisual.canScan ? styles.scanIconButtonPressed : undefined,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={COLORS.textPrimary} />
            ) : (
              <Ionicons
                name="scan-outline"
                size={28}
                color={scanVisual.canScan ? COLORS.qrAligned : COLORS.textPrimary}
              />
            )}
          </Pressable>
        </View>
      ) : null}

      <PairConfirmModal
        pending={pendingPair}
        saving={confirming}
        onCancel={cancelPendingPair}
        onConfirm={() => void confirmPendingPair()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topOverlay: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  circleIconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.overlayPill,
    borderColor: COLORS.overlayBorder,
    borderWidth: 1,
  },
  circleIconButtonPressed: {
    opacity: 0.72,
  },
  circleIconSpacer: {
    width: 42,
    height: 42,
  },
  errorOverlay: {
    position: "absolute",
    left: 16,
    right: 16,
    padding: 12,
  },
  cameraWrapper: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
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
  bottomOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  scanIconButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.overlayPill,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  scanIconButtonDisabled: {
    opacity: 0.45,
  },
  scanIconButtonPressed: {
    opacity: 0.78,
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
    paddingHorizontal: 24,
    gap: 16,
  },
  permissionText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: "center",
  },
});
