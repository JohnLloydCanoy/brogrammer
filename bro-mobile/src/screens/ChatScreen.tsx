import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { COMPOSER_MIC_CONTROL } from "../constants/composerControls";
import type { VoiceModalTarget } from "../constants/voiceAgentRules";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { mapChatModalToVoiceModal } from "../services/voice/voiceAppActions";
import {
  resolveComposerBanner,
  type ComposerBannerActionKind,
} from "../services/voice/voiceMicGate";
import { getMicButtonPresentation } from "../services/ui/composerHelpers";
import { SessionHeader } from "../components/chat/SessionHeader";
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
import type { AgentMode, CommandMode } from "../types/protocol";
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

  const activeProvider = session.activeTab?.provider ?? "shell";
  const isAiCliTab = activeProvider !== "shell";

  function sendTextToActiveTerminal(raw: string): boolean {
    const clean = raw.replace(/[\x00-\x1f\x7f]/g, "");
    if (!clean || !session.activeTabId || session.activeTab?.status !== "running") {
      return false;
    }
    return session.sendTerminalInput(clean, session.activeTabId);
  }

  function handleVoiceDraft(nextDraft: string) {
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
        onOpenMenu={() => openModal({ type: "sessions" })}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
        onOpenPlans={() => openModal({ type: "plans" })}
        planCount={session.activePlans.length}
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
        hostIp={paired.qr.ip}
        onSendInput={(data) => session.sendTerminalInput(data)}
        onResize={(cols, rows) => {
          if (session.activeTabId) {
            session.resizeTerminal(session.activeTabId, cols, rows);
          }
        }}
        onRestartTab={session.restartTerminalTab}
        onCreateTab={() => session.createTerminalTab()}
        bottomInset={bottomInset}
        micSlot={micSlot}
        noticeSlot={noticeSlot}
        focusSignal={focusSignal}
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
          sendTextToActiveTerminal("/plan ");
          setFocusSignal((prev) => prev + 1);
        }}
        onApprovePlan={(plan) => {
          const sent =
            sendTextToActiveTerminal("Approved. Proceed with the plan.") &&
            session.sendTerminalInput("\r", session.activeTabId ?? undefined);
          if (sent) {
            session.setPlanStatus(plan.id, "approved");
          }
          return sent;
        }}
        onRequestPlanChange={(plan, comment) => {
          const sent =
            sendTextToActiveTerminal(comment) &&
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
