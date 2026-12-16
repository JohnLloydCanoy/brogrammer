import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { AppErrorBoundary } from "./src/components/ui";
import { installGlobalErrorReporter } from "./src/services/clientLogger";
import { COLORS, COMMON_UI } from "./src/theme";
import { useAppBoot } from "./src/hooks/useAppBoot";
import { useLocalModelManager } from "./src/hooks/useLocalModelManager";
import { ChatScreen } from "./src/screens/ChatScreen";
import { Home } from "./src/screens/Home";
import { ScanningScreen } from "./src/screens/ScanningScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";

export default function App() {
  useEffect(() => installGlobalErrorReporter(), []);

  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}

function AppContent() {
  const {
    booting,
    paired,
    bootError,
    settings,
    settingsLoadError,
    autoStartListening,
    clearBootError,
    handlePaired,
    handleUnpair,
    handleSaveSettings,
  } = useAppBoot();
  const localModels = useLocalModelManager();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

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
        {scannerOpen ? (
          <ScanningScreen
            initialError={bootError}
            retentionHours={settings.conversationRetentionHours}
            onBack={() => setScannerOpen(false)}
            onOpenSettings={() => setSettingsOpen(true)}
            onPaired={(qr, host, options) => {
              setScannerOpen(false);
              handlePaired(qr, host, options);
            }}
          />
        ) : (
          <Home
            localModels={localModels}
            error={bootError}
            onClearError={clearBootError}
            onStartScan={() => setScannerOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
        <SettingsScreen
          visible={settingsOpen}
          settings={settings}
          localModels={localModels}
          loadError={settingsLoadError}
          onSave={handleSaveSettings}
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
      localModels={localModels}
      onUnpair={() => {
        setScannerOpen(false);
        void localModels.unloadRuntime();
        void handleUnpair();
      }}
      onSaveSettings={handleSaveSettings}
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
