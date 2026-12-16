import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import type { VoiceModalTarget } from "../constants/voiceAgentRules";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { OFFLINE_SPEECH_PACK_MISSING_MESSAGE } from "../services/stt";
import { mapChatModalToVoiceModal } from "../services/voiceAppActions";
import { CommandComposer } from "../components/chat/CommandComposer";
import { EditSummaryCard } from "../components/chat/EditSummaryCard";
import { ModeToolbar } from "../components/chat/ModeToolbar";
import { OutputStreamView } from "../components/chat/OutputStreamView";
import { SessionHeader } from "../components/chat/SessionHeader";
import { ConfirmActionModal } from "../components/modals/ConfirmActionModal";
import { EndSessionModal } from "../components/modals/EndSessionModal";
import { FileTreeModal } from "../components/modals/FileTreeModal";
import { ModelPickerModal } from "../components/modals/ModelPickerModal";
import { PlanDrawerModal } from "../components/modals/PlanDrawerModal";
import { SessionPickerModal } from "../components/modals/SessionPickerModal";
import { SlashCommandsModal, type SlashModalTab } from "../components/modals/SlashCommandsModal";
import type { PairedState } from "../hooks/useAppBoot";
import { useBrogrammerSession, type FeedEntry } from "../hooks/useBrogrammerSession";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { insertFileMentionsIntoDraft, type FileMentionTemplate } from "../services/fileTree";
import { getKeyboardAvoidingConfig } from "../services/layout";
import { formatModelSelectionLabel, groupModelOptions } from "../services/models";
import { PLAN_APPROVE_PROMPT, buildPlanRevisionPrompt } from "../services/planDrawerHelpers";
import { shouldRenderEditSummary } from "../services/reviewHelpers";
import { formatActiveChatLabel } from "../services/sessions";
import type { ConversationPlanRecord, PlanStatus } from "../services/sessionState";
import type { AppSettings, GeminiKeyTestResult } from "../services/settings";
import {
  applySlashCommandToDraft,
  matchLocalSlashAction,
  mergeSlashCommands,
} from "../services/slashCommands";
import { isModelSelectionState } from "../services/voiceSignals";
import { COLORS, COMMON_UI } from "../theme";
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
  localModels: UseLocalModelManagerResult;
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
  localModels,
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

  function openVoiceModal(modal: VoiceModalTarget) {
    if (modal === "files") {
      openModal({ type: "fileTree" });
      return;
    }
    if (modal === "slash") {
      openModal({ type: "slash", tab: "browse" });
      return;
    }
    openModal({ type: modal });
  }

  const voice = useVoiceAssistant({
    projectName: paired.host.project_name,
    session,
    settings,
    autoStartListening,
    localModels,
    activeModal: mapChatModalToVoiceModal(activeModal.type),
    mode,
    setMode,
    agentMode,
    setAgentMode,
    draft,
    setDraft,
    onOpenModal: openVoiceModal,
    onCloseModal: () => setActiveModal({ type: "none" }),
    onEndSession: () => leaveSession(true),
  });

  const modelFamilies = useMemo(() => groupModelOptions(session.models), [session.models]);
  const slashCommands = useMemo(() => mergeSlashCommands(session.commands), [session.commands]);
  const taskRunning = session.activeTaskId !== null;
  const closeModal = () => setActiveModal({ type: "none" });

  function openModal(next: ActiveModal) {
    if (next.type === "settings") {
      void session.refreshUsage();
      void session.refreshMetadata();
    } else if (next.type === "models") {
      void session.refreshModels(false);
    } else if (next.type === "fileTree" || next.type === "sessions") {
      void session.refreshMetadata();
    } else if (next.type === "slash") {
      void session.refreshCommands();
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

  function submitPlanAction(
    plan: ConversationPlanRecord,
    prompt: string | null,
    status: PlanStatus,
  ): boolean {
    if (taskRunning || !prompt) {
      return false;
    }
    if (!session.sendCommand(prompt, "agent", agentMode)) {
      return false;
    }
    session.setPlanStatus(plan.id, status);
    closeModal();
    return true;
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

  function handleRetryEntry(entry: FeedEntry) {
    if (!taskRunning) {
      session.sendCommand(entry.commandText, entry.mode, agentMode);
    }
  }

  function handleApplyFileMentions(paths: string[], template: FileMentionTemplate) {
    const nextDraft = insertFileMentionsIntoDraft(
      draft,
      paths,
      template,
      mode === "shell" ? "" : "@",
    );
    applyDraftAndFocus(() => voice.handleManualDraftChange(nextDraft));
  }

  function handleSelectSlashCommand(trigger: string) {
    applyDraftAndFocus(() => {
      if (mode !== "agent") {
        setMode("agent");
      }
      voice.handleManualDraftChange(applySlashCommandToDraft(draft, trigger));
    });
  }

  function handleSendCommand(text: string): boolean {
    if (mode === "agent") {
      const localAction = matchLocalSlashAction(text);
      if (localAction) {
        voice.resetAfterCommandSend();
        if (localAction === "new_chat") {
          session.startNewChat();
        } else {
          openModal({ type: localAction === "open_models" ? "models" : "settings" });
        }
        return true;
      }
    }
    if (!session.sendCommand(text, mode, agentMode)) {
      return false;
    }
    voice.resetAfterCommandSend();
    return true;
  }

  const activeChatLabel = formatActiveChatLabel(session.activeConversationId, session.sessions);
  const activeModelLabel =
    session.modelSelection.kind === "default" && session.models.length > 0
      ? session.models[0].display_name
      : formatModelSelectionLabel(session.modelSelection);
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
        mode={mode}
        activeModelLabel={activeModelLabel}
        taskRunning={taskRunning}
        connectionStatus={session.status}
        onOpenMenu={() => openModal({ type: "settings" })}
        onOpenModelPicker={() => openModal({ type: "models" })}
        onStartNewChat={session.startNewChat}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
        onDisconnectLocally={() => leaveSession(false)}
      />

      <ModeToolbar
        mode={mode}
        agentMode={agentMode}
        disabled={taskRunning}
        onModeChange={voice.handleModeChange}
        onAgentModeChange={setAgentMode}
      />

      <OutputStreamView
        entries={session.entries}
        displayName={settings.displayName}
        taskRunning={taskRunning}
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

      {voice.offlinePackMissing ? (
        <View style={styles.offlinePackBanner}>
          <Text style={styles.offlinePackText}>
            {OFFLINE_SPEECH_PACK_MISSING_MESSAGE}
          </Text>
          <Pressable
            onPress={() => void voice.handleInstallOfflineSpeechPack()}
            accessibilityRole="button"
            accessibilityLabel="Install Offline Speech Pack"
            style={({ pressed }) => [
              styles.offlinePackButton,
              pressed ? styles.offlinePackButtonPressed : undefined,
            ]}
          >
            <Text style={styles.offlinePackButtonText}>
              Install Offline Speech Pack
            </Text>
          </Pressable>
        </View>
      ) : null}

      <CommandComposer
        mode={mode}
        taskRunning={taskRunning}
        draft={draft}
        onDraftChange={voice.handleManualDraftChange}
        micPill={voice.micPill}
        voiceFlowState={voice.voiceFlow.flowState}
        speaking={voice.speaking}
        contextFiles={session.contextFiles}
        slashCommands={slashCommands}
        slashCommandsError={session.commandsError}
        onRefreshSlashCommands={
          session.commands.length === 0 && !session.commandsLoading
            ? () => void session.refreshCommands()
            : undefined
        }
        bottomInset={bottomInset}
        voiceStatus={voice.recorderStatus}
        voiceError={voice.recorderError}
        voiceNotice={voice.voiceNotice}
        planCount={session.activePlans.length}
        onOpenPlans={() => openModal({ type: "plans" })}
        onOpenSlashCommands={(tab = "browse") => openModal({ type: "slash", tab })}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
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
          onOpenSessions: () => openModal({ type: "sessions" }),
          onRequestEndSession: () => openModal({ type: "endSession" }),
          taskRunning,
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
        taskRunning={taskRunning}
        onStartPlan={() => applyDraftAndFocus(voice.prepareStartPlanDraft)}
        onApprovePlan={(plan) => submitPlanAction(plan, PLAN_APPROVE_PROMPT, "approved")}
        onRequestPlanChange={(plan, comment) =>
          submitPlanAction(plan, buildPlanRevisionPrompt(plan.title, comment), "changes_requested")
        }
        onDisregardPlan={(plan) => session.setPlanStatus(plan.id, "disregarded")}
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
        onConfirmEnd={() => leaveSession(true)}
        onDisconnectLocally={() => leaveSession(false)}
      />

      <StatusBar style="light" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  offlinePackBanner: {
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  offlinePackText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  offlinePackButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.accent,
  },
  offlinePackButtonPressed: {
    opacity: 0.85,
  },
  offlinePackButtonText: {
    color: COLORS.textOnAccent,
    fontSize: 12,
    fontWeight: "600",
  },
});
