import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { COLORS, COMMON_UI } from "./src/theme";
import { useAppBoot } from "./src/hooks/useAppBoot";
import { ChatScreen } from "./src/screens/ChatScreen";
import { ScanningScreen } from "./src/screens/ScanningScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";

export default function App() {
  const {
    booting,
    paired,
    bootError,
    settings,
    settingsLoadError,
    autoStartListening,
    handlePaired,
    handleUnpair,
    handleSaveSettings,
    handleClearApiKey,
    handleClearBackupApiKey,
    handleTestApiKey,
  } = useAppBoot();
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (booting) {
    return (
      <View style={COMMON_UI.centeredScreen}>
        <ActivityIndicator size="large" color={COLORS.info} />
        <Text style={styles.subtitle}>Checking saved laptop pairing...</Text>
        <StatusBar style="light" />
      </View>
    );
  }

  if (!paired) {
    return (
      <>
        <ScanningScreen
          initialError={bootError}
          retentionHours={settings.conversationRetentionHours}
          onOpenSettings={() => setSettingsOpen(true)}
          onPaired={handlePaired}
        />
        <SettingsScreen
          visible={settingsOpen}
          settings={settings}
          loadError={settingsLoadError}
          onSave={handleSaveSettings}
          onTestApiKey={handleTestApiKey}
          onClearApiKey={handleClearApiKey}
          onClearBackupApiKey={handleClearBackupApiKey}
          onClose={() => setSettingsOpen(false)}
        />
        <StatusBar style="light" />
      </>
    );
  }

  return (
    <ChatScreen
      paired={paired}
      settings={settings}
      settingsLoadError={settingsLoadError}
      autoStartListening={autoStartListening}
      onUnpair={() => void handleUnpair()}
      onSaveSettings={handleSaveSettings}
      onTestApiKey={handleTestApiKey}
      onClearApiKey={handleClearApiKey}
      onClearBackupApiKey={handleClearBackupApiKey}
    />
  );
}

const styles = StyleSheet.create({
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: "center",
  },
});
