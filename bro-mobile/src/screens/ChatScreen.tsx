import { useEffect, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, TextInput } from "react-native";
import { StatusBar } from "expo-status-bar";
import type { VoiceModalTarget } from "../constants/voiceAgentRules";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { mapChatModalToVoiceModal } from "../services/voice/voiceAppActions";
import { CommandComposer } from "../components/chat/CommandComposer";
import { SessionHeader } from "../components/chat/SessionHeader";
import { TerminalTabBar } from "../components/chat/TerminalTabBar";
import { XtermView } from "../components/chat/XtermView";
import { ConfirmActionModal } from "../components/modals/ConfirmActionModal";
import { EndSessionModal } from "../components/modals/EndSessionModal";
import { FileTreeModal } from "../components/modals/FileTreeModal";
import { SideNavDrawer } from "../components/modals/SideNavDrawer";
import { FailureModal } from "../components/ui";
import type { ConnectConversationResult, PairedState } from "../hooks/useAppBoot";
import { useBrogrammerSession } from "../hooks/useBrogrammerSession";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { insertFileMentionsIntoDraft, type FileMentionTemplate } from "../services/session/fileTree";
import {
  computeTerminalDraftDelta,
  sanitizeLiveTerminalDraft,
} from "../services/session/terminalTabs";
import type { SavedProjectRecord } from "../services/session/projects";
import { getKeyboardAvoidingConfig } from "../services/ui/layout";
import { validateTerminalInput } from "../services/ui/validation";
import type { AppSettings } from "../services/core/settings";
import { COLORS, COMMON_UI } from "../theme";
import type { AgentMode, CommandMode } from "../types/protocol";
import { SettingsScreen } from "./SettingsScreen";

