import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { NearbyHostsModal } from "./src/components/modals/NearbyHostsModal";
import { PairConfirmModal } from "./src/components/modals/PairConfirmModal";
import { SideNavDrawer } from "./src/components/modals/SideNavDrawer";
import { AppErrorBoundary } from "./src/components/ui";
import { installGlobalErrorReporter } from "./src/services/core/clientLogger";
import { verifyBeaconHmac } from "./src/services/network/discovery";
import { COLORS, COMMON_UI } from "./src/theme";
import { useAppBoot } from "./src/hooks/useAppBoot";
import { useLocalModelManager } from "./src/hooks/useLocalModelManager";
import { usePairingFlow } from "./src/hooks/usePairingFlow";
import { ChatScreen } from "./src/screens/ChatScreen";
import { Home } from "./src/screens/Home";
import { ScanningScreen } from "./src/screens/ScanningScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import type { DiscoveryBeacon } from "./src/types/protocol";

export default function App() {
  useEffect(() => installGlobalErrorReporter(), []);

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

  const handleBeaconsChange = (beacons: readonly DiscoveryBeacon[]) => {
    markDiscoveredProjectIds(beacons.map((b) => b.project_id));
    for (const beacon of beacons) {
      const existing = savedProjects.find(
        (p) => p.projectId === beacon.project_id && p.hostId === beacon.host_id,
      );
      if (!existing) {
        continue;
      }
      const nextTlsFp = beacon.tls_fp ?? existing.qr.tls_fp;
      if (
        existing.qr.ip === beacon.ip &&
        existing.qr.port === beacon.port &&
        JSON.stringify(existing.qr.ips ?? []) === JSON.stringify(beacon.ips ?? []) &&
        (existing.qr.tls_fp ?? undefined) === (nextTlsFp ?? undefined)
      ) {
        continue;
      }
      if (verifyBeaconHmac(beacon, existing.qr.key)) {
        const updatedQr = {
          ip: beacon.ip,
          ...(beacon.ips?.length ? { ips: beacon.ips } : {}),
          port: beacon.port,
          key: existing.qr.key,
          ...(nextTlsFp ? { tls_fp: nextTlsFp } : {}),
        };
        void applyVerifiedBeaconUpdate(beacon, updatedQr);
      }
    }
  };

  const activeError = drawerAlertError ?? bootError;
  const clearActiveError = () => {
    setDrawerAlertError(null);
    clearBootError();
  };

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
        {unpairedView === "scanner" ? (
          <ScanningScreen
            initialError={bootError}
            retentionHours={settings.conversationRetentionHours}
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
          busy={discoveryPairing.busy}
          error={discoveryPairing.error}
          onClose={() => setNearbyOpen(false)}
          onClearError={discoveryPairing.clearError}
          onSelectHost={discoveryPairing.connectToDiscoveredHost}
          onSubmitPin={discoveryPairing.exchangePin}
          onBeaconsChange={handleBeaconsChange}
        />
        <PairConfirmModal
          pending={discoveryPairing.pendingPair}
          saving={discoveryPairing.confirming}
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
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: "center",
  },
});
