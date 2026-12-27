import { Modal, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { SettingsMonoButton } from "../settings/SettingsPixelControls";

export interface FailureModalProps {
  message: string | null;
  title?: string;
  closeLabel?: string;
  uiTheme?: UiThemeId;
  onClose: () => void;
}

/** Universal dialog modal for displaying a failure message with a single Close button. */
export function FailureModal({
  message,
  title = "Error",
  closeLabel = "Close",
  uiTheme = DEFAULT_UI_THEME,
  onClose,
}: FailureModalProps) {
  const normalizedMessage = message?.trim() ?? "";
  const palette = resolveHomeTheme(uiTheme);

  return (
    <Modal
      visible={normalizedMessage.length > 0}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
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
            <Ionicons
              name="alert-circle-outline"
              size={20}
              color={palette.dangerBorder}
            />
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              {title}
            </Text>
          </View>
          <Text style={[styles.message, { color: palette.textSecondary }]}>
            {normalizedMessage}
          </Text>
          <SettingsMonoButton
            label={closeLabel}
            variant="secondary"
            size="dock"
            fullWidth
            onPress={onClose}
            palette={palette}
          />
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
    padding: 16,
    gap: 12,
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
  message: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
});
