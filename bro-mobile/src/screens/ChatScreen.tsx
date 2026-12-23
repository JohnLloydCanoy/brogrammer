import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { COMPOSER_MIC_CONTROL } from "../constants/composerControls";
import { resolveSurfaceBg } from "../constants/surfaceThemes";
import type { VoiceModalTarget } from "../constants/voiceAgentRules";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { mapChatModalToVoiceModal } from "../services/voice/voiceAppActions";
import {
  resolveComposerBanner,
  type ComposerBannerActionKind,
} from "../services/voice/voiceMicGate";
import { getMicButtonPresentation } from "../services/ui/composerHelpers";
import {
  resolveNextTurnStartLine,
  shouldAutoSwitchToTerminalOnAlternate,
  sliceTurnOutput,
  type TabViewMode,
  type TerminalChatTurn,
  type TerminalScreenSnapshot,
} from "../services/session/terminalChatView";
import { extractAiCliTranscript } from "../services/session/aiTranscriptParser";
import { cleanTuiOutput, parseActiveTuiDialog } from "../services/session/tuiDialogParser";
import { SessionHeader } from "../components/chat/SessionHeader";
import { TerminalChatOverlay } from "../components/chat/TerminalChatOverlay";
import { TerminalTabBar } from "../components/chat/TerminalTabBar";
import { XtermView } from "../components/chat/XtermView";
import { ConfirmActionModal } from "../components/modals/ConfirmActionModal";
import { EndSessionModal } from "../components/modals/EndSessionModal";
import { FileTreeModal } from "../components/modals/FileTreeModal";
import { PlanDrawerModal } from "../components/modals/PlanDrawerModal";
import { SideNavDrawer } from "../components/modals/SideNavDrawer";
import { FailureModal } from "../components/ui";
import type { ConnectConversationResult, PairedState } from "../hooks/useAppBoot";
import { useBrogrammerSession } from "../hooks/useBrogrammerSession";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { insertFileMentionsIntoDraft, type FileMentionTemplate } from "../services/session/fileTree";
import type { SavedProjectRecord } from "../services/session/projects";
import { getKeyboardAvoidingConfig } from "../services/ui/layout";
import type { AppSettings } from "../services/core/settings";
import { COLORS, COMMON_UI } from "../theme";
import type { AgentMode, CommandMode, TerminalProvider } from "../types/protocol";
import { SettingsScreen } from "./SettingsScreen";

type ActiveModal =
  | { type: "none" }
  | { type: "settings" }
  | { type: "sessions" }
  | { type: "fileTree" }
  | { type: "plans" }
  | { type: "endSession" };

export interface ChatScreenProps {
  paired: PairedState;
  settings: AppSettings;
  settingsLoadError: string | null;
  autoStartListening: boolean;
  localModels: UseLocalModelManagerResult;
  savedProjects: readonly SavedProjectRecord[];
  activeProjectId: string;
  onlineProjectIds: ReadonlySet<string>;
  connectingProjectId: string | null;
  onSelectProject: (projectId: string) => Promise<ConnectConversationResult>;
  onRemoveProject: (projectId: string) => Promise<void>;
  onClearSavedHistory: () => Promise<void>;
  onUnpair: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
}

