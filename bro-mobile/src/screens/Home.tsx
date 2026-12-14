import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { COLORS, COMMON_UI } from "../theme";

export interface HomeProps {
  onStartScan: () => void;
  onOpenSettings?: () => void;
  error?: string | null;
}

export function Home({ onStartScan, onOpenSettings, error = null }: HomeProps) {
  const { bottomInset, safeArea } = useBottomInset();

  return (
    <View
      style={[
        COMMON_UI.screen,
        styles.container,
        { paddingTop: safeArea.paddingTop + 8, paddingBottom: 16 + bottomInset },
      ]}
    >
      <View style={styles.topBar}>
        {onOpenSettings ? (
          <Pressable
            onPress={onOpenSettings}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
            style={({ pressed }) => [
              styles.settingsButton,
              pressed ? styles.pressed : undefined,
            ]}
          >
            <Ionicons name="settings-outline" size={22} color={COLORS.textPrimary} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={[COMMON_UI.errorBanner, styles.errorBox]}>
          <Text style={COMMON_UI.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.center}>
        <Pressable
          onPress={onStartScan}
          accessibilityRole="button"
          accessibilityLabel="Open QR scanner"
          style={({ pressed }) => [
            styles.scanButton,
            pressed ? styles.scanButtonPressed : undefined,
          ]}
        >
          <Text style={styles.scanButtonText}>SCAN</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
  },
  topBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    minHeight: 42,
  },
  settingsButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.72,
  },
  errorBox: {
    marginTop: 12,
    padding: 12,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scanButton: {
    width: 144,
    height: 144,
    borderRadius: 72,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  scanButtonPressed: {
    opacity: 0.82,
  },
  scanButtonText: {
    color: COLORS.textOnAccent,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
});
