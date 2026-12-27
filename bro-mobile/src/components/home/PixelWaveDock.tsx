import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { HOME_FONTS, type HomeThemePalette } from "../../constants/homeThemes";
import {
  SKYLINE_COLS,
  SKYLINE_ROWS,
  STATIC_HEIGHTS,
  STATIC_SPARKS,
  VAPOR_ROWS,
  WAVE_TICK_MS,
  createWaveState,
  stepWaveState,
  type GridPoint,
  type VaporRenderRect,
} from "../../services/ui/homeWaveSkyline";

export interface PixelWaveDockProps {
  palette: HomeThemePalette;
  bottomInset: number;
  onStartScan: () => void;
  onFindOnWifi?: () => void;
  active?: boolean;
}

interface DockWaveFrame {
  heights: readonly number[];
  spray: readonly GridPoint[];
  vaporRects: readonly VaporRenderRect[];
}

export function PixelWaveDock({
  palette,
  bottomInset,
  onStartScan,
  onFindOnWifi,
  active = true,
}: PixelWaveDockProps) {
  const { width: screenWidth } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  const waveStateRef = useRef(createWaveState());
  const [frame, setFrame] = useState<DockWaveFrame>(() => ({
    heights: STATIC_HEIGHTS,
    spray: STATIC_SPARKS,
    vaporRects: [],
  }));

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const motionSub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      setReduceMotion(enabled);
    });
    const appSub = AppState.addEventListener("change", (next) => {
      setAppActive(next === "active");
    });
    return () => {
      mounted = false;
      motionSub.remove();
      appSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!active || !appActive || reduceMotion) {
      if (reduceMotion) {
        setFrame({ heights: STATIC_HEIGHTS, spray: STATIC_SPARKS, vaporRects: [] });
      }
      return;
    }

    const runStep = () => {
      const next = stepWaveState(waveStateRef.current);
      waveStateRef.current = next.state;
      setFrame({
        heights: next.heights,
        spray: next.spray,
        vaporRects: next.vaporRects,
      });
    };

    runStep();
    const timer = setInterval(runStep, WAVE_TICK_MS);
    return () => clearInterval(timer);
  }, [active, appActive, reduceMotion]);

  const skylineHeight = Math.round(screenWidth * (SKYLINE_ROWS / SKYLINE_COLS));
  const vaporHeight = Math.round(screenWidth * (VAPOR_ROWS / SKYLINE_COLS));

  return (
    <View style={styles.bottomDock}>
      <View style={[styles.skylineWrap, { width: screenWidth, height: skylineHeight }]}>
        <Svg
          width={screenWidth}
          height={vaporHeight}
          viewBox={`0 0 ${SKYLINE_COLS} ${VAPOR_ROWS}`}
          style={styles.vaporLayer}
          pointerEvents="none"
        >
          {frame.vaporRects.map((vr, i) => (
            <Rect
              key={`v-${i}`}
              x={vr.x}
              y={vr.y}
              width={vr.size}
              height={vr.size}
              fill={palette.vaporColor}
              opacity={vr.opacity}
            />
          ))}
        </Svg>

        <Svg
          width={screenWidth}
          height={skylineHeight}
          viewBox={`0 0 ${SKYLINE_COLS} ${SKYLINE_ROWS}`}
          style={styles.skyline}
        >
          {frame.heights.map((h, x) => (
            <Rect
              key={`e-${x}`}
              x={x}
              y={SKYLINE_ROWS - h}
              width={1}
              height={1}
              fill={palette.borderDefault}
            />
          ))}
          {frame.spray.map((s, i) => (
            <Rect
              key={`sp-${i}`}
              x={s.x}
              y={s.y}
              width={1}
              height={1}
              fill={palette.borderDefault}
            />
          ))}
        </Svg>
      </View>

      <View
        style={[
          styles.dockBand,
          { paddingBottom: 18 + bottomInset },
        ]}
      >
        <View style={styles.btnRow}>
          <Pressable
            onPress={onStartScan}
            accessibilityRole="button"
            accessibilityLabel="Open QR scanner"
            style={({ pressed }) => [
              styles.scanBtn,
              {
                backgroundColor: pressed ? palette.accentPressed : palette.accent,
              },
            ]}
          >
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
              <Path
                d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"
                stroke={palette.onAccent}
                strokeWidth={2.2}
              />
              <Rect
                x={9}
                y={9}
                width={6}
                height={6}
                stroke={palette.onAccent}
                strokeWidth={2.2}
              />
            </Svg>
            <Text style={[styles.scanLabel, { color: palette.onAccent }]}>
              SCAN PAIRING QR
            </Text>
          </Pressable>

          {onFindOnWifi ? (
            <Pressable
              onPress={onFindOnWifi}
              accessibilityRole="button"
              accessibilityLabel="Find on Wi-Fi"
              style={({ pressed }) => [
                styles.wifiBtn,
                {
                  borderColor: palette.borderDefault,
                  backgroundColor: pressed ? palette.elevated : "transparent",
                },
              ]}
            >
              <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0"
                  stroke={palette.textPrimary}
                  strokeWidth={2.2}
                />
                <Circle cx={12} cy={20} r={1} fill={palette.textPrimary} />
              </Svg>
              <Text style={[styles.wifiLabel, { color: palette.textPrimary }]}>
                WI-FI
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bottomDock: {
    width: "100%",
    flexShrink: 0,
  },
  skylineWrap: {
    position: "relative",
    flexShrink: 0,
  },
  vaporLayer: {
    position: "absolute",
    left: 0,
    bottom: 0,
    zIndex: 1,
  },
  skyline: {
    position: "relative",
    zIndex: 2,
  },
  dockBand: {
    backgroundColor: "transparent",
    paddingHorizontal: 18,
    paddingTop: 20,
  },
  btnRow: {
    flexDirection: "row",
    gap: 10,
  },
  scanBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  scanLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    letterSpacing: 0.84,
  },
  wifiBtn: {
    minHeight: 52,
    borderRadius: 4,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  wifiLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    letterSpacing: 0.72,
  },
});
