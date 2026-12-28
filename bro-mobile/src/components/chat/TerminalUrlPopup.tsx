import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { rewriteLocalhostUrlForHost } from "../../services/session/terminalUrls";
import { CopyButton } from "../ui";

export interface TerminalUrlPopupProps {
  url: string | null;
  hostIp?: string;
  uiTheme?: UiThemeId;
  onClose: () => void;
}

/** Floating overlay card for a tapped terminal URL (zero layout impact on xterm). */
export function TerminalUrlPopup({
  url,
  hostIp,
  uiTheme = DEFAULT_UI_THEME,
  onClose,
}: TerminalUrlPopupProps) {
  const palette = resolveHomeTheme(uiTheme);
  const [openError, setOpenError] = useState<string | null>(null);

  useEffect(() => {
    setOpenError(null);
  }, [url]);

  if (!url) {
    return null;
  }

  const lanUrl = rewriteLocalhostUrlForHost(url, hostIp);

  async function handleOpen(targetUrl: string) {
    setOpenError(null);
    try {
      await Linking.openURL(targetUrl);
    } catch (err) {
      setOpenError(
        err instanceof Error && err.message
          ? err.message
          : "Could not open link on this device.",
      );
    }
  }

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.elevated,
          borderColor: palette.borderAccent,
        },
      ]}
      accessibilityRole="summary"
    >
      <View style={styles.headerRow}>
        <Ionicons name="link-outline" size={16} color={palette.accent} />
        <Text
          numberOfLines={2}
          ellipsizeMode="tail"
          style={[styles.urlText, { color: palette.textPrimary }]}
        >
          {url}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss link popup"
          hitSlop={8}
          onPress={onClose}
          style={({ pressed }) => [styles.closeBtn, pressed ? styles.pressed : undefined]}
        >
          <Ionicons name="close" size={18} color={palette.textMuted} />
        </Pressable>
      </View>

      {openError ? (
        <Text style={[styles.errorText, { color: palette.dangerText }]}>{openError}</Text>
      ) : null}

      <View style={styles.actionsRow}>
        <CopyButton
          text={url}
          label="Copy"
          outlined
          uiTheme={uiTheme}
          accessibilityLabel="Copy link"
          style={styles.copyChip}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open link"
          onPress={() => void handleOpen(url)}
          style={({ pressed }) => [
            styles.actionChip,
            {
              backgroundColor: pressed ? palette.accentPressed : palette.accent,
              borderColor: palette.accent,
            },
          ]}
        >
          <Ionicons name="open-outline" size={13} color={palette.onAccent} />
          <Text style={[styles.chipText, { color: palette.onAccent }]}>OPEN</Text>
        </Pressable>

        {lanUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open link via PC IP"
            onPress={() => void handleOpen(lanUrl)}
            style={({ pressed }) => [
              styles.actionChip,
              {
                backgroundColor: palette.infoMuted,
                borderColor: palette.info,
              },
              pressed ? styles.pressed : undefined,
            ]}
          >
            <Ionicons name="laptop-outline" size={13} color={palette.infoText} />
            <Text style={[styles.chipText, { color: palette.infoText }]}>
              OPEN VIA PC IP
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    zIndex: 30,
    elevation: 6,
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  urlText: {
    flex: 1,
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 17,
  },
  closeBtn: {
    padding: 2,
  },
  errorText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  copyChip: {
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  pressed: {
    opacity: 0.72,
  },
});
