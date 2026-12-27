import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import {
  IBMPlexSans_400Regular,
  IBMPlexSans_600SemiBold,
  IBMPlexSans_700Bold,
} from "@expo-google-fonts/ibm-plex-sans";
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
  JetBrainsMono_700Bold,
} from "@expo-google-fonts/jetbrains-mono";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { PixelGridBackground } from "./src/components/home/PixelGridBackground";
import { NearbyHostsModal } from "./src/components/modals/NearbyHostsModal";
import { PairConfirmModal } from "./src/components/modals/PairConfirmModal";
import { SideNavDrawer } from "./src/components/modals/SideNavDrawer";
import { SettingsGorillaMark } from "./src/components/settings/SettingsPixelControls";
import { AppErrorBoundary } from "./src/components/ui";
import { HOME_FONTS, resolveHomeTheme } from "./src/constants/homeThemes";
import { installGlobalErrorReporter, reportClientError } from "./src/services/core/clientLogger";
import { findVerifiedBeaconProjectUpdates } from "./src/services/network/discovery";
import { useAppBoot } from "./src/hooks/useAppBoot";
import { useLanDiscovery } from "./src/hooks/useLanDiscovery";
import { useLocalModelManager } from "./src/hooks/useLocalModelManager";
import { usePairingFlow } from "./src/hooks/usePairingFlow";
import { ChatScreen } from "./src/screens/ChatScreen";
import { Home } from "./src/screens/Home";
import { ScanningScreen } from "./src/screens/ScanningScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import type { DiscoveryBeacon } from "./src/types/protocol";

export default function App() {
  useEffect(() => installGlobalErrorReporter(), []);
  const [, fontError] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
    JetBrainsMono_700Bold,
  });

  useEffect(() => {
    if (fontError) {
      reportClientError("ui", "loadFonts", fontError, "warn");
    }
  }, [fontError]);

  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}

type UnpairedView = "home" | "scanner";

