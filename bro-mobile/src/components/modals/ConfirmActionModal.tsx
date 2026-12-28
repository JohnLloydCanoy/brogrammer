import { useEffect, useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { computeRemainingSeconds } from "../../services/ui/reviewHelpers";
import type { ConfirmRequestMessage } from "../../types/protocol";
import { SettingsMonoButton } from "../settings/SettingsPixelControls";

interface ConfirmActionModalProps {
  request: ConfirmRequestMessage | null;
  uiTheme?: UiThemeId;
  onRespond: (actionId: string, approved: boolean) => void;
}

export function ConfirmActionModal({
  request,
  uiTheme = DEFAULT_UI_THEME,
  onRespond,
}: ConfirmActionModalProps) {
  const [remaining, setRemaining] = useState(0);
  const palette = resolveHomeTheme(uiTheme);

  useEffect(() => {
    if (!request) {
      setRemaining(0);
      return;
    }
    const startedAt = Date.now();
    setRemaining(request.expires_in_sec);
    const interval = setInterval(() => {
      const next = computeRemainingSeconds(request.expires_in_sec, Date.now() - startedAt);
      setRemaining(next);
      if (next <= 0) {
        clearInterval(interval);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [request]);

  if (!request) {
    return null;
  }

  const expired = remaining <= 0;
  const statusBorder = expired ? palette.dangerBorder : palette.warning;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => onRespond(request.action_id, false)}
    >
      <View style={[styles.scrim, { backgroundColor: palette.scrim }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.elevated,
              borderColor: statusBorder,
            },
          ]}
        >
          <View style={styles.header}>
            <Ionicons name="warning-outline" size={20} color={statusBorder} />
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              Approve Destructive Action?
            </Text>
            <View
              style={[
                styles.timerBadge,
                {
                  backgroundColor: expired ? palette.dangerMuted : palette.warningMuted,
                  borderColor: statusBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.timerText,
                  { color: expired ? palette.dangerText : palette.warningText },
                ]}
              >
                {remaining}s
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.reasonBox,
              {
                backgroundColor: palette.well,
                borderColor: palette.borderSubtle,
              },
            ]}
          >
            <Text style={[styles.reasonText, { color: palette.textPrimary }]}>
              {request.reason}
            </Text>
          </View>

          <View style={styles.actions}>
            <SettingsMonoButton
              label="Deny"
              variant="secondary"
              size="dock"
              flex={1}
              onPress={() => onRespond(request.action_id, false)}
              palette={palette}
            />
            <SettingsMonoButton
              label="Approve"
              variant="danger"
              size="dock"
              flex={1}
              disabled={expired}
              onPress={() => onRespond(request.action_id, true)}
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
  timerBadge: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexShrink: 0,
  },
  timerText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  reasonBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
  },
  reasonText: {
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
