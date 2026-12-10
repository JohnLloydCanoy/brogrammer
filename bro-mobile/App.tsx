import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { CommandComposer } from "./src/components/CommandComposer";
import { ConfirmActionModal } from "./src/components/ConfirmActionModal";
import { EditSummaryCard } from "./src/components/EditSummaryCard";
import { EndSessionModal } from "./src/components/EndSessionModal";
import { ModeToolbar } from "./src/components/ModeToolbar";
import { OutputStreamView } from "./src/components/OutputStreamView";
import { QrScannerScreen } from "./src/components/QrScannerScreen";
import { SessionPickerModal } from "./src/components/SessionPickerModal";
import { SettingsModal } from "./src/components/SettingsModal";
import { useBrogrammerSession } from "./src/hooks/useBrogrammerSession";
import { useKeyboardVisible } from "./src/hooks/useKeyboardVisible";
import { useVoiceRecorder } from "./src/hooks/useVoiceRecorder";
import { verifyPairing } from "./src/services/api";
import { reviseDraftWithGemini, speakCompletedEntry } from "./src/services/gemini";
import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "./src/services/layout";
import {
  shouldAutoStartListening,
  shouldShowReconnectBanner,
} from "./src/services/pairingFlow";
import { formatActiveChatLabel } from "./src/services/sessions";
import {
  DEFAULT_APP_SETTINGS,
  clearGeminiApiKey,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "./src/services/settings";
import { EchoGuardedSpeaker } from "./src/services/speechCue";
import { clearPairing, loadPairing } from "./src/services/storage";
import { validateCommand } from "./src/services/validation";
import {
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
  processVoiceUtterance,
  type VoiceEffect,
} from "./src/services/voiceSignals";
import type {
  AgentMode,
  CommandMode,
  PairVerifyResponse,
  PairingQR,
} from "./src/types/protocol";

interface PairedState {
  qr: PairingQR;
  host: PairVerifyResponse;
  pairingConfirmed: boolean;
}

function SessionWorkspace({
  paired,
  settings,
  autoStartListening,
  onUnpair,
  onOpenSettings,
}: {
  paired: PairedState;
  settings: AppSettings;
  autoStartListening: boolean;
  onUnpair: () => void;
  onOpenSettings: () => void;
}) {
  const session = useBrogrammerSession(paired.qr, paired.host, onUnpair);
  const [mode, setMode] = useState<CommandMode>("shell");
  const [agentMode, setAgentMode] = useState<AgentMode>("safe");
  const [draft, setDraft] = useState("");
  const [voiceFlow, setVoiceFlow] = useState(() => createVoiceState("shell"));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);

  const voiceFlowRef = useRef(voiceFlow);
  voiceFlowRef.current = voiceFlow;
  const agentModeRef = useRef(agentMode);
  agentModeRef.current = agentMode;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const speakerRef = useRef<EchoGuardedSpeaker | null>(null);
  const autoStartedRef = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const mountedRef = useRef(true);
  const editRequestIdRef = useRef(0);
  const spokenTaskIdsRef = useRef<Set<string>>(new Set());

  const updateDraft = useCallback((nextDraft: string) => {
    setDraft(nextDraft);
    setVoiceFlow((prev) => ({ ...prev, draft: nextDraft }));
  }, []);

  const applyEffects = useCallback(
    (effects: readonly VoiceEffect[]) => {
      for (const effect of effects) {
        if (effect.type === "set_draft") {
          setDraft(effect.draft);
        } else if (effect.type === "set_mode") {
          setMode(effect.mode);
        } else if (effect.type === "dispatch_command") {
          const check = validateCommand(effect.text, effect.mode);
          if (!check.valid) {
            setDraft(effect.text);
            setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
            setVoiceNotice(check.error ?? "Command failed validation.");
          } else {
            setDraft("");
            sessionRef.current.sendCommand(check.cleaned, effect.mode, agentModeRef.current);
            setVoiceNotice(null);
          }
        } else if (effect.type === "request_edit_revision") {
          const requestId = ++editRequestIdRef.current;
          const baseDraft = effect.currentDraft;
          const activeMode = voiceFlowRef.current.mode;
          setVoiceNotice("Revising draft with Gemini...");
          void reviseDraftWithGemini({
            currentDraft: baseDraft,
            editInstruction: effect.editInstruction,
            mode: activeMode,
            settings: settingsRef.current,
          }).then((res) => {
            if (
              !mountedRef.current ||
              requestId !== editRequestIdRef.current ||
              voiceFlowRef.current.draft !== baseDraft
            ) {
              return;
            }
            if (res.ok) {
              updateDraft(res.draft);
              setVoiceNotice("Draft updated. Review or say Send.");
              void speakerRef.current?.speak("Draft updated. Review or say Send.");
            } else {
              setVoiceNotice(res.notice);
            }
          });
        } else if (effect.type === "stop_active") {
          if (sessionRef.current.activeTaskId !== null) {
            sessionRef.current.cancelActiveTask();
          } else {
            void recorderRef.current.stop();
          }
        } else if (effect.type === "stop_session_now") {
          void speakerRef.current?.dispose();
          void recorderRef.current.stop();
          if (sessionRef.current.status === "connected") {
            sessionRef.current.endSession();
          } else {
            sessionRef.current.disconnectLocally();
          }
        }
      }
    },
    [updateDraft],
  );

  const handleVoiceUtterance = useCallback(
    (utterance: string) => {
      const now = Date.now();
      setNowMs(now);
      const transition = processVoiceUtterance(voiceFlowRef.current, utterance, now);
      setVoiceFlow(transition.nextState);
      setVoiceNotice(null);
      applyEffects(transition.effects);
      if (transition.spokenCue) {
        void speakerRef.current?.speak(transition.spokenCue);
      }
    },
    [applyEffects],
  );

  const recorder = useVoiceRecorder(handleVoiceUtterance, { continuous: true });
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  if (!speakerRef.current) {
    speakerRef.current = new EchoGuardedSpeaker({
      isListening: () => recorderRef.current.isListening,
      pauseMic: () => recorderRef.current.pause(),
      resumeMic: () => recorderRef.current.resume(),
      onSpeakingChange: setSpeaking,
      onError: (err) => setVoiceNotice(err.message),
    });
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void speakerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    const newlyCompleted = session.entries.filter(
      (entry) => !entry.running && !spokenTaskIdsRef.current.has(entry.taskId),
    );
    if (newlyCompleted.length === 0) {
      return;
    }
    for (const entry of newlyCompleted) {
      spokenTaskIdsRef.current.add(entry.taskId);
    }
    const speaker = speakerRef.current;
    if (!speaker) {
      return;
    }
    const latestEntry = newlyCompleted[newlyCompleted.length - 1];
    void speakCompletedEntry({
      entry: latestEntry,
      settings: settingsRef.current,
      speaker,
      isStillActive: () => mountedRef.current && settingsRef.current.spokenReadback,
      onNotice: (msg) => setVoiceNotice(msg),
    });
  }, [session.entries]);

  useEffect(() => {
    if (!autoStartListening || autoStartedRef.current) {
      return;
    }
    autoStartedRef.current = true;
    void (async () => {
      await recorderRef.current.start();
      await speakerRef.current?.speak(formatPairingGreeting(settings.displayName));
    })();
  }, [autoStartListening, settings.displayName]);

  useEffect(() => {
    if (voiceFlow.confirmExpiresAt === null) {
      return;
    }
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const expired = expireVoiceConfirmation(voiceFlowRef.current, now);
      if (expired) {
        setVoiceFlow(expired.nextState);
        if (expired.spokenCue) {
          void speakerRef.current?.speak(expired.spokenCue);
        }
      }
    }, 250);
    return () => clearInterval(timer);
  }, [voiceFlow.confirmExpiresAt]);

  function handleToggleMic() {
    if (recorder.status === "paused") {
      void recorder.resume();
    } else if (recorder.isListening) {
      void recorder.pause();
    } else if (recorder.status === "idle") {
      void recorder.start();
    }
  }

  function handleToggleMute() {
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    void speakerRef.current?.setMuted(nextMuted);
  }

  const remainingSec =
    voiceFlow.confirmExpiresAt !== null
      ? Math.max(1, Math.ceil((voiceFlow.confirmExpiresAt - nowMs) / 1000))
      : 0;
  const micPill = getMicStatusPill({
    recorderStatus: recorder.status,
    flowState: voiceFlow.flowState,
    speaking,
    remainingSec,
  });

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
  const keyboardVisible = useKeyboardVisible();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const safeArea = getSafeAreaPadding(Platform.OS, RNStatusBar.currentHeight);
  const bottomInset = getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);

  return (
    <KeyboardAvoidingView
      style={styles.workspace}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <View style={[styles.header, { paddingTop: safeArea.paddingTop }]}>
        <View style={styles.headerLeft}>
          <Text style={styles.projectTitle}>{paired.host.project_name}</Text>
          <Text style={[styles.statusText, { color: statusColor }]}>
            {session.status.toUpperCase()} • {paired.qr.ip}:{paired.qr.port}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable style={styles.settingsBtn} onPress={onOpenSettings}>
            <Text style={styles.settingsBtnText}>Settings</Text>
          </Pressable>
          <Pressable style={styles.endSessionBtn} onPress={() => setEndModalOpen(true)}>
            <Text style={styles.endSessionText}>End Session</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.voiceBar}>
        <Pressable
          style={[styles.statusPill, { backgroundColor: micPill.bgColor, borderColor: micPill.color }]}
          accessibilityLabel={speaking ? "Speaking. Tap to stop." : micPill.label}
          onPress={() => {
            if (speaking) {
              void speakerRef.current?.interrupt();
            }
          }}
        >
          <Text style={[styles.statusPillText, { color: micPill.color }]}>{micPill.label}</Text>
        </Pressable>
        <View style={styles.voiceActions}>
          <Pressable
            style={[
              styles.voiceBtn,
              recorder.isListening ? styles.voiceBtnActive : undefined,
            ]}
            onPress={handleToggleMic}
            disabled={recorder.status === "loading_model"}
          >
            <Text style={styles.voiceBtnText}>
              {recorder.status === "paused"
                ? "Resume Mic"
                : recorder.isListening
                  ? "Pause Mic"
                  : "Start Mic"}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.muteBtn, speakerMuted ? styles.muteBtnMuted : undefined]}
            onPress={handleToggleMute}
          >
            <Text style={styles.muteBtnText}>{speakerMuted ? "Muted" : "Speaker On"}</Text>
          </Pressable>
        </View>
      </View>

      {shouldShowReconnectBanner(session.status) ? (
        <View style={styles.reconnectBanner}>
          <Text style={styles.reconnectText}>
            {session.status === "reconnecting"
              ? "Reconnecting to laptop host..."
              : "Disconnected from laptop host."}
          </Text>
          <Pressable
            style={styles.reconnectUnpairBtn}
            onPress={() => {
              void speakerRef.current?.dispose();
              void recorder.stop();
              session.disconnectLocally();
            }}
          >
            <Text style={styles.reconnectUnpairText}>Disconnect Locally</Text>
          </Pressable>
        </View>
      ) : null}

      <ModeToolbar
        mode={mode}
        agentMode={agentMode}
        activeChatLabel={activeChatLabel}
        disabled={session.activeTaskId !== null}
        onModeChange={(nextMode) => {
          setMode(nextMode);
          setVoiceFlow((prev) => ({ ...prev, mode: nextMode }));
        }}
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
        draft={draft}
        onDraftChange={updateDraft}
        contextFiles={session.contextFiles}
        bottomInset={bottomInset}
        voiceStatus={recorder.status}
        voiceError={recorder.error ?? voiceNotice}
        onToggleMic={handleToggleMic}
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
          void speakerRef.current?.dispose();
          void recorder.stop();
          session.endSession();
        }}
        onDisconnectLocally={() => {
          setEndModalOpen(false);
          void speakerRef.current?.dispose();
          void recorder.stop();
          session.disconnectLocally();
        }}
      />
      <StatusBar style="light" />
    </KeyboardAvoidingView>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [paired, setPaired] = useState<PairedState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsLoadError, setSettingsLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const storedSettings = await loadSettings();
        if (active) {
          setSettings(storedSettings);
          setSettingsLoadError(null);
        }
      } catch (err) {
        if (active) {
          setSettingsLoadError(
            err instanceof Error ? err.message : "Could not load saved settings.",
          );
        }
      }

      try {
        const stored = await loadPairing();
        if (!stored || !active) {
          return;
        }
        const host = await verifyPairing(stored);
        if (active) {
          setPaired({ qr: stored, host, pairingConfirmed: false });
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

  async function handleSaveSettings(next: AppSettings) {
    const saved = await saveSettings(next);
    setSettings(saved);
    setSettingsLoadError(null);
  }

  async function handleClearApiKey() {
    await clearGeminiApiKey();
    setSettings((prev) => ({ ...prev, geminiApiKey: "" }));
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

  return (
    <>
      {!paired ? (
        <>
          <QrScannerScreen
            initialError={bootError}
            onOpenSettings={() => setSettingsOpen(true)}
            onPaired={(qr, host, options) => {
              setBootError(null);
              setPaired({
                qr,
                host,
                pairingConfirmed: Boolean(options?.pairingConfirmed),
              });
            }}
          />
          <StatusBar style="light" />
        </>
      ) : (
        <SessionWorkspace
          paired={paired}
          settings={settings}
          autoStartListening={shouldAutoStartListening(paired.pairingConfirmed, settings)}
          onUnpair={() => void handleUnpair()}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <SettingsModal
        visible={settingsOpen}
        settings={settings}
        loadError={settingsLoadError}
        onSave={handleSaveSettings}
        onClearApiKey={handleClearApiKey}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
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
    flex: 1,
    gap: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  settingsBtn: {
    borderColor: "#334155",
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  settingsBtnText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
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
  reconnectBanner: {
    backgroundColor: "#422006",
    borderBottomColor: "#B45309",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  reconnectText: {
    flex: 1,
    color: "#FDE68A",
    fontSize: 12,
    fontWeight: "600",
  },
  reconnectUnpairBtn: {
    backgroundColor: "#450A0A",
    borderColor: "#991B1B",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  reconnectUnpairText: {
    color: "#FECACA",
    fontSize: 11,
    fontWeight: "700",
  },
  voiceBar: {
    backgroundColor: "#0F172A",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  voiceActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  voiceBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  voiceBtnActive: {
    backgroundColor: "#1D4ED8",
    borderColor: "#38BDF8",
  },
  voiceBtnText: {
    color: "#F8FAFC",
    fontSize: 11,
    fontWeight: "700",
  },
  muteBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  muteBtnMuted: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
  },
  muteBtnText: {
    color: "#E2E8F0",
    fontSize: 11,
    fontWeight: "600",
  },
});
