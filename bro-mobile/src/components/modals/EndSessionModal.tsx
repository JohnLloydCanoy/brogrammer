import { Modal, StyleSheet, Text, View } from "react-native";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import {
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../settings/SettingsPixelControls";

interface EndSessionModalProps {
  visible: boolean;
  projectName: string;
  uiTheme?: UiThemeId;
  onCancel: () => void;
  onConfirmEnd: () => void;
  onDisconnectLocally: () => void;
}

export function EndSessionModal({
  visible,
  projectName,
  uiTheme = DEFAULT_UI_THEME,
  onCancel,
  onConfirmEnd,
  onDisconnectLocally,
}: EndSessionModalProps) {
  const palette = resolveHomeTheme(uiTheme);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={[styles.scrim, { backgroundColor: palette.scrim }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.elevated,
              borderColor: palette.dangerBorder,
            },
          ]}
        >
          <View style={styles.header}>
            <SettingsGorillaMark color={palette.gorillaFill} width={20} height={22} />
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              End Brogrammer Session?
            </Text>
          </View>

          <View
            style={[
              styles.detailRow,
              {
                backgroundColor: palette.well,
                borderColor: palette.borderSubtle,
              },
            ]}
          >
            <Text style={[styles.detailKey, { color: palette.textMuted }]}>PROJECT</Text>
            <Text
              style={[styles.detailVal, { color: palette.textPrimary }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {projectName}
            </Text>
          </View>

          <Text style={[styles.body, { color: palette.textSecondary }]}>
            This stops active commands and shuts down the host daemon for {projectName}. Saved
            agent chat history will be preserved.
          </Text>

          <View style={styles.actions}>
            <SettingsMonoButton
              label="Cancel"
              variant="secondary"
              size="dock"
              flex={0.9}
              onPress={onCancel}
              palette={palette}
            />
            <SettingsMonoButton
              label="End Session"
              variant="danger"
              size="dock"
              flex={1.25}
              onPress={onConfirmEnd}
              palette={palette}
            />
          </View>

          <View style={[styles.localSection, { borderTopColor: palette.borderSubtle }]}>
            <Text style={[styles.localHint, { color: palette.textMuted }]}>
              Host asleep or unreachable? Unpair locally right away—your Settings and Gemini API
              key are preserved.
            </Text>
            <SettingsMonoButton
              label="Disconnect / Unpair Locally"
              variant="secondary"
              size="md"
              fullWidth
              onPress={onDisconnectLocally}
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
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  detailKey: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
    flexShrink: 0,
  },
  detailVal: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
    textAlign: "right",
  },
  body: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  localSection: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 10,
  },
  localHint: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
});
