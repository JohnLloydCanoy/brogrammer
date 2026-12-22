import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, DrawerMenuButton, FailureModal } from "../components/ui";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { COLORS, COMMON_UI, RADII } from "../theme";

export interface UnpairedChatScreenProps {
  onOpenDrawer: () => void;
  onStartPair: () => void;
  error?: string | null;
  onClearError?: () => void;
}

export function UnpairedChatScreen({
  onOpenDrawer,
  onStartPair,
  error = null,
  onClearError,
}: UnpairedChatScreenProps) {
  const { bottomInset, safeArea } = useBottomInset();

  return (
    <View style={COMMON_UI.screen}>
      <View style={[styles.topBar, { paddingTop: safeArea.paddingTop }]}>
        <DrawerMenuButton onPress={onOpenDrawer} />
        <Text style={styles.headerTitle} numberOfLines={1}>
          New Chat
        </Text>
        <View style={styles.rightSpacer} />
      </View>

      <View style={styles.center}>
        <Ionicons name="link-outline" size={40} color={COLORS.accent} />
        <Text style={styles.title}>Pair to start chatting</Text>
        <Text style={styles.subtitle}>
          Connect to your laptop running Brogrammer to send prompts or run commands.
        </Text>
        <Button
          label="Pair with Laptop"
          variant="primary"
          onPress={onStartPair}
          style={styles.pairBtn}
        />
      </View>

      <View style={[styles.composerWrap, { paddingBottom: bottomInset + 10 }]}>
        <View style={styles.lockedComposer}>
          <Text style={styles.lockedText} numberOfLines={1}>
            Pair with laptop to send commands...
          </Text>
          <Ionicons name="lock-closed-outline" size={16} color={COLORS.textSubtle} />
        </View>
      </View>

      {onClearError ? <FailureModal message={error} onClose={onClearError} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    paddingBottom: 6,
    paddingHorizontal: 14,
    backgroundColor: COLORS.bgDeep,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerTitle: {
    color: COLORS.textBody,
    fontSize: 14,
    fontWeight: "600",
  },
  rightSpacer: {
    width: 38,
    height: 38,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 12,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  pairBtn: {
    marginTop: 6,
    paddingHorizontal: 24,
  },
  composerWrap: {
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  lockedComposer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.pill,
    paddingHorizontal: 16,
    paddingVertical: 12,
    opacity: 0.7,
  },
  lockedText: {
    flex: 1,
    color: COLORS.textSubtle,
    fontSize: 14,
  },
});
