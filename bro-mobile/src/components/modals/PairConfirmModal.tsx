import { Modal, StyleSheet, Text, View } from "react-native";
import {
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../settings/SettingsPixelControls";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import type { PendingPairingTarget } from "../../services/network/pairingFlow";

interface PairConfirmModalProps {
  pending: PendingPairingTarget | null;
  saving: boolean;
  uiTheme?: UiThemeId;
  onCancel: () => void;
  onConfirm: () => void;
}

export function PairConfirmModal({
  pending,
  saving,
  uiTheme = DEFAULT_UI_THEME,
  onCancel,
  onConfirm,
}: PairConfirmModalProps) {
  const palette = resolveHomeTheme(uiTheme);
  const sessionCount = pending?.host.sessions.length ?? 0;

  return (
    <Modal
      visible={pending !== null}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!saving) {
          onCancel();
        }
      }}
    >
      <View style={[styles.scrim, { backgroundColor: palette.scrim }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.elevated,
              borderColor: palette.borderAccent,
            },
          ]}
        >
          <View style={styles.header}>
            <SettingsGorillaMark color={palette.gorillaFill} width={20} height={22} />
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              Pair with this Device and Project
            </Text>
          </View>

          {pending ? (
            <View
              style={[
                styles.detailList,
                {
                  backgroundColor: palette.well,
                  borderColor: palette.borderSubtle,
                },
              ]}
            >
              <View style={styles.detailRow}>
                <Text style={[styles.detailKey, { color: palette.textMuted }]}>
                  PROJECT
                </Text>
                <Text
                  style={[styles.detailValSans, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {pending.host.project_name}
                </Text>
              </View>
              <View
                style={[
                  styles.detailRow,
                  { borderTopWidth: 1, borderTopColor: palette.borderSubtle },
                ]}
              >
                <Text style={[styles.detailKey, { color: palette.textMuted }]}>
                  HOST
                </Text>
                <Text
                  style={[styles.detailValMono, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {pending.qr.ip}:{pending.qr.port}
                </Text>
              </View>
              <View
                style={[
                  styles.detailRow,
                  { borderTopWidth: 1, borderTopColor: palette.borderSubtle },
                ]}
              >
                <Text style={[styles.detailKey, { color: palette.textMuted }]}>
                  SAVED SESSIONS
                </Text>
                <Text
                  style={[styles.detailValMono, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {sessionCount}
                </Text>
              </View>
            </View>
          ) : null}

          <Text style={[styles.body, { color: palette.textSecondary }]}>
            Confirm pairing to connect over local Wi-Fi and open the workspace.
          </Text>

          <View style={styles.actions}>
            <SettingsMonoButton
              label="Cancel"
              variant="secondary"
              size="dock"
              flex={0.9}
              disabled={saving}
              onPress={onCancel}
              palette={palette}
            />
            <SettingsMonoButton
              label={saving ? "Pairing..." : "Pair"}
              variant="primary"
              size="dock"
              flex={1.25}
              loading={saving}
              disabled={saving}
              onPress={onConfirm}
              palette={palette}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderWidth: 1,
    borderRadius: 4,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    flex: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
    lineHeight: 21,
  },
  detailList: {
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  detailKey: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
    flexShrink: 0,
  },
  detailValSans: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
    textAlign: "right",
  },
  detailValMono: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 13,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  body: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
});
