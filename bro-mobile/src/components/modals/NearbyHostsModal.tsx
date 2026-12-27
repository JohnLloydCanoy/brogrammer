import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PixelGridBackground } from "../home/PixelGridBackground";
import {
  SettingsDockHorizon,
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../settings/SettingsPixelControls";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import type { DiscoveredHostConnectResult } from "../../hooks/usePairingFlow";
import { formatShortTlsFingerprint } from "../../services/network/tlsPinning";
import { getKeyboardAvoidingConfig } from "../../services/ui/layout";
import {
  buildPinSlotCells,
  getBeaconKey,
  sanitizePinInput,
} from "../../services/ui/nearbyRadar";
import type { DiscoveryBeacon } from "../../types/protocol";
import { NearbySonarRadar } from "./NearbySonarRadar";

export interface NearbyHostsModalProps {
  visible: boolean;
  available: boolean;
  beacons: readonly DiscoveryBeacon[];
  busy: boolean;
  error: string | null;
  uiTheme?: UiThemeId;
  onRefresh: () => void;
  onClose: () => void;
  onClearError: () => void;
  onSelectHost: (beacon: DiscoveryBeacon) => Promise<DiscoveredHostConnectResult>;
  onSubmitPin: (beacon: DiscoveryBeacon, pin: string) => Promise<boolean>;
}

export function NearbyHostsModal({
  visible,
  available,
  beacons,
  busy,
  error,
  uiTheme = DEFAULT_UI_THEME,
  onRefresh,
  onClose,
  onClearError,
  onSelectHost,
  onSubmitPin,
}: NearbyHostsModalProps) {
  const palette = resolveHomeTheme(uiTheme);
  const { bottomInset, safeArea } = useBottomInset();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);

  const [pinTarget, setPinTarget] = useState<DiscoveryBeacon | null>(null);
  const [pin, setPin] = useState("");
  const [pinFocused, setPinFocused] = useState(false);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (!visible) {
      setPinTarget(null);
      setPin("");
      setPinFocused(false);
      setHighlightedKey(null);
      return;
    }
    onRefreshRef.current();
  }, [visible]);

  const handleHostPress = async (beacon: DiscoveryBeacon) => {
    if (busy) {
      return;
    }
    onClearError();
    const outcome = await onSelectHost(beacon);
    if (outcome.status === "pin_required") {
      setPinTarget(beacon);
      setPin("");
      setHighlightedKey(null);
    } else if (outcome.status === "pending_confirm") {
      setPinTarget(null);
      setPin("");
      setHighlightedKey(null);
      onClose();
    }
  };

  const handlePinSubmit = async () => {
    if (!pinTarget || busy || pin.length !== 6) {
      return;
    }
    const ok = await onSubmitPin(pinTarget, pin);
    if (ok) {
      setPinTarget(null);
      setPin("");
      onClose();
    }
  };

  const handleBack = () => {
    if (busy) {
      return;
    }
    onClearError();
    setPinTarget(null);
    setPin("");
  };

  const handleRefresh = () => {
    onClearError();
    onRefresh();
  };

  const isPinView = available && pinTarget !== null;
  const isCentered = !available || (available && !pinTarget && beacons.length === 0);
  const title = isPinView ? "Enter Pairing PIN" : "Nearby Hosts";
  const pinSlots = buildPinSlotCells(pin, pinFocused);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        if (!busy) {
          if (pinTarget) {
            handleBack();
          } else {
            onClose();
          }
        }
      }}
    >
      <KeyboardAvoidingView
        style={[styles.root, { backgroundColor: palette.canvas }]}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <PixelGridBackground lineColor={palette.heroGrid} />

        <View
          style={[
            styles.topBar,
            {
              paddingTop: safeArea.paddingTop + 6,
              borderBottomColor: palette.borderSubtle,
            },
          ]}
        >
          <Pressable
            disabled={busy}
            onPress={isPinView ? handleBack : onClose}
            accessibilityRole="button"
            accessibilityLabel={isPinView ? "Back" : "Close"}
            hitSlop={8}
            style={({ pressed }) => [
              styles.navBtn,
              {
                backgroundColor: pressed && !busy ? palette.card : palette.well,
                borderColor: pressed && !busy ? palette.borderStrong : palette.borderDefault,
                opacity: busy ? 0.42 : 1,
              },
            ]}
          >
            <Ionicons
              name={isPinView ? "chevron-back" : "close"}
              size={20}
              color={palette.textPrimary}
            />
          </Pressable>

          <View style={styles.headerTitleWrap}>
            <SettingsGorillaMark color={palette.gorillaFill} width={16} height={18} />
            <Text style={[styles.headerTitle, { color: palette.textPrimary }]} numberOfLines={1}>
              {title}
            </Text>
          </View>

          {available && !isPinView ? (
            <Pressable
              disabled={busy}
              onPress={handleRefresh}
              accessibilityRole="button"
              accessibilityLabel="Refresh"
              hitSlop={8}
              style={({ pressed }) => [
                styles.navBtn,
                {
                  backgroundColor: pressed && !busy ? palette.card : palette.well,
                  borderColor: pressed && !busy ? palette.borderStrong : palette.borderDefault,
                  opacity: busy ? 0.42 : 1,
                },
              ]}
            >
              <Ionicons name="refresh" size={18} color={palette.textPrimary} />
            </Pressable>
          ) : (
            <View style={styles.navSpacer} />
          )}
        </View>

        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={[
            styles.bodyContent,
            isCentered ? styles.bodyCentered : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {!available ? (
            <View style={styles.unavailableView}>
              <SettingsGorillaMark color={palette.gorillaFill} width={64} height={72} />
              <Text style={[styles.unavailableTitle, { color: palette.textPrimary }]}>
                LAN Discovery Unavailable
              </Text>
              <Text style={[styles.unavailableCopy, { color: palette.textSecondary }]}>
                LAN discovery requires a rebuilt Brogrammer Dev Client and is unavailable in Expo
                Go or older builds. Rebuild the Dev Client or scan the QR code instead.
              </Text>
            </View>
          ) : pinTarget ? (
            <View style={styles.pinView}>
              <View
                style={[
                  styles.targetCard,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <View style={styles.targetTop}>
                  <Text style={[styles.targetTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                    {pinTarget.project_name}
                  </Text>
                  <View
                    style={[
                      styles.targetBadge,
                      { backgroundColor: palette.successMuted },
                    ]}
                  >
                    <Text style={[styles.targetBadgeText, { color: palette.successText }]}>
                      PIN REQ
                    </Text>
                  </View>
                </View>
                <Text style={[styles.targetMeta, { color: palette.textSecondary }]}>
                  {pinTarget.host_name} · {pinTarget.ip}:{pinTarget.port}
                </Text>
                {pinTarget.tls_fp ? (
                  <Text style={[styles.targetMeta, { color: palette.textSecondary }]}>
                    TLS FP: {formatShortTlsFingerprint(pinTarget.tls_fp)}
                  </Text>
                ) : null}
              </View>

              <Text style={[styles.helperText, { color: palette.textSecondary }]}>
                {"Enter the 6-digit PIN shown by "}
                <Text style={styles.monoInline}>brogrammer start</Text>
                {" on your laptop."}
              </Text>

              <View style={styles.pinFieldWrap}>
                <View style={styles.pinSlots} pointerEvents="none">
                  {pinSlots.map((cell) => (
                    <View
                      key={cell.index}
                      style={[
                        styles.pinSlot,
                        {
                          borderWidth: cell.active ? 1.5 : 1,
                          backgroundColor: cell.filled || cell.active ? palette.card : palette.well,
                          borderColor: cell.active
                            ? palette.borderAccent
                            : cell.filled
                              ? palette.borderStrong
                              : palette.borderDefault,
                        },
                      ]}
                    >
                      <Text style={[styles.pinDigit, { color: palette.textPrimary }]}>
                        {cell.digit}
                      </Text>
                    </View>
                  ))}
                </View>
                <TextInput
                  value={pin}
                  onChangeText={(value) => setPin(sanitizePinInput(value))}
                  keyboardType="number-pad"
                  maxLength={6}
                  editable={!busy}
                  autoFocus
                  caretHidden
                  onFocus={() => setPinFocused(true)}
                  onBlur={() => setPinFocused(false)}
                  accessibilityLabel="6-digit pairing PIN"
                  style={styles.pinRealInput}
                />
              </View>

              {error ? (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: palette.dangerMuted,
                      borderColor: palette.dangerBorder,
                    },
                  ]}
                >
                  <Text style={[styles.errorText, { color: palette.dangerText }]}>{error}</Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.radarContainer}>
              <View style={styles.radarStage}>
                <NearbySonarRadar
                  beacons={beacons}
                  compact={beacons.length > 0}
                  busy={busy}
                  highlightedKey={highlightedKey}
                  palette={palette}
                  onHighlight={setHighlightedKey}
                  onSelectHost={(beacon) => void handleHostPress(beacon)}
                />

                {beacons.length === 0 ? (
                  <View style={styles.scanCopy}>
                    <Text style={[styles.scanHeading, { color: palette.textPrimary }]}>
                      Scanning nearby hosts...
                    </Text>
                    <Text style={[styles.scanSub, { color: palette.textSecondary }]}>
                      {"Scanning your Wi-Fi network for Brogrammer hosts. Run "}
                      <Text style={styles.monoInline}>brogrammer start</Text>
                      {" on your laptop."}
                    </Text>
                  </View>
                ) : null}
              </View>

              {error ? (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: palette.dangerMuted,
                      borderColor: palette.dangerBorder,
                    },
                  ]}
                >
                  <Text style={[styles.errorText, { color: palette.dangerText }]}>{error}</Text>
                </View>
              ) : null}

              {beacons.length > 0 ? (
                <View style={styles.hostListSection}>
                  <View style={styles.sectionHead}>
                    <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
                      DETECTED ON WI-FI
                    </Text>
                    <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
                      {beacons.length}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.hostList,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.borderDefault,
                      },
                    ]}
                  >
                    {beacons.map((beacon, index) => {
                      const key = getBeaconKey(beacon);
                      const highlighted = highlightedKey === key;
                      return (
                        <Pressable
                          key={key}
                          disabled={busy}
                          onPress={() => void handleHostPress(beacon)}
                          onPressIn={() => setHighlightedKey(key)}
                          onPressOut={() => setHighlightedKey(null)}
                          accessibilityRole="button"
                          accessibilityLabel={`Connect to ${beacon.project_name} at ${beacon.ip}`}
                          style={({ pressed }) => [
                            styles.hostRow,
                            index > 0
                              ? { borderTopWidth: 1, borderTopColor: palette.borderSubtle }
                              : undefined,
                            highlighted || pressed ? { backgroundColor: palette.card } : undefined,
                            busy ? styles.disabledRow : undefined,
                          ]}
                        >
                          <View style={styles.hostInfo}>
                            <View style={styles.hostNameRow}>
                              <View
                                style={[styles.hostDot, { backgroundColor: palette.success }]}
                              />
                              <Text
                                style={[styles.hostName, { color: palette.textPrimary }]}
                                numberOfLines={1}
                              >
                                {beacon.project_name}
                              </Text>
                            </View>
                            <Text
                              style={[styles.hostMeta, { color: palette.textMuted }]}
                              numberOfLines={1}
                            >
                              {beacon.host_name} · {beacon.ip}:{beacon.port}
                            </Text>
                          </View>
                          <Ionicons
                            name="chevron-forward"
                            size={18}
                            color={palette.textMuted}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>

        <View style={styles.dockFooter}>
          <SettingsDockHorizon palette={palette} />
          <View
            style={[
              styles.footerRow,
              {
                backgroundColor: palette.dockFooterBg,
                borderTopColor: palette.borderSubtle,
                paddingBottom: Math.max(16, bottomInset + 12),
              },
            ]}
          >
            {!available ? (
              <SettingsMonoButton
                label="Close"
                variant="secondary"
                size="dock"
                flex={1}
                onPress={onClose}
                palette={palette}
              />
            ) : isPinView ? (
              <>
                <SettingsMonoButton
                  label="Back"
                  variant="secondary"
                  size="dock"
                  flex={0.9}
                  disabled={busy}
                  onPress={handleBack}
                  palette={palette}
                />
                <SettingsMonoButton
                  label={busy ? "Pairing..." : "Pair"}
                  variant="primary"
                  size="dock"
                  flex={1.2}
                  loading={busy}
                  disabled={busy || pin.length !== 6}
                  onPress={() => void handlePinSubmit()}
                  palette={palette}
                />
              </>
            ) : (
              <>
                <SettingsMonoButton
                  label="Refresh"
                  variant="secondary"
                  size="dock"
                  flex={1}
                  disabled={busy}
                  onPress={handleRefresh}
                  palette={palette}
                />
                <SettingsMonoButton
                  label="Close"
                  variant="secondary"
                  size="dock"
                  flex={0.85}
                  disabled={busy}
                  onPress={onClose}
                  palette={palette}
                />
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 8,
    minHeight: 56,
    borderBottomWidth: 1,
    gap: 8,
  },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  navSpacer: {
    width: 44,
    height: 44,
    flexShrink: 0,
  },
  headerTitleWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minWidth: 0,
  },
  headerTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 20,
    gap: 16,
  },
  bodyCentered: {
    justifyContent: "center",
    alignItems: "center",
  },
  radarContainer: {
    width: "100%",
    gap: 16,
  },
  radarStage: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingTop: 6,
    paddingBottom: 2,
  },
  scanCopy: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  scanHeading: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 18,
    lineHeight: 24,
    textAlign: "center",
  },
  scanSub: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 268,
  },
  monoInline: {
    fontFamily: HOME_FONTS.monoMedium,
  },
  hostListSection: {
    gap: 10,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitle: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.8,
    fontVariant: ["tabular-nums"],
  },
  hostList: {
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  hostRow: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  disabledRow: {
    opacity: 0.42,
  },
  hostInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  hostNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  hostDot: {
    width: 7,
    height: 7,
    borderRadius: 1,
    flexShrink: 0,
  },
  hostName: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 14,
  },
  hostMeta: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    paddingLeft: 15,
    fontVariant: ["tabular-nums"],
  },
  pinView: {
    width: "100%",
    gap: 16,
  },
  targetCard: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 14,
    gap: 6,
  },
  targetTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  targetTitle: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 15,
  },
  targetBadge: {
    borderRadius: 2,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  targetBadgeText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  targetMeta: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
  },
  helperText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  pinFieldWrap: {
    position: "relative",
  },
  pinSlots: {
    flexDirection: "row",
    gap: 8,
  },
  pinSlot: {
    flex: 1,
    height: 54,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  pinDigit: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 20,
    fontVariant: ["tabular-nums"],
  },
  pinRealInput: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
  },
  errorBanner: {
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  errorText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  unavailableView: {
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingVertical: 20,
    paddingHorizontal: 12,
  },
  unavailableTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 18,
    textAlign: "center",
  },
  unavailableCopy: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 280,
  },
  dockFooter: {
    flexShrink: 0,
  },
  footerRow: {
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    gap: 10,
  },
});