type ActiveModal =
  | { type: "none" }
  | { type: "settings" }
  | { type: "sessions" }
  | { type: "fileTree" }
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
  const [activeModal, setActiveModal] = useState<ActiveModal>({ type: "none" });
  const [drawerAlertError, setDrawerAlertError] = useState<string | null>(null);

  const composerInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mirroredDraftByTabRef = useRef<Record<string, string>>({});
  const lastActiveTabIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (focusTimerRef.current !== null) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, []);

  const activeTabId = session.activeTabId;
  const activeTabStatus = session.activeTab?.status ?? null;
  const activeProvider = session.activeTab?.provider ?? "shell";
  const isAiCliTab = activeProvider !== "shell";

  // Keep per-tab mirrored drafts isolated across tab switches, exits, and closes.
  useEffect(() => {
    const validIds = new Set(session.terminalTabs.map((tab) => tab.tab_id));
    for (const id of Object.keys(mirroredDraftByTabRef.current)) {
      if (!validIds.has(id)) {
        delete mirroredDraftByTabRef.current[id];
      }
    }
    if (activeTabId && activeTabStatus === "exited") {
      delete mirroredDraftByTabRef.current[activeTabId];
    }
    if (lastActiveTabIdRef.current !== activeTabId) {
      lastActiveTabIdRef.current = activeTabId;
      const saved = activeTabId ? mirroredDraftByTabRef.current[activeTabId] ?? "" : "";
      setDraft(saved);
    }
  }, [activeTabId, activeTabStatus, session.terminalTabs]);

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
    setDraft,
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

  function applyDraftAndFocus(update: () => void) {
    closeModal();
    update();
    if (focusTimerRef.current !== null) {
      clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      if (mountedRef.current) {
        composerInputRef.current?.focus();
      }
    }, 150);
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

  function syncDraftToTerminal(nextDraft: string, tabId: string | null) {
    if (!tabId || session.activeTab?.status !== "running") {
      return;
    }
    const prevMirrored = mirroredDraftByTabRef.current[tabId] ?? "";
    const delta = computeTerminalDraftDelta(prevMirrored, nextDraft);
    if (!delta) {
      return;
    }
    if (session.sendTerminalInput(delta, tabId)) {
      mirroredDraftByTabRef.current[tabId] = sanitizeLiveTerminalDraft(nextDraft);
    }
  }

  function clearMirroredDraft(tabId: string | null) {
    if (tabId) {
      delete mirroredDraftByTabRef.current[tabId];
    }
    setDraft("");
  }

  function handleComposerDraftChange(nextDraft: string) {
    voice.handleManualDraftChange(nextDraft);
    syncDraftToTerminal(nextDraft, session.activeTabId);
  }

  function handleTerminalSurfaceInput(data: string) {
    const sent = session.sendTerminalInput(data);
    if (sent && session.activeTabId && (data === "\x03" || data === "\r")) {
      clearMirroredDraft(session.activeTabId);
    }
  }

  function handleRestartTab(tabId: string) {
    if (session.restartTerminalTab(tabId)) {
      delete mirroredDraftByTabRef.current[tabId];
      if (tabId === session.activeTabId) {
        setDraft("");
      }
    }
  }

  function handleApplyFileMentions(paths: string[], template: FileMentionTemplate) {
    const prefix = isAiCliTab ? "@" : "";
    const nextDraft = insertFileMentionsIntoDraft(draft, paths, template, prefix);
    applyDraftAndFocus(() => handleComposerDraftChange(nextDraft));
  }

  function handleSendTerminalLine(text: string): boolean {
    const tabId = session.activeTabId;
    if (!tabId || session.activeTab?.status !== "running") {
      return false;
    }
    const prevMirrored = mirroredDraftByTabRef.current[tabId] ?? "";
    const safePrev = sanitizeLiveTerminalDraft(prevMirrored);
    const safeDraft = sanitizeLiveTerminalDraft(draft);
    // Avoid re-sending already mirrored text or trimming a trailing space the user just typed.
    const payload =
      safePrev === safeDraft ? "\r" : `${computeTerminalDraftDelta(safePrev, text)}\r`;
    if (!session.sendTerminalInput(payload, tabId)) {
      return false;
    }
    mirroredDraftByTabRef.current[tabId] = "";
    voice.resetAfterCommandSend();
    return true;
  }

  const statusColor =
    session.status === "connected"
      ? COLORS.success
      : session.status === "reconnecting"
        ? COLORS.warningBright
        : COLORS.textMuted;

  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const { bottomInset, safeArea } = useBottomInset();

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
        onOpenMenu={() => openModal({ type: "sessions" })}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
        onOpenCliModelPicker={session.openActiveTabModelPicker}
        onDisconnectLocally={() => leaveSession(false)}
      />

      <TerminalTabBar
        tabs={session.terminalTabs}
        activeTabId={session.activeTabId}
        onSelectTab={session.selectTerminalTab}
        onCloseTab={session.closeTerminalTab}
        onCreateTab={() => session.createTerminalTab()}
      />

      <XtermView
        activeTab={session.activeTab}
        buffer={session.activeTabId ? session.terminalBuffers[session.activeTabId] ?? "" : ""}
        onSendInput={handleTerminalSurfaceInput}
        onResize={(cols, rows) => {
          if (session.activeTabId) {
            session.resizeTerminal(session.activeTabId, cols, rows);
          }
        }}
        onRestartTab={handleRestartTab}
        onCreateTab={() => session.createTerminalTab()}
        onTapViewport={() => composerInputRef.current?.focus()}
      />

      <CommandComposer
        mode={mode}
        taskRunning={taskRunning}
        draft={draft}
        onDraftChange={handleComposerDraftChange}
        micPill={voice.micPill}
        voiceFlowState={voice.voiceFlow.flowState}
        speaking={voice.speaking}
        contextFiles={session.contextFiles}
        onRefreshContextFiles={
          session.contextFiles.length === 0 ? () => void session.refreshMetadata() : undefined
        }
        bottomInset={bottomInset}
        voiceStatus={voice.recorderStatus}
        voiceError={voice.recorderError}
        voiceNotice={voice.voiceNotice}
        modelLoadError={voice.modelLoadError}
        offlinePackMissing={voice.offlinePackMissing}
        offlinePackReason={voice.offlinePackReason}
        offlinePackStatus={voice.offlinePackStatus}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
        onInstallOfflineSpeechPack={() => void voice.handleInstallOfflineSpeechPack()}
        onOpenModelSettings={() => openModal({ type: "settings" })}
        onCancelConfirmation={voice.handleCancelConfirmation}
        inputRef={composerInputRef}
        onToggleMic={voice.handleToggleMic}
        validateDraft={validateTerminalInput}
        onSend={handleSendTerminalLine}
        onCancelTask={() => handleTerminalSurfaceInput("\x03")}
        onEmptyBackspace={() => handleTerminalSurfaceInput("\x7f")}
        onEmptyEnter={() => handleTerminalSurfaceInput("\r")}
      />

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
