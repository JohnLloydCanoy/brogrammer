import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  StatusBar as RNStatusBar,
  StyleSheet,
  TextInput,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { CommandComposer } from "../components/CommandComposer";
import { ConfirmActionModal } from "../components/ConfirmActionModal";
import { EditSummaryCard } from "../components/EditSummaryCard";
import { EndSessionModal } from "../components/EndSessionModal";
import { FileTreeModal } from "../components/FileTreeModal";
import { ModeToolbar } from "../components/ModeToolbar";
import { ModelPickerModal } from "../components/ModelPickerModal";
import { OutputStreamView } from "../components/OutputStreamView";
import { PlanDrawerModal } from "../components/PlanDrawerModal";
import { SessionHeader } from "../components/SessionHeader";
import { SessionPickerModal } from "../components/SessionPickerModal";
import { SlashCommandsModal, type SlashModalTab } from "../components/SlashCommandsModal";
import { COLORS } from "../components/ui";
import type { PairedState } from "../hooks/useAppBoot";
import { useBrogrammerSession, type FeedEntry } from "../hooks/useBrogrammerSession";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { insertFileMentionsIntoDraft, type FileMentionTemplate } from "../services/fileTree";
import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "../services/layout";
import { formatModelSelectionLabel, groupModelOptions } from "../services/models";
import { PLAN_APPROVE_PROMPT, buildPlanRevisionPrompt } from "../services/planDrawerHelpers";
import { shouldRenderEditSummary } from "../services/reviewHelpers";
import { formatActiveChatLabel } from "../services/sessions";
import type { ConversationPlanRecord } from "../services/sessionState";
import type { AppSettings, GeminiKeyTestResult } from "../services/settings";
import {
  applySlashCommandToDraft,
  matchLocalSlashAction,
  mergeSlashCommands,
} from "../services/slashCommands";
import { isModelSelectionState } from "../services/voiceSignals";
import type { AgentMode, CommandMode } from "../types/protocol";
import { SettingsScreen } from "./SettingsScreen";

type ActiveModal =
  | { type: "none" }
  | { type: "settings" }
  | { type: "sessions" }
  | { type: "models" }
  | { type: "plans" }
  | { type: "fileTree" }
  | { type: "slash"; tab: SlashModalTab }
  | { type: "endSession" };

export interface ChatScreenProps {
  paired: PairedState;
  settings: AppSettings;
  settingsLoadError: string | null;
  autoStartListening: boolean;
  onUnpair: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onTestApiKey: (apiKey: string, modelId?: string) => Promise<GeminiKeyTestResult>;
  onClearApiKey: () => Promise<void>;
  onClearBackupApiKey: () => Promise<void>;
}

