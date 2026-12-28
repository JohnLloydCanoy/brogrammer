import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from "react-native-svg";
import { HOME_FONTS, type HomeThemePalette } from "../../constants/homeThemes";
import { reportClientError } from "../../services/core/clientLogger";
import { computeRadarPinPositions } from "../../services/ui/nearbyRadar";
import type { DiscoveryBeacon } from "../../types/protocol";
import { SettingsGorillaMark } from "../settings/SettingsPixelControls";

export interface NearbySonarRadarProps {
  beacons: readonly DiscoveryBeacon[];
  compact: boolean;
  busy: boolean;
  highlightedKey: string | null;
  palette: HomeThemePalette;
  onHighlight: (key: string | null) => void;
  onSelectHost: (beacon: DiscoveryBeacon) => void;
}

const SWEEP_DURATION_MS = 3800;
const PIN_BOX_WIDTH = 92;

export function NearbySonarRadar({
  beacons,
  compact,
  busy,
  highlightedKey,
  palette,
  onHighlight,
  onSelectHost,
}: NearbySonarRadarProps) {
  const radarSize = compact ? 204 : 260;
  const hubSize = compact ? 38 : 44;
  const [reduceMotion, setReduceMotion] = useState(false);
  const sweepAnim = useRef(new Animated.Value(0)).current;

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
    if (reduceMotion) {
      sweepAnim.stopAnimation();
      sweepAnim.setValue(38 / 360);
      return;
    }
    sweepAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(sweepAnim, {
        toValue: 1,
        duration: SWEEP_DURATION_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [reduceMotion, sweepAnim]);

  const pinPositions = useMemo(
    () => computeRadarPinPositions(beacons, radarSize),
    [beacons, radarSize],
  );

  const rotate = sweepAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  return (
    <View style={[styles.wrap, { width: radarSize, height: radarSize }]}>
      <Svg width={radarSize} height={radarSize} viewBox="0 0 260 260">
        <Circle
          cx={130}
          cy={130}
          r={122}
          fill={palette.radarFill}
          stroke={palette.radarRingOuter}
          strokeWidth={1}
        />
        <Circle
          cx={130}
          cy={130}
          r={94}
          fill="none"
          stroke={palette.radarRing}
          strokeWidth={1}
        />
        <Circle
          cx={130}
          cy={130}
          r={66}
          fill="none"
          stroke={palette.radarRing}
          strokeWidth={1}
        />
        <Circle
          cx={130}
          cy={130}
          r={38}
          fill="none"
          stroke={palette.radarRing}
          strokeWidth={1}
        />
        <Path
          d="M130 4v10M130 246v10M4 130h10M246 130h10"
          stroke={palette.borderDefault}
          strokeWidth={1}
        />
        <Rect x={70} y={56} width={4} height={4} fill={palette.borderStrong} />
        <Rect x={196} y={168} width={4} height={4} fill={palette.borderStrong} />
        <Rect x={86} y={196} width={4} height={4} fill={palette.success} />
      </Svg>

      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}
      >
        <Svg width={radarSize} height={radarSize} viewBox="0 0 260 260">
          <Defs>
            <LinearGradient
              id="nearbySweepGrad"
              x1="130"
              y1="130"
              x2="232"
              y2="56"
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0%" stopColor={palette.radarSweepA} stopOpacity="1" />
              <Stop offset="100%" stopColor={palette.accent} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Path
            d="M130 130 L130 8 A122 122 0 0 1 236 69 Z"
            fill="url(#nearbySweepGrad)"
          />
          <Line
            x1={130}
            y1={130}
            x2={236}
            y2={69}
            stroke={palette.accent}
            strokeWidth={1.5}
            strokeOpacity={0.82}
          />
        </Svg>
      </Animated.View>

      <View
        pointerEvents="none"
        style={[
          styles.hub,
          {
            width: hubSize,
            height: hubSize,
            borderRadius: hubSize / 2,
            backgroundColor: palette.accent,
          },
        ]}
      >
        <SettingsGorillaMark
          color={palette.onAccent}
          width={compact ? 17 : 20}
          height={compact ? 19 : 22}
        />
      </View>

      {beacons.length > 0 ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {pinPositions.map(({ key, beacon, left, top }) => {
            const highlighted = highlightedKey === key;
            return (
              <View
                key={key}
                pointerEvents="box-none"
                style={[
                  styles.pinAnchor,
                  {
                    left: left - PIN_BOX_WIDTH / 2,
                    top: top - 24,
                    width: PIN_BOX_WIDTH,
                  },
                ]}
              >
                <Pressable
                  disabled={busy}
                  onPress={() => onSelectHost(beacon)}
                  onPressIn={() => onHighlight(key)}
                  onPressOut={() => onHighlight(null)}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${beacon.project_name} at ${beacon.ip}`}
                  style={styles.pinBtn}
                >
                  <View
                    style={[
                      styles.pinDot,
                      {
                        backgroundColor: highlighted ? palette.accent : palette.textPrimary,
                        borderColor: palette.canvas,
                        transform: [{ scale: highlighted ? 1.08 : 1 }],
                      },
                    ]}
                  >
                    <Ionicons name="laptop-outline" size={16} color={palette.onAccent} />
                  </View>
                  <View
                    style={[
                      styles.pinLabelBox,
                      {
                        backgroundColor: palette.canvas,
                        borderColor: highlighted ? palette.borderAccent : palette.borderDefault,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.pinLabelText,
                        { color: highlighted ? palette.accentText : palette.textPrimary },
                      ]}
                    >
                      {beacon.project_name}
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  hub: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  pinAnchor: {
    position: "absolute",
    alignItems: "center",
  },
  pinBtn: {
    alignItems: "center",
    gap: 4,
  },
  pinDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  pinLabelBox: {
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 4,
    paddingHorizontal: 8,
    maxWidth: PIN_BOX_WIDTH,
  },
  pinLabelText: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    lineHeight: 12,
  },
});