/** Terminal-only multi-tab PTY workspace (defaulting strictly to Shell mode). */
export function ChatScreen({
  paired,
  settings,
  settingsLoadError,
  autoStartListening,
  localModels,
  savedProjects,
  activeProjectId,
  onlineProjectIds,
  connectingProjectId,
  onSelectProject,
  onRemoveProject,
  onClearSavedHistory,
  onUnpair,
  onSaveSettings,
}: ChatScreenProps) {
  const session = useBrogrammerSession(
    paired.qr,
    paired.host,
    onUnpair,
    settings.conversationRetentionHours,
    paired.initialConversationId,
    paired.initialEntries,
  );

  const [mode] = useState<CommandMode>("shell");
  const [agentMode] = useState<AgentMode>("safe");
  const [draft, setDraft] = useState("");
  const [focusSignal, setFocusSignal] = useState(0);
  const [activeModal, setActiveModal] = useState<ActiveModal>({ type: "none" });
  const [drawerAlertError, setDrawerAlertError] = useState<string | null>(null);
  const [tabViewModes, setTabViewModes] = useState<Record<string, TabViewMode>>({});
  const [turnsByTab, setTurnsByTab] = useState<Record<string, TerminalChatTurn[]>>({});
  const [frozenLeadingByTab, setFrozenLeadingByTab] = useState<Record<string, string>>({});
  const [snapshotsByTab, setSnapshotsByTab] = useState<Record<string, TerminalScreenSnapshot>>({});
  const autoSwitchedTabsRef = useRef<Set<string>>(new Set());
  const altSwitchTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const tabProvidersRef = useRef<Record<string, TerminalProvider>>({});
  const turnCounterRef = useRef(0);
  const menuTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    const nextProviders: Record<string, TerminalProvider> = {};
    for (const tab of session.terminalTabs) {
      nextProviders[tab.tab_id] = tab.provider;
    }
    tabProvidersRef.current = nextProviders;
  }, [session.terminalTabs]);

  useEffect(() => {
    return () => {
      for (const timer of menuTimersRef.current) {
        clearTimeout(timer);
      }
      menuTimersRef.current = [];
      for (const timer of Object.values(altSwitchTimersRef.current)) {
        clearTimeout(timer);
      }
      altSwitchTimersRef.current = {};
    };
  }, []);

  const surfaceBg = resolveSurfaceBg(settings.surfaceTheme);
  const activeTabId = session.activeTabId;
  const activeProvider = session.activeTab?.provider ?? "shell";
  const isAiCliTab = activeProvider !== "shell";
  const activeViewMode: TabViewMode = activeTabId ? (tabViewModes[activeTabId] ?? "chat") : "chat";
  const showChatOverlay = Boolean(session.activeTab && activeViewMode === "chat");

  function sendTextToActiveTerminal(raw: string): boolean {
    const clean = raw.replace(/[\x00-\x1f\x7f]/g, "");
    if (!clean || !session.activeTabId || session.activeTab?.status !== "running") {
      return false;
    }
    return session.sendTerminalInput(clean, session.activeTabId);
  }

  function computeTurnFreeze(
    tabId: string,
    provider: TerminalProvider,
    existingTurns: readonly TerminalChatTurn[],
  ): { leadingText: string; lastTurnText: string | null } | null {
    const snap = snapshotsByTab[tabId];
    if (!snap) {
      return null;
    }
    const dialog = parseActiveTuiDialog(snap.lines, provider);
    const contentEndLine = dialog ? snap.baseLine + dialog.rawStartIndex : snap.totalLines;
    const leadingEndLine =
      existingTurns.length > 0
        ? Math.min(existingTurns[0].startLine, contentEndLine)
        : contentEndLine;
    const rawLeading = sliceTurnOutput(snap, 0, leadingEndLine);
    const leadingText = provider !== "shell" ? cleanTuiOutput(rawLeading, provider) : rawLeading;

    let lastTurnText: string | null = null;
    if (existingTurns.length > 0) {
      const lastTurn = existingTurns[existingTurns.length - 1];
      const rawLast = sliceTurnOutput(snap, lastTurn.startLine, contentEndLine, lastTurn.prompt);
      lastTurnText = provider !== "shell" ? cleanTuiOutput(rawLast, provider) : rawLast;
    }
    return { leadingText, lastTurnText };
  }

  function applyFreezeToTabState(tabId: string, provider: TerminalProvider) {
    const existingTurns = turnsByTab[tabId] ?? [];
    const freeze = computeTurnFreeze(tabId, provider, existingTurns);
    if (!freeze) {
      return null;
    }
    if (!(tabId in frozenLeadingByTab)) {
      setFrozenLeadingByTab((prev) => (tabId in prev ? prev : { ...prev, [tabId]: freeze.leadingText }));
    }
    return freeze;
  }

  function submitPromptToActiveTab(raw: string): boolean {
    const clean = raw.replace(/[\x00-\x1f\x7f]/g, "").trim();
    if (!clean || !session.activeTabId || session.activeTab?.status !== "running") {
      return false;
    }
    const targetTabId = session.activeTabId;
    const sent = session.sendTerminalInput(`${clean}\r`, targetTabId);
    if (!sent) {
      return false;
    }
    const provider = session.activeTab?.provider ?? "shell";
    const freeze = provider === "shell" ? applyFreezeToTabState(targetTabId, provider) : null;
    turnCounterRef.current += 1;
    const startLine = resolveNextTurnStartLine(snapshotsByTab[targetTabId]);
    const nextTurn: TerminalChatTurn = {
      id: `turn-${Date.now()}-${turnCounterRef.current}`,
      prompt: clean,
      startLine,
      sentAt: Date.now(),
    };
    setTurnsByTab((prev) => {
      const list = prev[targetTabId] ?? [];
      if (list.length === 0 || !freeze || freeze.lastTurnText === null) {
        return { ...prev, [targetTabId]: [...list, nextTurn] };
      }
      const lastIdx = list.length - 1;
      const lastTurn = list[lastIdx];
      const updatedLast =
        lastTurn.frozenOutput !== undefined
          ? lastTurn
          : { ...lastTurn, frozenOutput: freeze.lastTurnText };
      return { ...prev, [targetTabId]: [...list.slice(0, lastIdx), updatedLast, nextTurn] };
    });
    setDraft("");
    return true;
  }

  function handleOpenCliModelPicker() {
    if (session.activeTabId && session.activeTab && session.activeTab.provider === "shell") {
      const targetTabId = session.activeTabId;
      const freeze = applyFreezeToTabState(targetTabId, session.activeTab.provider);
      if (freeze && freeze.lastTurnText !== null) {
        const frozenText = freeze.lastTurnText;
        setTurnsByTab((prev) => {
          const list = prev[targetTabId] ?? [];
          if (list.length === 0) {
            return prev;
          }
          const lastIdx = list.length - 1;
          if (list[lastIdx].frozenOutput !== undefined) {
            return prev;
          }
          return {
            ...prev,
            [targetTabId]: [
              ...list.slice(0, lastIdx),
              { ...list[lastIdx], frozenOutput: frozenText },
            ],
          };
        });
      }
    }
    session.openActiveTabModelPicker();
  }

  // Keep latest non-empty AI replies cached per turn so history survives screen clears and scrollback eviction.
  useEffect(() => {
    if (!activeTabId || activeProvider === "shell") {
      return;
    }
    const snap = snapshotsByTab[activeTabId];
    if (!snap) {
      return;
    }
    const dialog = parseActiveTuiDialog(snap.lines, activeProvider);
    setTurnsByTab((prev) => {
      const list = prev[activeTabId];
      if (!list || list.length === 0) {
        return prev;
      }
      const extracted = extractAiCliTranscript(snap, list, activeProvider, dialog?.rawStartIndex);
      let changed = false;
      const nextList = list.map((turn, idx) => {
        const item = extracted.turns[idx];
        if (!item || !item.matchedInSnapshot) {
          return turn;
        }
        const hasBody = item.markdown.length > 0 || item.thoughtMeta !== null;
        if (!hasBody) {
          return turn;
        }
        const nextFrozenOutput = item.markdown.length > 0 ? item.markdown : turn.frozenOutput;
        const nextThoughtMeta =
          item.thoughtMeta !== null ? item.thoughtMeta : turn.frozenThoughtMeta;
        if (
          nextFrozenOutput === turn.frozenOutput &&
          nextThoughtMeta === turn.frozenThoughtMeta
        ) {
          return turn;
        }
        changed = true;
        return {
          ...turn,
          frozenOutput: nextFrozenOutput,
          frozenThoughtMeta: nextThoughtMeta,
        };
      });
      return changed ? { ...prev, [activeTabId]: nextList } : prev;
    });
  }, [activeProvider, activeTabId, snapshotsByTab]);

  const sendMenuSequences = useCallback(
    (sequences: string[]) => {
      sequences.forEach((seq, index) => {
        if (index === 0) {
          session.sendTerminalInput(seq);
          return;
        }
        const timer = setTimeout(() => {
          menuTimersRef.current = menuTimersRef.current.filter((t) => t !== timer);
          session.sendTerminalInput(seq);
        }, index * 20);
        menuTimersRef.current.push(timer);
      });
    },
    [session.sendTerminalInput],
  );

  const cancelPendingAltSwitch = useCallback((tabId: string) => {
    const timer = altSwitchTimersRef.current[tabId];
    if (timer !== undefined) {
      clearTimeout(timer);
      delete altSwitchTimersRef.current[tabId];
    }
  }, []);

  const handleScreenSnapshot = useCallback(
    (tabId: string, snapshot: TerminalScreenSnapshot) => {
      setSnapshotsByTab((prev) => ({ ...prev, [tabId]: snapshot }));
      const provider = tabProvidersRef.current[tabId] ?? "shell";
      if (!shouldAutoSwitchToTerminalOnAlternate(provider)) {
        cancelPendingAltSwitch(tabId);
        autoSwitchedTabsRef.current.delete(tabId);
        return;
      }
      if (snapshot.bufferType === "alternate") {
        if (altSwitchTimersRef.current[tabId] !== undefined) {
          return;
        }
        altSwitchTimersRef.current[tabId] = setTimeout(() => {
          delete altSwitchTimersRef.current[tabId];
          const latestProvider = tabProvidersRef.current[tabId] ?? "shell";
          if (!shouldAutoSwitchToTerminalOnAlternate(latestProvider)) {
            return;
          }
          setTabViewModes((prev) => {
            const current = prev[tabId] ?? "chat";
            if (current === "terminal") {
              return prev;
            }
            autoSwitchedTabsRef.current.add(tabId);
            return { ...prev, [tabId]: "terminal" };
          });
        }, 300);
      } else {
        cancelPendingAltSwitch(tabId);
        if (autoSwitchedTabsRef.current.has(tabId)) {
          autoSwitchedTabsRef.current.delete(tabId);
          setTabViewModes((prev) => ({ ...prev, [tabId]: "chat" }));
        }
      }
    },
    [cancelPendingAltSwitch],
  );

  function handleChangeViewMode(nextMode: TabViewMode) {
    if (!activeTabId) {
      return;
    }
    cancelPendingAltSwitch(activeTabId);
    autoSwitchedTabsRef.current.delete(activeTabId);
    setTabViewModes((prev) => ({ ...prev, [activeTabId]: nextMode }));
  }

  function clearTabViewState(tabId: string) {
    cancelPendingAltSwitch(tabId);
    autoSwitchedTabsRef.current.delete(tabId);
    setTurnsByTab((prev) => {
      if (!(tabId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    setFrozenLeadingByTab((prev) => {
      if (!(tabId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    setSnapshotsByTab((prev) => {
      if (!(tabId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
  }

  function handleCloseTab(tabId: string) {
    if (session.closeTerminalTab(tabId)) {
      clearTabViewState(tabId);
      setTabViewModes((prev) => {
        if (!(tabId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[tabId];
        return next;
      });
    }
  }

  function handleRestartTab(tabId: string) {
    if (session.restartTerminalTab(tabId)) {
      clearTabViewState(tabId);
    }
  }

  function handleVoiceDraft(nextDraft: string) {
    if (activeViewMode === "chat") {
      setDraft(nextDraft);
      return;
    }
    if (nextDraft.trim().length > 0 && sendTextToActiveTerminal(nextDraft)) {
      setDraft("");
      return;
    }
    setDraft(nextDraft);
  }

  function openVoiceModal(modal: VoiceModalTarget) {
    if (modal === "files") {
      openModal({ type: "fileTree" });
      return;
    }
    if (modal === "settings" || modal === "sessions") {
      openModal({ type: modal });
    }
  }

  const voice = useVoiceAssistant({
    projectName: paired.host.project_name,
    session,
    settings,
    autoStartListening,
    localModels,
    activeModal: mapChatModalToVoiceModal(activeModal.type),
    mode,
    setMode: () => {},
    agentMode,
    setAgentMode: () => {},
    draft,
    setDraft: handleVoiceDraft,
    onOpenModal: openVoiceModal,
    onCloseModal: () => setActiveModal({ type: "none" }),
    onEndSession: () => leaveSession(true),
  });

  const taskRunning = session.activeTaskId !== null;
  const closeModal = () => setActiveModal({ type: "none" });

  function openModal(next: ActiveModal) {
    if (next.type === "settings") {
      void session.refreshUsage();
      void session.refreshMetadata();
    } else if (next.type === "fileTree") {
      void session.refreshMetadata();
    }
    setActiveModal(next);
  }

  function leaveSession(endHost: boolean) {
    closeModal();
    voice.stopVoiceResources();
    if (endHost) {
      session.endSession();
    } else {
      session.disconnectLocally();
    }
  }

  function handleApplyFileMentions(paths: string[], template: FileMentionTemplate) {
    closeModal();
    const prefix = isAiCliTab ? "@" : "";
    if (activeViewMode === "chat") {
      setDraft((prev) => insertFileMentionsIntoDraft(prev, paths, template, prefix));
      return;
    }
    const formatted = insertFileMentionsIntoDraft("", paths, template, prefix);
    if (formatted) {
      sendTextToActiveTerminal(formatted);
    }
    setFocusSignal((prev) => prev + 1);
  }

  const banner = resolveComposerBanner({
    validationError: null,
    voiceError: voice.recorderError,
    modelLoadError: voice.modelLoadError,
    offlinePackMissing: voice.offlinePackMissing,
    offlinePackReason: voice.offlinePackReason,
    offlinePackStatus: voice.offlinePackStatus,
    voiceNotice: voice.voiceNotice,
    flowState: voice.voiceFlow.flowState,
  });

  function handleBannerAction(kind: ComposerBannerActionKind) {
    if (kind === "install_offline_pack") {
      void voice.handleInstallOfflineSpeechPack();
    } else if (kind === "open_settings") {
      openModal({ type: "settings" });
    } else if (kind === "cancel_confirm") {
      voice.handleCancelConfirmation();
    }
  }

  const micView = getMicButtonPresentation({
    micPill: voice.micPill,
    voiceStatus: voice.recorderStatus,
    flowState: voice.voiceFlow.flowState,
    speaking: voice.speaking,
    hasToggleHandler: true,
  });

  const statusColor =
    session.status === "connected"
      ? COLORS.success
      : session.status === "reconnecting"
        ? COLORS.warningBright
        : COLORS.textMuted;

  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const { bottomInset, safeArea } = useBottomInset();

  const noticeSlot = banner ? (
    <View
      style={[
        styles.bannerRow,
        banner.tone === "error"
          ? styles.bannerError
          : banner.tone === "warning"
            ? styles.bannerWarning
            : styles.bannerNotice,
      ]}
    >
      <Text
        style={[
          styles.bannerText,
          banner.tone === "error" ? styles.bannerTextError : styles.bannerTextNotice,
        ]}
      >
        {banner.message}
      </Text>
      {banner.actionLabel && banner.actionKind ? (
        <Pressable
          onPress={() => handleBannerAction(banner.actionKind!)}
          accessibilityRole="button"
          accessibilityLabel={banner.actionLabel}
          style={styles.bannerActionBtn}
        >
          <Text style={styles.bannerActionText}>{banner.actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const micSlot = (
    <Pressable
      style={[styles.micBtn, micView.disabled ? styles.micBtnDisabled : undefined]}
      accessibilityRole="button"
      accessibilityLabel={micView.accessibilityLabel}
      disabled={micView.disabled}
      onPress={voice.handleToggleMic}
    >
      <Ionicons
        name={micView.iconName}
        size={COMPOSER_MIC_CONTROL.iconSize}
        color={COLORS.textOnAccent}
      />
    </Pressable>
  );

  return (
    <KeyboardAvoidingView
      style={COMMON_UI.screen}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <SessionHeader
        topInset={safeArea.paddingTop}
        projectName={paired.host.project_name}
        activeProvider={activeProvider}
        connectionStatus={session.status}
        viewMode={session.activeTab ? activeViewMode : undefined}
        onChangeViewMode={session.activeTab ? handleChangeViewMode : undefined}
        onOpenMenu={() => openModal({ type: "sessions" })}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
        onOpenPlans={() => openModal({ type: "plans" })}
        planCount={session.activePlans.length}
        onOpenCliModelPicker={handleOpenCliModelPicker}
        onDisconnectLocally={() => leaveSession(false)}
      />

      <TerminalTabBar
        tabs={session.terminalTabs}
        activeTabId={session.activeTabId}
        onSelectTab={session.selectTerminalTab}
        onCloseTab={handleCloseTab}
        onCreateTab={() => session.createTerminalTab()}
      />

      <View style={[styles.workspaceArea, { backgroundColor: surfaceBg }]}>
        <XtermView
          activeTab={session.activeTab}
          buffer={session.activeTabId ? session.terminalBuffers[session.activeTabId] ?? "" : ""}
          hostIp={paired.qr.ip}
          hidden={showChatOverlay}
          backgroundColor={surfaceBg}
          onScreenSnapshot={handleScreenSnapshot}
          onSendInput={(data) => session.sendTerminalInput(data)}
          onResize={(cols, rows) => {
            if (session.activeTabId) {
              session.resizeTerminal(session.activeTabId, cols, rows);
            }
          }}
          onRestartTab={handleRestartTab}
          onCreateTab={() => session.createTerminalTab()}
          bottomInset={bottomInset}
          micSlot={micSlot}
          noticeSlot={noticeSlot}
          focusSignal={focusSignal}
        />

        {showChatOverlay && session.activeTab ? (
          <TerminalChatOverlay
            activeTab={session.activeTab}
            projectName={paired.host.project_name}
            turns={turnsByTab[session.activeTab.tab_id] ?? []}
            frozenLeadingOutput={frozenLeadingByTab[session.activeTab.tab_id]}
            snapshot={snapshotsByTab[session.activeTab.tab_id] ?? null}
            backgroundColor={surfaceBg}
            hostIp={paired.qr.ip}
            draft={draft}
            onChangeDraft={setDraft}
            onSubmitPrompt={(text) => {
              submitPromptToActiveTab(text);
            }}
            onSendRawInput={(data) => {
              session.sendTerminalInput(data);
            }}
            onSendMenuSequences={sendMenuSequences}
            onRestartTab={handleRestartTab}
            micSlot={micSlot}
            noticeSlot={noticeSlot}
            bottomInset={bottomInset}
          />
        ) : null}
      </View>

      <SideNavDrawer
        visible={activeModal.type === "sessions"}
        projects={savedProjects}
        activeProjectId={activeProjectId}
        activeProjectName={paired.host.project_name}
        onlineProjectIds={onlineProjectIds}
        connectingProjectId={connectingProjectId}
        activeTabs={session.terminalTabs}
        activeTabId={session.activeTabId}
        displayName={settings.displayName}
        onSelectProject={(projectId) => {
          if (projectId === activeProjectId) {
            closeModal();
            return;
          }
          void onSelectProject(projectId).then((result) => {
            closeModal();
            if (!result.ok) {
              setDrawerAlertError(result.error);
            }
          });
        }}
        onRemoveProject={(projectId) => {
          void onRemoveProject(projectId).then(() => {
            if (projectId === activeProjectId) {
              leaveSession(false);
            }
          });
        }}
        onSelectTab={(tabId) => {
          session.selectTerminalTab(tabId);
          closeModal();
        }}
        onCreateTerminal={() => {
          session.createTerminalTab();
          closeModal();
        }}
        onOpenSettings={() => openModal({ type: "settings" })}
        onClose={closeModal}
      />

      <SettingsScreen
        visible={activeModal.type === "settings"}
        settings={settings}
        localModels={localModels}
        loadError={settingsLoadError}
        savedConversationCount={savedProjects.length}
        onClearSavedHistory={onClearSavedHistory}
        pairedSession={{
          hostAddress: `${paired.qr.ip}:${paired.qr.port}`,
          connectionStatus: session.status,
          statusColor,
          speakerMuted: voice.speakerMuted,
          onToggleSpeaker: voice.handleToggleMute,
          usage: session.usage,
          usageLoading: session.usageLoading,
          usageError: session.usageError,
          onRefreshUsage: () => void session.refreshUsage(),
          onRequestEndSession: () => openModal({ type: "endSession" }),
          taskRunning,
        }}
        onSave={onSaveSettings}
        onClose={closeModal}
      />

      <FailureModal
        message={drawerAlertError}
        onClose={() => setDrawerAlertError(null)}
      />

      <ConfirmActionModal
        request={session.pendingConfirm}
        onRespond={session.respondConfirm}
      />

      <FileTreeModal
        visible={activeModal.type === "fileTree"}
        projectName={paired.host.project_name}
        files={session.contextFiles}
        mode={isAiCliTab ? "agent" : "shell"}
        onRefresh={() => void session.refreshMetadata()}
        onApplyMentions={handleApplyFileMentions}
        onClose={closeModal}
      />

      <PlanDrawerModal
        visible={activeModal.type === "plans"}
        plans={session.activePlans}
        projectFiles={session.contextFiles}
        taskRunning={taskRunning}
        micPill={voice.micPill}
        voiceStatus={voice.recorderStatus}
        voiceFlowState={voice.voiceFlow.flowState}
        speaking={voice.speaking}
        onToggleMic={voice.handleToggleMic}
        onStartPlan={() => {
          closeModal();
          if (activeViewMode === "chat") {
            setDraft("/plan ");
            return;
          }
          sendTextToActiveTerminal("/plan ");
          setFocusSignal((prev) => prev + 1);
        }}
        onApprovePlan={(plan) => {
          const sent =
            activeViewMode === "chat"
              ? submitPromptToActiveTab("Approved. Proceed with the plan.")
              : sendTextToActiveTerminal("Approved. Proceed with the plan.") &&
                session.sendTerminalInput("\r", session.activeTabId ?? undefined);
          if (sent) {
            session.setPlanStatus(plan.id, "approved");
          }
          return sent;
        }}
        onRequestPlanChange={(plan, comment) => {
          const sent =
            activeViewMode === "chat"
              ? submitPromptToActiveTab(comment)
              : sendTextToActiveTerminal(comment) &&
                session.sendTerminalInput("\r", session.activeTabId ?? undefined);
          if (sent) {
            session.setPlanStatus(plan.id, "changes_requested");
          }
          return sent;
        }}
        onDisregardPlan={(plan) => {
          session.setPlanStatus(plan.id, "disregarded");
        }}
        onClose={closeModal}
      />

      <EndSessionModal
        visible={activeModal.type === "endSession"}
        projectName={paired.host.project_name}
        onCancel={closeModal}
        onConfirmEnd={() => leaveSession(true)}
        onDisconnectLocally={() => leaveSession(false)}
      />

      <StatusBar style="light" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  workspaceArea: {
    flex: 1,
    position: "relative",
  },
  micBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  micBtnDisabled: {
    opacity: 0.45,
  },
  bannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bannerError: {
    backgroundColor: COLORS.dangerBg,
    borderTopColor: COLORS.dangerBorder,
  },
  bannerWarning: {
    backgroundColor: COLORS.warningBgAlt,
    borderTopColor: COLORS.warningStrong,
  },
  bannerNotice: {
    backgroundColor: COLORS.bgCode,
    borderTopColor: COLORS.borderSubtle,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  bannerTextError: {
    color: COLORS.dangerTint,
  },
  bannerTextNotice: {
    color: COLORS.textSecondary,
  },
  bannerActionBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bannerActionText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "700",
  },
});