export function ChatScreen({
  paired,
  settings,
  settingsLoadError,
  autoStartListening,
  onUnpair,
  onSaveSettings,
  onTestApiKey,
  onClearApiKey,
  onClearBackupApiKey,
}: ChatScreenProps) {
  const session = useBrogrammerSession(
    paired.qr,
    paired.host,
    onUnpair,
    settings.conversationRetentionHours,
  );

  const [mode, setMode] = useState<CommandMode>("agent");
  const [agentMode, setAgentMode] = useState<AgentMode>("safe");
  const [draft, setDraft] = useState("");
  const [activeModal, setActiveModal] = useState<ActiveModal>({ type: "none" });

  const composerInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  const voice = useVoiceAssistant({
    projectName: paired.host.project_name,
    session,
    settings,
    autoStartListening,
    mode,
    setMode,
    agentMode,
    draft,
    setDraft,
  });

  const modelFamilies = useMemo(() => groupModelOptions(session.models), [session.models]);
  const slashCommands = useMemo(
    () => mergeSlashCommands(session.commands),
    [session.commands],
  );

  const closeModal = () => setActiveModal({ type: "none" });

  function scheduleComposerFocus() {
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

  function handleOpenSettings() {
    void session.refreshUsage();
    void session.refreshMetadata();
    setActiveModal({ type: "settings" });
  }

  function handleOpenModelPicker() {
    void session.refreshModels(false);
    setActiveModal({ type: "models" });
  }

  function handleOpenFileTree() {
    void session.refreshMetadata();
    setActiveModal({ type: "fileTree" });
  }

  function handleOpenSlashCommands(tab: SlashModalTab = "browse") {
    void session.refreshCommands();
    setActiveModal({ type: "slash", tab });
  }

  function handleRetryEntry(entry: FeedEntry) {
    if (session.activeTaskId !== null) {
      return;
    }
    session.sendCommand(entry.commandText, entry.mode, agentMode);
  }

  function handleStartPlanFromDrawer() {
    closeModal();
    voice.prepareStartPlanDraft();
    scheduleComposerFocus();
  }

  function handleApplyFileMentions(paths: string[], template: FileMentionTemplate) {
    const mentionPrefix = mode === "shell" ? "" : "@";
    const nextDraft = insertFileMentionsIntoDraft(draft, paths, template, mentionPrefix);
    closeModal();
    voice.handleManualDraftChange(nextDraft);
    scheduleComposerFocus();
  }

  function handleSelectSlashCommand(trigger: string) {
    closeModal();
    if (mode !== "agent") {
      setMode("agent");
    }
    voice.handleManualDraftChange(applySlashCommandToDraft(draft, trigger));
    scheduleComposerFocus();
  }

  function handleApprovePlan(plan: ConversationPlanRecord): boolean {
    if (session.activeTaskId !== null) {
      return false;
    }
    const sent = session.sendCommand(PLAN_APPROVE_PROMPT, "agent", agentMode);
    if (!sent) {
      return false;
    }
    session.setPlanStatus(plan.id, "approved");
    closeModal();
    return true;
  }

  function handleRequestPlanChange(plan: ConversationPlanRecord, comment: string): boolean {
    if (session.activeTaskId !== null) {
      return false;
    }
    const prompt = buildPlanRevisionPrompt(plan.title, comment);
    if (!prompt) {
      return false;
    }
    const sent = session.sendCommand(prompt, "agent", agentMode);
    if (!sent) {
      return false;
    }
    session.setPlanStatus(plan.id, "changes_requested");
    closeModal();
    return true;
  }

  function handleDisregardPlan(plan: ConversationPlanRecord) {
    session.setPlanStatus(plan.id, "disregarded");
  }

  function handleSendCommand(text: string): boolean {
    if (mode === "agent") {
      const localAction = matchLocalSlashAction(text);
      if (localAction) {
        voice.resetAfterCommandSend();
        if (localAction === "new_chat") {
          session.startNewChat();
        } else if (localAction === "open_models") {
          handleOpenModelPicker();
        } else {
          handleOpenSettings();
        }
        return true;
      }
    }
    const sent = session.sendCommand(text, mode, agentMode);
    if (!sent) {
      return false;
    }
    voice.resetAfterCommandSend();
    return true;
  }

  function handleDisconnectLocally() {
    closeModal();
    voice.stopVoiceResources();
    session.disconnectLocally();
  }

  function handleConfirmEndSession() {
    closeModal();
    voice.stopVoiceResources();
    session.endSession();
  }

  const activeChatLabel = formatActiveChatLabel(
    session.activeConversationId,
    session.sessions,
  );
  const activeModelLabel = formatModelSelectionLabel(session.modelSelection);
  const statusColor =
    session.status === "connected"
      ? COLORS.success
      : session.status === "reconnecting"
        ? COLORS.warningBright
        : COLORS.textMuted;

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
      <SessionHeader
        topInset={safeArea.paddingTop}
        projectName={paired.host.project_name}
        mode={mode}
        activeModelLabel={activeModelLabel}
        taskRunning={session.activeTaskId !== null}
        connectionStatus={session.status}
        onOpenMenu={handleOpenSettings}
        onOpenModelPicker={handleOpenModelPicker}
        onStartNewChat={session.startNewChat}
        onOpenFileTree={handleOpenFileTree}
        onDisconnectLocally={handleDisconnectLocally}
      />

      <ModeToolbar
        mode={mode}
        agentMode={agentMode}
        disabled={session.activeTaskId !== null}
        onModeChange={voice.handleModeChange}
        onAgentModeChange={setAgentMode}
      />

      <OutputStreamView
        entries={session.entries}
        displayName={settings.displayName}
        taskRunning={session.activeTaskId !== null}
        isVoiceMenuActive={isModelSelectionState(voice.voiceFlow.flowState)}
        speakingEntryId={voice.speakingEntryId}
        onReadAloud={voice.handleReadAloudEntry}
        onStopReadAloud={voice.handleStopReadAloud}
        onReusePrompt={voice.loadPromptIntoDraft}
        onRetryEntry={handleRetryEntry}
        renderEditCard={(entry) =>
          shouldRenderEditSummary(entry.editSummary) && entry.editSummary ? (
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
        onDraftChange={voice.handleManualDraftChange}
        micPill={voice.micPill}
        voiceFlowState={voice.voiceFlow.flowState}
        speaking={voice.speaking}
        contextFiles={session.contextFiles}
        slashCommands={slashCommands}
        bottomInset={bottomInset}
        voiceStatus={voice.recorderStatus}
        voiceError={voice.recorderError}
        voiceNotice={voice.voiceNotice}
        planCount={session.activePlans.length}
        onOpenPlans={() => setActiveModal({ type: "plans" })}
        onOpenSlashCommands={handleOpenSlashCommands}
        onOpenFileTree={handleOpenFileTree}
        inputRef={composerInputRef}
        onToggleMic={voice.handleToggleMic}
        onSend={handleSendCommand}
        onCancelTask={session.cancelActiveTask}
      />

      <SessionPickerModal
        visible={activeModal.type === "sessions"}
        sessions={session.sessions}
        activeConversationId={session.activeConversationId}
        onSelect={session.setActiveConversationId}
        onRefresh={() => void session.refreshMetadata()}
        onClose={closeModal}
      />

      <ModelPickerModal
        visible={activeModal.type === "models"}
        families={modelFamilies}
        selection={session.modelSelection}
        loading={session.modelsLoading}
        error={session.modelsError}
        onSelect={session.setModelSelection}
        onRefresh={() => void session.refreshModels(true)}
        onClose={closeModal}
      />

      <SettingsScreen
        visible={activeModal.type === "settings"}
        settings={settings}
        loadError={settingsLoadError}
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
          activeChatLabel,
          onOpenSessions: () => {
            void session.refreshMetadata();
            setActiveModal({ type: "sessions" });
          },
          onRequestEndSession: () => setActiveModal({ type: "endSession" }),
          taskRunning: session.activeTaskId !== null,
        }}
        onSave={onSaveSettings}
        onTestApiKey={onTestApiKey}
        onClearApiKey={onClearApiKey}
        onClearBackupApiKey={onClearBackupApiKey}
        onClose={closeModal}
      />

      <ConfirmActionModal
        request={session.pendingConfirm}
        onRespond={session.respondConfirm}
      />

      <PlanDrawerModal
        visible={activeModal.type === "plans"}
        plans={session.activePlans}
        taskRunning={session.activeTaskId !== null}
        onStartPlan={handleStartPlanFromDrawer}
        onApprovePlan={handleApprovePlan}
        onRequestPlanChange={handleRequestPlanChange}
        onDisregardPlan={handleDisregardPlan}
        onClose={closeModal}
      />

      <FileTreeModal
        visible={activeModal.type === "fileTree"}
        projectName={paired.host.project_name}
        files={session.contextFiles}
        mode={mode}
        onRefresh={() => void session.refreshMetadata()}
        onApplyMentions={handleApplyFileMentions}
        onClose={closeModal}
      />

      <SlashCommandsModal
        visible={activeModal.type === "slash"}
        commands={slashCommands}
        loading={session.commandsLoading}
        loadError={session.commandsError}
        initialTab={activeModal.type === "slash" ? activeModal.tab : "browse"}
        onRefresh={() => void session.refreshCommands()}
        onSelectCommand={handleSelectSlashCommand}
        onCreateSkill={session.createSkill}
        onClose={closeModal}
      />

      <EndSessionModal
        visible={activeModal.type === "endSession"}
        projectName={paired.host.project_name}
        onCancel={closeModal}
        onConfirmEnd={handleConfirmEndSession}
        onDisconnectLocally={handleDisconnectLocally}
      />

      <StatusBar style="light" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  workspace: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
});