function AppContent() {
  const {
    booting,
    paired,
    bootError,
    settings,
    settingsLoadError,
    autoStartListening,
    savedProjects,
    activeProjectId,
    onlineProjectIds,
    connectingProjectId,
    clearBootError,
    handlePaired,
    handleUnpair,
    handleSaveSettings,
    connectToProject,
    removeProject,
    getHostKeyByHostId,
    applyVerifiedBeaconUpdate,
    markDiscoveredProjectIds,
    refreshOnlineProjects,
    handleClearSavedHistory,
  } = useAppBoot();
  const localModels = useLocalModelManager();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [drawerAlertError, setDrawerAlertError] = useState<string | null>(null);
  const [unpairedView, setUnpairedView] = useState<UnpairedView>("home");

  const discoveryPairing = usePairingFlow({
    retentionHours: settings.conversationRetentionHours,
    getHostKeyByHostId,
    onPaired: (qr, host, options) => {
      setUnpairedView("home");
      setDrawerOpen(false);
      setNearbyOpen(false);
      setDrawerAlertError(null);
      handlePaired(qr, host, options);
    },
  });

  const savedProjectsRef = useRef(savedProjects);
  savedProjectsRef.current = savedProjects;
  const lastAppliedBeaconKeyRef = useRef<Record<string, string>>({});

  const handleBeaconsChange = useCallback(
    (beacons: readonly DiscoveryBeacon[]) => {
      markDiscoveredProjectIds(beacons.map((b) => b.project_id));
      const updates = findVerifiedBeaconProjectUpdates(beacons, savedProjectsRef.current);
      for (const { beacon, updatedQr } of updates) {
        const key = `${updatedQr.ip}|${updatedQr.port}|${(updatedQr.ips ?? []).join(",")}|${updatedQr.tls_fp ?? ""}`;
        if (lastAppliedBeaconKeyRef.current[beacon.project_id] === key) {
          continue;
        }
        lastAppliedBeaconKeyRef.current[beacon.project_id] = key;
        void applyVerifiedBeaconUpdate(beacon, updatedQr).catch((err) => {
          delete lastAppliedBeaconKeyRef.current[beacon.project_id];
          reportClientError("storage", "applyVerifiedBeaconUpdate", err, "warn");
        });
      }
    },
    [markDiscoveredProjectIds, applyVerifiedBeaconUpdate],
  );

  const discovery = useLanDiscovery({
    enabled: !booting,
    onBeaconsChange: handleBeaconsChange,
  });

  const activeError = drawerAlertError ?? bootError;
  const clearActiveError = () => {
    setDrawerAlertError(null);
    clearBootError();
  };

  if (booting) {
    const palette = resolveHomeTheme(settings.uiTheme);
    return (
      <View style={[styles.bootScreen, { backgroundColor: palette.canvas }]}>
        <PixelGridBackground lineColor={palette.heroGrid} />
        <SettingsGorillaMark color={palette.gorillaFill} width={44} height={48} />
        <Text style={[styles.bootBrand, { color: palette.textPrimary }]}>
          BROGRAMMER
        </Text>
        <View style={styles.bootStatusRow}>
          <ActivityIndicator size="small" color={palette.accent} />
          <Text style={[styles.bootSubtitle, { color: palette.textSecondary }]}>
            Checking saved laptop pairing...
          </Text>
        </View>
        <StatusBar style="light" />
      </View>
    );
  }

  if (!paired) {
    return (
      <>
        {unpairedView === "scanner" ? (
          <ScanningScreen
            initialError={bootError}
            retentionHours={settings.conversationRetentionHours}
            uiTheme={settings.uiTheme}
            onBack={() => setUnpairedView("home")}
            onOpenSettings={() => setSettingsOpen(true)}
            onPaired={(qr, host, options) => {
              setUnpairedView("home");
              setDrawerOpen(false);
              setNearbyOpen(false);
              setDrawerAlertError(null);
              handlePaired(qr, host, options);
            }}
          />
        ) : (
          <Home
            localModels={localModels}
            uiTheme={settings.uiTheme}
            error={activeError}
            onClearError={clearActiveError}
            onStartScan={() => setUnpairedView("scanner")}
            onFindOnWifi={() => {
              discoveryPairing.clearError();
              setNearbyOpen(true);
            }}
            onOpenDrawer={() => {
              void refreshOnlineProjects();
              setDrawerOpen(true);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
        <SideNavDrawer
          visible={drawerOpen}
          uiTheme={settings.uiTheme}
          projects={savedProjects}
          activeProjectId={activeProjectId}
          activeProjectName={null}
          onlineProjectIds={onlineProjectIds}
          connectingProjectId={connectingProjectId}
          displayName={settings.displayName}
          onSelectProject={(projectId) => {
            void connectToProject(projectId).then((result) => {
              setDrawerOpen(false);
              if (result.ok) {
                setUnpairedView("home");
                setDrawerAlertError(null);
              } else {
                setDrawerAlertError(result.error);
              }
            });
          }}
          onRemoveProject={(projectId) => void removeProject(projectId)}
          onOpenSettings={() => setSettingsOpen(true)}
          onClose={() => setDrawerOpen(false)}
        />
        <NearbyHostsModal
          visible={nearbyOpen}
          available={discovery.available}
          beacons={discovery.beacons}
          busy={discoveryPairing.busy}
          error={discoveryPairing.error}
          uiTheme={settings.uiTheme}
          onRefresh={discovery.probe}
          onClose={() => setNearbyOpen(false)}
          onClearError={discoveryPairing.clearError}
          onSelectHost={discoveryPairing.connectToDiscoveredHost}
          onSubmitPin={discoveryPairing.exchangePin}
        />
        <PairConfirmModal
          pending={discoveryPairing.pendingPair}
          saving={discoveryPairing.confirming}
          uiTheme={settings.uiTheme}
          onCancel={discoveryPairing.cancelPendingPair}
          onConfirm={() => void discoveryPairing.confirmPendingPair()}
        />
        <SettingsScreen
          visible={settingsOpen}
          settings={settings}
          localModels={localModels}
          loadError={settingsLoadError}
          savedConversationCount={savedProjects.length}
          onClearSavedHistory={handleClearSavedHistory}
          onSave={handleSaveSettings}
          onClose={() => setSettingsOpen(false)}
        />
        <StatusBar style="light" />
      </>
    );
  }

  return (
    <ChatScreen
      key={`${paired.host.project_id ?? paired.host.project_name}:${paired.host.session_boot_id}`}
      paired={paired}
      settings={settings}
      settingsLoadError={settingsLoadError}
      autoStartListening={autoStartListening}
      localModels={localModels}
      savedProjects={savedProjects}
      activeProjectId={activeProjectId ?? paired.host.project_id ?? `legacy:${paired.host.project_name}`}
      onlineProjectIds={onlineProjectIds}
      connectingProjectId={connectingProjectId}
      onSelectProject={connectToProject}
      onRemoveProject={removeProject}
      onRefreshOnlineProjects={() => void refreshOnlineProjects()}
      onClearSavedHistory={handleClearSavedHistory}
      onUnpair={() => {
        setUnpairedView("home");
        setDrawerOpen(false);
        setDrawerAlertError(null);
        void localModels.unloadRuntime();
        void handleUnpair();
      }}
      onSaveSettings={handleSaveSettings}
    />
  );
}

const styles = StyleSheet.create({
  bootScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 24,
  },
  bootBrand: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 13,
    letterSpacing: 3,
  },
  bootStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 6,
  },
  bootSubtitle: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
  },
});
