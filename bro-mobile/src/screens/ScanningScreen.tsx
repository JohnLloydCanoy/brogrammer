import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { PixelGridBackground } from "../components/home/PixelGridBackground";
import { PairConfirmModal } from "../components/modals/PairConfirmModal";
import {
  SettingsDockHorizon,
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../components/settings/SettingsPixelControls";
import { FailureModal } from "../components/ui";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../constants/homeThemes";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { usePairingFlow } from "../hooks/usePairingFlow";
import { reportClientError } from "../services/core/clientLogger";
import {
  ALIGNMENT_HOLD_MS,
  IDLE_QR_ALIGNMENT,
  computeScanFrameRect,
  computeScrimRects,
  evaluateQrScanDetection,
  getThemedScanFrameVisualState,
  type CameraViewportSize,
  type QrScanAlignment,
} from "../services/network/qrScanner";
import type { PairVerifyResponse, PairingQR } from "../types/protocol";

export interface ScanningScreenProps {
  onPaired: (
    qr: PairingQR,
    verified: PairVerifyResponse,
    options?: { pairingConfirmed: boolean },
  ) => void;
  initialError?: string | null;
  retentionHours?: number;
  uiTheme?: UiThemeId;
  onOpenSettings?: () => void;
  onBack?: () => void;
}

export function ScanningScreen({
  onPaired,
  initialError = null,
  retentionHours,
  uiTheme = DEFAULT_UI_THEME,
  onOpenSettings,
  onBack,
}: ScanningScreenProps) {
  const palette = resolveHomeTheme(uiTheme);
  const [permission, requestPermission] = useCameraPermissions();
  const {
    busy,
    confirming,
    pendingPair,
    error,
    probeQr,
    confirmPendingPair,
    cancelPendingPair,
    clearError,
  } = usePairingFlow({ initialError, retentionHours, onPaired });

  const [cameraViewport, setCameraViewport] = useState<CameraViewportSize>({ width: 0, height: 0 });
  const [alignment, setAlignment] = useState<QrScanAlignment>(IDLE_QR_ALIGNMENT);
  const [reduceMotion, setReduceMotion] = useState(false);
  const scanProgress = useRef(new Animated.Value(0)).current;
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
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setReduceMotion(enabled);
        }
      })
      .catch((err) => {
        reportClientError("ui", "reduceMotion", err, "warn");
      });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      setReduceMotion(enabled);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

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
      if (pendingPair !== null || error !== null) {
        return false;
      }
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, pendingPair, error]);

  const scanFrame = computeScanFrameRect(cameraViewport);
  const scanVisual = getThemedScanFrameVisualState(
    alignment,
    { busy, confirming: pendingPair !== null },
    palette,
  );
  const scrimRects = scanFrame !== null ? computeScrimRects(cameraViewport, scanFrame) : null;

  useEffect(() => {
    if (!permission?.granted || !scanVisual.showScanLine || scanFrame === null) {
      scanProgress.stopAnimation();
      return;
    }
    if (reduceMotion) {
      scanProgress.stopAnimation();
      scanProgress.setValue(0.5);
      return;
    }
    const halfDuration = alignment.status === "aligned" ? 750 : 1200;
    scanProgress.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanProgress, {
          toValue: 1,
          duration: halfDuration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(scanProgress, {
          toValue: 0,
          duration: halfDuration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [permission?.granted, scanVisual.showScanLine, scanFrame === null, reduceMotion, alignment.status, scanProgress]);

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

  const scanLineTranslateY = scanProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [14, Math.max(14, (scanFrame?.size ?? 236) - 16)],
  });

  return (
    <View style={[styles.screen, { backgroundColor: palette.canvas }]}>
      {!permission?.granted ? (
        <View style={styles.permissionScreen}>
          <PixelGridBackground lineColor={palette.heroGrid} />
          <SettingsGorillaMark color={palette.gorillaFill} width={64} height={72} />
          <Text style={[styles.permTitle, { color: palette.textPrimary }]}>
            Camera Access Needed
          </Text>
          <Text style={[styles.permCopy, { color: palette.textSecondary }]}>
            Camera access is required to scan the Brogrammer pairing QR code.
          </Text>
          <View style={styles.permButtonWrap}>
            <SettingsMonoButton
              label="Grant Camera Access"
              variant="primary"
              size="dock"
              fullWidth
              onPress={() => void requestPermission()}
              palette={palette}
            />
          </View>
        </View>
      ) : (
        <View style={styles.cameraWrapper} onLayout={handleCameraLayout}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={busy || pendingPair !== null ? undefined : handleBarcodeScanned}
          />
          {scanFrame !== null && scrimRects !== null && !busy ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <View
                style={[
                  styles.scrimTop,
                  { height: scrimRects.topHeight, backgroundColor: palette.cameraScrim },
                ]}
              />
              <View
                style={[
                  styles.scrimBottom,
                  { top: scrimRects.bottomTop, backgroundColor: palette.cameraScrim },
                ]}
              />
              <View
                style={[
                  styles.scrimLeft,
                  {
                    top: scrimRects.middleTop,
                    height: scrimRects.middleHeight,
                    width: scrimRects.leftWidth,
                    backgroundColor: palette.cameraScrim,
                  },
                ]}
              />
              <View
                style={[
                  styles.scrimRight,
                  {
                    top: scrimRects.middleTop,
                    height: scrimRects.middleHeight,
                    left: scrimRects.rightLeft,
                    backgroundColor: palette.cameraScrim,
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
                    backgroundColor: scanVisual.fillTint,
                  },
                ]}
              >
                <View style={styles.vfHairline} />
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
                {scanVisual.showCrosshair ? (
                  <View style={styles.crosshair}>
                    <View
                      style={[
                        styles.crosshairH,
                        { backgroundColor: palette.textPrimary },
                      ]}
                    />
                    <View
                      style={[
                        styles.crosshairV,
                        { backgroundColor: palette.textPrimary },
                      ]}
                    />
                  </View>
                ) : null}
                {scanVisual.showScanLine ? (
                  <Animated.View
                    style={[
                      styles.scanLine,
                      {
                        backgroundColor: scanVisual.scanLineColor,
                        transform: [{ translateY: scanLineTranslateY }],
                      },
                    ]}
                  />
                ) : null}
              </View>
            </View>
          ) : null}
          {busy ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.busyOverlay,
                { backgroundColor: palette.scrim },
              ]}
            >
              <View
                style={[
                  styles.busyCard,
                  {
                    backgroundColor: palette.elevated,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <ActivityIndicator size="large" color={palette.accent} />
                <Text style={[styles.busyText, { color: palette.textPrimary }]}>
                  Verifying host over LAN...
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      )}

      <View
        style={[styles.topOverlay, { top: safeArea.paddingTop + 6 }]}
        pointerEvents="box-none"
      >
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back to Home"
            hitSlop={8}
            style={({ pressed }) => [
              styles.navBtn,
              {
                backgroundColor: pressed ? palette.elevated : palette.cameraPill,
                borderColor: pressed ? palette.borderStrong : palette.borderDefault,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={20} color={palette.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.navBtnSpacer} />
        )}

        <View
          style={[
            styles.brandChip,
            {
              backgroundColor: palette.cameraPill,
              borderColor: palette.borderDefault,
            },
          ]}
        >
          <SettingsGorillaMark color={palette.gorillaFill} width={16} height={18} />
          <Text style={[styles.brandChipText, { color: palette.textPrimary }]}>
            SCAN TO PAIR
          </Text>
        </View>

        {onOpenSettings ? (
          <Pressable
            onPress={onOpenSettings}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
            style={({ pressed }) => [
              styles.navBtn,
              {
                backgroundColor: pressed ? palette.elevated : palette.cameraPill,
                borderColor: pressed ? palette.borderStrong : palette.borderDefault,
              },
            ]}
          >
            <Ionicons name="settings-outline" size={20} color={palette.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.navBtnSpacer} />
        )}
      </View>

      {permission?.granted ? (
        <View style={styles.dockFooter} pointerEvents="box-none">
          <SettingsDockHorizon palette={palette} backgroundColor={palette.dockFooterBg} />
          <View
            style={[
              styles.dockBand,
              {
                backgroundColor: palette.dockFooterBg,
                borderTopColor: palette.borderSubtle,
                paddingBottom: Math.max(16, bottomInset + 12),
              },
            ]}
          >
            <Pressable
              onPress={handleManualScanPress}
              disabled={!scanVisual.canScan}
              accessibilityRole="button"
              accessibilityLabel="Scan QR code"
              accessibilityState={{ disabled: !scanVisual.canScan, busy }}
              style={({ pressed }) => [
                styles.scanPrimaryBtn,
                {
                  backgroundColor:
                    pressed && scanVisual.canScan ? palette.accentPressed : palette.accent,
                  opacity: scanVisual.canScan ? 1 : 0.42,
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={palette.onAccent} />
              ) : (
                <Ionicons name="scan-outline" size={17} color={palette.onAccent} />
              )}
              <Text style={[styles.scanPrimaryLabel, { color: palette.onAccent }]}>
                SCAN QR CODE
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <PairConfirmModal
        pending={pendingPair}
        saving={confirming}
        uiTheme={uiTheme}
        onCancel={cancelPendingPair}
        onConfirm={() => void confirmPendingPair()}
      />

      <FailureModal message={error} uiTheme={uiTheme} onClose={clearError} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  topOverlay: {
    position: "absolute",
    left: 12,
    right: 12,
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  navBtnSpacer: {
    width: 44,
    height: 44,
  },
  brandChip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  brandChipText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.9,
    fontVariant: ["tabular-nums"],
  },
  cameraWrapper: {
    flex: 1,
  },
  scrimTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  scrimBottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  scrimLeft: {
    position: "absolute",
    left: 0,
  },
  scrimRight: {
    position: "absolute",
    right: 0,
  },
  scanSquare: {
    position: "absolute",
    borderRadius: 4,
  },
  vfHairline: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 4,
  },
  cornerAccent: {
    position: "absolute",
    width: 26,
    height: 26,
  },
  cornerTopLeft: {
    top: -1,
    left: -1,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 4,
  },
  cornerTopRight: {
    top: -1,
    right: -1,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 4,
  },
  cornerBottomLeft: {
    bottom: -1,
    left: -1,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 4,
  },
  cornerBottomRight: {
    bottom: -1,
    right: -1,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: 4,
  },
  crosshair: {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: 14,
    height: 14,
    marginTop: -7,
    marginLeft: -7,
    opacity: 0.45,
  },
  crosshairH: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 6,
    height: 2,
  },
  crosshairV: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 6,
    width: 2,
  },
  scanLine: {
    position: "absolute",
    left: 10,
    right: 10,
    top: 0,
    height: 2,
    opacity: 0.9,
  },
  dockFooter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  dockBand: {
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 16,
  },
  scanPrimaryBtn: {
    minHeight: 48,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  scanPrimaryLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    letterSpacing: 0.7,
    fontVariant: ["tabular-nums"],
  },
  busyOverlay: {
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  busyCard: {
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 18,
    paddingHorizontal: 22,
    alignItems: "center",
    gap: 12,
  },
  busyText: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 12,
    letterSpacing: 0.2,
  },
  permissionScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 16,
  },
  permTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 18,
    textAlign: "center",
  },
  permCopy: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 268,
  },
  permButtonWrap: {
    width: "100%",
    maxWidth: 268,
  },
});
