import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { CommandComposer } from "./src/components/CommandComposer";
import { ConfirmActionModal } from "./src/components/ConfirmActionModal";
import { EditSummaryCard } from "./src/components/EditSummaryCard";
import { EndSessionModal } from "./src/components/EndSessionModal";
import { ModeToolbar } from "./src/components/ModeToolbar";
import { OutputStreamView } from "./src/components/OutputStreamView";
import { QrScannerScreen } from "./src/components/QrScannerScreen";
import { SessionPickerModal } from "./src/components/SessionPickerModal";
import { useBrogrammerSession } from "./src/hooks/useBrogrammerSession";
import { verifyPairing } from "./src/services/api";
import { formatActiveChatLabel } from "./src/services/sessions";
import { clearPairing, loadPairing } from "./src/services/storage";
import type {
  AgentMode,
  CommandMode,
  PairVerifyResponse,
  PairingQR,
} from "./src/types/protocol";

interface PairedState {
  qr: PairingQR;
  host: PairVerifyResponse;
}

function SessionWorkspace({
  paired,
  onUnpair,
}: {
  paired: PairedState;
  onUnpair: () => void;
}) {
  const session = useBrogrammerSession(paired.qr, paired.host, onUnpair);
  const [mode, setMode] = useState<CommandMode>("shell");
  const [agentMode, setAgentMode] = useState<AgentMode>("safe");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);

  const activeChatLabel = formatActiveChatLabel(
    session.activeConversationId,
    session.sessions,
  );
  const statusColor =
    session.status === "connected"
      ? "#34D399"
      : session.status === "reconnecting"
        ? "#FBBF24"
        : "#94A3B8";

  return (
    <View style={styles.workspace}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.projectTitle}>{paired.host.project_name}</Text>
          <Text style={[styles.statusText, { color: statusColor }]}>
            {session.status.toUpperCase()} • {paired.qr.ip}:{paired.qr.port}
          </Text>
        </View>
        <Pressable style={styles.endSessionBtn} onPress={() => setEndModalOpen(true)}>
          <Text style={styles.endSessionText}>End Session</Text>
        </Pressable>
      </View>

      <ModeToolbar
        mode={mode}
        agentMode={agentMode}
        activeChatLabel={activeChatLabel}
        disabled={session.activeTaskId !== null}
        onModeChange={setMode}
        onAgentModeChange={setAgentMode}
        onOpenSessions={() => {
          void session.refreshMetadata();
          setPickerOpen(true);
        }}
      />

      <OutputStreamView
        entries={session.entries}
        renderEditCard={(entry) =>
          entry.editSummary ? (
            <EditSummaryCard
              summary={entry.editSummary}
              revertResult={entry.revertResult}
              reverting={session.revertingTaskIds.has(entry.taskId)}
              onRevert={session.revertTask}
            />
          ) : null
        }
      />

      <CommandComposer
        mode={mode}
        taskRunning={session.activeTaskId !== null}
        contextFiles={session.contextFiles}
        onSend={(text) => {
          session.sendCommand(text, mode, agentMode);
        }}
        onCancelTask={session.cancelActiveTask}
      />

      <SessionPickerModal
        visible={pickerOpen}
        sessions={session.sessions}
        activeConversationId={session.activeConversationId}
        onSelect={session.setActiveConversationId}
        onRefresh={() => void session.refreshMetadata()}
        onClose={() => setPickerOpen(false)}
      />

      <ConfirmActionModal
        request={session.pendingConfirm}
        onRespond={session.respondConfirm}
      />

      <EndSessionModal
        visible={endModalOpen}
        projectName={paired.host.project_name}
        onCancel={() => setEndModalOpen(false)}
        onConfirmEnd={() => {
          setEndModalOpen(false);
          session.endSession();
        }}
      />
      <StatusBar style="light" />
    </View>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [paired, setPaired] = useState<PairedState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const stored = await loadPairing();
        if (!stored || !active) {
          return;
        }
        const host = await verifyPairing(stored);
        if (active) {
          setPaired({ qr: stored, host });
        }
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err.message : "Could not reconnect to host.");
        }
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    }
    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  async function handleUnpair() {
    await clearPairing();
    setPaired(null);
    setBootError(null);
  }

  if (booting) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#38BDF8" />
        <Text style={styles.subtitle}>Checking saved laptop pairing...</Text>
        <StatusBar style="light" />
      </View>
    );
  }

  if (!paired) {
    return (
      <>
        <QrScannerScreen
          initialError={bootError}
          onPaired={(qr, host) => {
            setBootError(null);
            setPaired({ qr, host });
          }}
        />
        <StatusBar style="light" />
      </>
    );
  }

  return <SessionWorkspace paired={paired} onUnpair={() => void handleUnpair()} />;
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    backgroundColor: "#0B0F17",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  workspace: {
    flex: 1,
    backgroundColor: "#0B0F17",
  },
  header: {
    paddingTop: 48,
    paddingBottom: 12,
    paddingHorizontal: 16,
    backgroundColor: "#111827",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLeft: {
    gap: 2,
  },
  projectTitle: {
    color: "#F8FAFC",
    fontSize: 18,
    fontWeight: "700",
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
  },
  subtitle: {
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
  },
  endSessionBtn: {
    borderColor: "#991B1B",
    backgroundColor: "#450A0A",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  endSessionText: {
    color: "#FECACA",
    fontSize: 12,
    fontWeight: "700",
  },
});
