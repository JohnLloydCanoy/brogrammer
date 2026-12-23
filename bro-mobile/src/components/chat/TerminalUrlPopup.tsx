import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CopyButton } from "../ui";
import { rewriteLocalhostUrlForHost } from "../../services/session/terminalUrls";
import { COLORS, TYPOGRAPHY } from "../../theme";

export interface TerminalUrlPopupProps {
  url: string | null;
  hostIp?: string;
  onClose: () => void;
}

/** Floating overlay card for a tapped terminal URL (zero layout impact on xterm). */
export function TerminalUrlPopup({ url, hostIp, onClose }: TerminalUrlPopupProps) {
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
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.headerRow}>
        <Ionicons name="link-outline" size={16} color={COLORS.accent} />
        <Text selectable numberOfLines={2} ellipsizeMode="middle" style={styles.urlText}>
          {url}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss link popup"
          hitSlop={8}
          onPress={onClose}
          style={({ pressed }) => [styles.closeBtn, pressed ? styles.pressed : undefined]}
        >
          <Ionicons name="close" size={18} color={COLORS.textMuted} />
        </Pressable>
      </View>

      {openError ? <Text style={styles.errorText}>{openError}</Text> : null}

      <View style={styles.actionsRow}>
        <CopyButton
          text={url}
          label="Copy"
          accessibilityLabel="Copy link"
          style={styles.actionChip}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open link"
          onPress={() => void handleOpen(url)}
          style={({ pressed }) => [styles.actionChip, styles.openChip, pressed ? styles.pressed : undefined]}
        >
          <Ionicons name="open-outline" size={13} color={COLORS.textOnAccent} />
          <Text style={styles.openText}>Open</Text>
        </Pressable>

        {lanUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open link via PC IP"
            onPress={() => void handleOpen(lanUrl)}
            style={({ pressed }) => [styles.actionChip, pressed ? styles.pressed : undefined]}
          >
            <Ionicons name="laptop-outline" size={13} color={COLORS.info} />
            <Text style={styles.lanText}>Open via PC IP</Text>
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
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  urlText: {
    flex: 1,
    color: COLORS.textPrimary,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 12,
    lineHeight: 16,
  },
  closeBtn: {
    padding: 2,
  },
  errorText: {
    color: COLORS.dangerTint,
    fontSize: 11,
    lineHeight: 15,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  actionChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  openChip: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  openText: {
    color: COLORS.textOnAccent,
    fontSize: 12,
    fontWeight: "700",
  },
  lanText: {
    color: COLORS.info,
    fontSize: 12,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.72,
  },
});
