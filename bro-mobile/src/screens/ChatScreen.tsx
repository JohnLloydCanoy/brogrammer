import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { COMPOSER_MIC_CONTROL } from "../constants/composerControls";
import { HOME_FONTS, resolveHomeTheme } from "../constants/homeThemes";
import { DEFAULT_SURFACE_THEME, resolveSurfaceBg } from "../constants/surfaceThemes";
import type { VoiceModalTarget } from "../constants/voiceAgentRules";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { mapChatModalToVoiceModal } from "../services/voice/voiceAppActions";
import {
  buildLiveDraftPreview,
  computeHoldTextProgress,
} from "../services/voice/speechCleaner";
import {
  getLiveCancelAccessibilityLabel,
  resolveComposerBanner,
  type ComposerBannerActionKind,
} from "../services/voice/voiceMicGate";
import {
  formatOptimisticAttachmentInput,
  getMicButtonPresentation,
} from "../services/ui/composerHelpers";
import {
  MAX_ATTACHMENT_BYTES,
  pickDeviceFiles,
  pickDeviceImages,
  readAttachmentBase64,
  removePendingAttachment,
  validateAndMergeAttachments,
  type PendingAttachment,
} from "../services/session/attachments";
import {
  createOptimisticChatTurn,
  isClearCliPrompt,
  isSilentCliPrompt,
  mergeOptimisticTurn,
  shouldAutoSwitchToTerminalOnAlternate,
  shouldClearOptimisticTurn,
  type PendingOptimisticTurn,
  type TabViewMode,
} from "../services/session/terminalChatView";
import { SessionHeader } from "../components/chat/SessionHeader";
import { TerminalChatOverlay } from "../components/chat/TerminalChatOverlay";
import { TerminalTabBar } from "../components/chat/TerminalTabBar";
import { XtermView } from "../components/chat/XtermView";
import { ConfirmActionModal } from "../components/modals/ConfirmActionModal";
import { EndSessionModal } from "../components/modals/EndSessionModal";
import { FileTreeModal } from "../components/modals/FileTreeModal";
import { ModelPickerModal } from "../components/modals/ModelPickerModal";
import { PlanDrawerModal } from "../components/modals/PlanDrawerModal";
import { SideNavDrawer } from "../components/modals/SideNavDrawer";
import { SlashCommandsModal } from "../components/modals/SlashCommandsModal";
import { LiveVoiceDock } from "../components/voice/LiveVoiceDock";
import { FailureModal } from "../components/ui";
import {
  DEFAULT_MODEL_SELECTION,
  formatHeaderLabelFromMeta,
  groupModelOptions,
  shouldLoadProviderModels,
  shouldShowAccountQuota,
} from "../services/session/models";
import {
  getSlashCommandsForProvider,
  type AiCliProvider,
} from "../services/session/chatSuggestions";
import { applySlashCommandToDraft } from "../services/session/slashCommands";
import type { ConnectConversationResult, PairedState } from "../hooks/useAppBoot";
import { useBrogrammerSession } from "../hooks/useBrogrammerSession";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { insertFileMentionsIntoDraft, type FileMentionTemplate } from "../services/session/fileTree";
import type { SavedProjectRecord } from "../services/session/projects";
import { getKeyboardAvoidingConfig } from "../services/ui/layout";
import { fetchFileContent, uploadAttachment } from "../services/network/api";
import { reportClientError } from "../services/core/clientLogger";
import type { AppSettings } from "../services/core/settings";
import { COLORS } from "../theme";
import type { AgentMode, ChatTurnEntry, CommandMode, TerminalProvider } from "../types/protocol";
import { SettingsScreen } from "./SettingsScreen";

type ActiveModal =
  | { type: "none" }
  | { type: "settings" }
  | { type: "sessions" }
  | { type: "models" }
  | { type: "fileTree" }
  | { type: "plans" }
  | { type: "slash" }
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
  onRefreshOnlineProjects?: () => void;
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
  onRefreshOnlineProjects,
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
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const uploadingRef = useRef(false);
  const [recentBangCommands, setRecentBangCommands] = useState<string[]>([]);
  const [focusSignal, setFocusSignal] = useState(0);
  const [scrollToBottomSignal, setScrollToBottomSignal] = useState(0);
  const [pendingTurnsByTab, setPendingTurnsByTab] = useState<
    Record<string, PendingOptimisticTurn>
  >({});
  const [anchoredTabs, setAnchoredTabs] = useState<Record<string, boolean>>({});
  const optimisticTurnSeqRef = useRef(0);
  const terminalChatStatesRef = useRef(session.terminalChatStates);
  terminalChatStatesRef.current = session.terminalChatStates;
  const [activeModal, setActiveModal] = useState<ActiveModal>({ type: "none" });
  const [drawerAlertError, setDrawerAlertError] = useState<string | null>(null);
  const [tabViewModes, setTabViewModes] = useState<Record<string, TabViewMode>>({});
  const autoSwitchedTabsRef = useRef<Set<string>>(new Set());
  const altSwitchTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const tabProvidersRef = useRef<Record<string, TerminalProvider>>({});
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

  const palette = resolveHomeTheme(settings.uiTheme);
  const rawSurfaceBg = resolveSurfaceBg(settings.surfaceTheme);
  const surfaceBg =
    settings.surfaceTheme === DEFAULT_SURFACE_THEME ? palette.canvas : rawSurfaceBg;
  const activeTabId = session.activeTabId;
  const activeProvider = session.activeTab?.provider ?? "shell";
  const isAiCliTab = activeProvider !== "shell";
  const activeViewMode: TabViewMode = activeTabId ? (tabViewModes[activeTabId] ?? "chat") : "chat";
  const showChatOverlay = Boolean(session.activeTab && activeViewMode === "chat");

  const activeSlashProvider: AiCliProvider = isAiCliTab ? activeProvider : "agy";
  const activeSlashCommands = useMemo(
    () => getSlashCommandsForProvider(activeSlashProvider, session.commandsByProvider),
    [activeSlashProvider, session.commandsByProvider],
  );

  useEffect(() => {
    if (
      session.status === "connected" &&
      (activeProvider === "claude" || activeProvider === "codex") &&
      !session.commandsByProvider[activeProvider] &&
      !session.commandsLoadingByProvider[activeProvider] &&
      !session.commandsErrorByProvider[activeProvider]
    ) {
      void session.loadCommandsForProvider(activeProvider);
    }
  }, [
    session.status,
    activeProvider,
    session.commandsByProvider,
    session.commandsLoadingByProvider,
    session.commandsErrorByProvider,
    session.loadCommandsForProvider,
  ]);

  useEffect(() => {
    if (
      activeProvider !== "shell" &&
      shouldLoadProviderModels({
        connected: session.status === "connected",
        provider: activeProvider,
        cachedModels: session.modelsByProvider[activeProvider],
        loading: Boolean(session.modelsLoadingByProvider[activeProvider]),
        error: session.modelsErrorByProvider[activeProvider] ?? null,
        allowRetryOnError: false,
      })
    ) {
      void session.loadModelsForProvider(activeProvider);
    }
  }, [
    session.status,
    activeProvider,
    session.modelsByProvider,
    session.modelsLoadingByProvider,
    session.modelsErrorByProvider,
    session.loadModelsForProvider,
  ]);

  const activeTabModelSelection = activeTabId
    ? (session.modelSelectionByTab[activeTabId] ?? DEFAULT_MODEL_SELECTION)
    : DEFAULT_MODEL_SELECTION;
  const activeProviderModels =
    activeProvider === "shell" ? [] : (session.modelsByProvider[activeProvider] ?? []);
  const activeModelFamilies = useMemo(
    () => groupModelOptions(activeProviderModels),
    [activeProviderModels],
  );

  function sendTextToActiveTerminal(raw: string): boolean {
    const clean = raw.replace(/[\x00-\x1f\x7f]/g, "");
    if (!clean || !session.activeTabId || session.activeTab?.status !== "running") {
      return false;
    }
    return session.sendTerminalInput(clean, session.activeTabId);
  }

  const activeTabRef = useRef(session.activeTab);
  activeTabRef.current = session.activeTab;

  const triggerScrollToBottom = useCallback(() => {
    setScrollToBottomSignal((prev) => prev + 1);
  }, []);

  const submitPromptToActiveTab = useCallback(
    (raw: string, sensitive = false): boolean => {
      const clean = raw.replace(/[\x00-\x1f\x7f]/g, "");
      const payload = sensitive ? clean : clean.trim();
      const tab = activeTabRef.current;
      if (!payload || !tab || tab.status !== "running") {
        return false;
      }
      const sent = session.submitTerminalChatPrompt(payload, tab.tab_id, sensitive);
      if (!sent) {
        return false;
      }
      if (!sensitive && isClearCliPrompt(payload, tab.provider)) {
        setPendingTurnsByTab((prev) => {
          if (!(tab.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[tab.tab_id];
          return next;
        });
        setAnchoredTabs((prev) => {
          if (!(tab.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[tab.tab_id];
          return next;
        });
      } else if (!sensitive && !isSilentCliPrompt(payload, tab.provider)) {
        const hostTurns = terminalChatStatesRef.current[tab.tab_id]?.turns ?? [];
        optimisticTurnSeqRef.current += 1;
        const pending: PendingOptimisticTurn = {
          turn: createOptimisticChatTurn({
            id: `optimistic-${optimisticTurnSeqRef.current}`,
            input: payload,
            provider: tab.provider,
          }),
          baselineTurnCount: hostTurns.length,
          baselineLastTurnId:
            hostTurns.length > 0 ? hostTurns[hostTurns.length - 1].id : null,
        };
        setPendingTurnsByTab((prev) => ({ ...prev, [tab.tab_id]: pending }));
        setAnchoredTabs((prev) => (prev[tab.tab_id] ? prev : { ...prev, [tab.tab_id]: true }));
      }
      triggerScrollToBottom();
      if (!sensitive) {
        if (payload.startsWith("!") && payload.length > 1) {
          setRecentBangCommands((prev) =>
            [payload, ...prev.filter((item) => item.toLowerCase() !== payload.toLowerCase())].slice(
              0,
              5,
            ),
          );
        }
        setDraft("");
      }
      return true;
    },
    [session.submitTerminalChatPrompt, triggerScrollToBottom],
  );

  const submitPromptWithAttachments = useCallback(
    async (rawText: string) => {
      const clean = rawText.replace(/[\x00-\x1f\x7f]/g, "").trim();
      const tab = activeTabRef.current;
      const items = pendingAttachments;
      if (items.length === 0 || !tab || tab.status !== "running" || uploadingRef.current) {
        return;
      }
      uploadingRef.current = true;
      setUploadingAttachments(true);
      setAttachmentError(null);
      try {
        const uploadedIds: string[] = [];
        for (const item of items) {
          const { base64, sizeBytes } = await readAttachmentBase64(item.uri);
          if (sizeBytes !== null && sizeBytes > MAX_ATTACHMENT_BYTES) {
            throw new Error(
              `${item.name} exceeds ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB limit.`,
            );
          }
          const uploaded = await uploadAttachment(paired.qr, {
            filename: item.name,
            mime_type: item.mimeType,
            data_base64: base64,
          });
          uploadedIds.push(uploaded.id);
        }

        const sent = session.submitTerminalChatPrompt(clean, tab.tab_id, false, uploadedIds);
        if (!sent) {
          setAttachmentError("Not connected to laptop host. Draft and attachments kept.");
          return;
        }
        const hostTurns = terminalChatStatesRef.current[tab.tab_id]?.turns ?? [];
        optimisticTurnSeqRef.current += 1;
        const displayInput = formatOptimisticAttachmentInput(clean, items);
        const pending: PendingOptimisticTurn = {
          turn: createOptimisticChatTurn({
            id: `optimistic-${optimisticTurnSeqRef.current}`,
            input: displayInput,
            provider: tab.provider,
          }),
          baselineTurnCount: hostTurns.length,
          baselineLastTurnId:
            hostTurns.length > 0 ? hostTurns[hostTurns.length - 1].id : null,
        };
        setPendingTurnsByTab((prev) => ({ ...prev, [tab.tab_id]: pending }));
        setAnchoredTabs((prev) => (prev[tab.tab_id] ? prev : { ...prev, [tab.tab_id]: true }));
        triggerScrollToBottom();
        setDraft("");
        setPendingAttachments([]);
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Could not upload attachment(s). Draft kept.";
        setAttachmentError(msg);
        reportClientError("network", "uploadAttachment", err, "warn");
      } finally {
        uploadingRef.current = false;
        setUploadingAttachments(false);
      }
    },
    [paired.qr, pendingAttachments, session.submitTerminalChatPrompt, triggerScrollToBottom],
  );

  const handleSubmitPrompt = useCallback(
    (text: string) => {
      if (pendingAttachments.length > 0) {
        void submitPromptWithAttachments(text);
        return;
      }
      submitPromptToActiveTab(text);
    },
    [pendingAttachments.length, submitPromptWithAttachments, submitPromptToActiveTab],
  );

  const handleSubmitWriteIn = useCallback(
    (text: string, masked: boolean) => {
      submitPromptToActiveTab(text, masked);
    },
    [submitPromptToActiveTab],
  );

  function handleOpenCliModelPicker() {
    openModal({ type: "models" });
  }

  const handleTerminalInput = useCallback(
    (data: string) => {
      session.sendTerminalInput(data);
    },
    [session.sendTerminalInput],
  );

  const handleTerminalResize = useCallback(
    (cols: number, rows: number) => {
      if (activeTabId) {
        session.resizeTerminal(activeTabId, cols, rows);
      }
    },
    [activeTabId, session.resizeTerminal],
  );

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

  // Drive shell-only alternate-buffer auto-switch (300ms debounce) from host chatState.
  const activeChatState = activeTabId ? (session.terminalChatStates[activeTabId] ?? null) : null;
  const activeAltBuffer = activeChatState?.meta.is_alternate_buffer ?? false;
  const activeLastKnownModelMeta =
    (activeTabId ? session.lastKnownModelMetaByTab[activeTabId] : undefined) ??
    (activeProvider !== "shell"
      ? session.lastKnownModelMetaByProvider[activeProvider]
      : undefined) ??
    null;
  const activeHeaderModelLabel = formatHeaderLabelFromMeta(
    activeChatState?.meta,
    activeTabModelSelection,
    {
      provider: activeProvider,
      lastKnownMeta: activeLastKnownModelMeta,
      providerModels: activeProviderModels,
    },
  );
  useEffect(() => {
    if (!activeTabId) {
      return;
    }
    const provider = tabProvidersRef.current[activeTabId] ?? activeProvider;
    if (!shouldAutoSwitchToTerminalOnAlternate(provider)) {
      cancelPendingAltSwitch(activeTabId);
      autoSwitchedTabsRef.current.delete(activeTabId);
      return;
    }
    if (activeAltBuffer) {
      if (altSwitchTimersRef.current[activeTabId] !== undefined) {
        return;
      }
      altSwitchTimersRef.current[activeTabId] = setTimeout(() => {
        delete altSwitchTimersRef.current[activeTabId];
        const latestProvider = tabProvidersRef.current[activeTabId] ?? "shell";
        if (!shouldAutoSwitchToTerminalOnAlternate(latestProvider)) {
          return;
        }
        setTabViewModes((prev) => {
          const current = prev[activeTabId] ?? "chat";
          if (current === "terminal") {
            return prev;
          }
          autoSwitchedTabsRef.current.add(activeTabId);
          return { ...prev, [activeTabId]: "terminal" };
        });
      }, 300);
    } else {
      cancelPendingAltSwitch(activeTabId);
      if (autoSwitchedTabsRef.current.has(activeTabId)) {
        autoSwitchedTabsRef.current.delete(activeTabId);
        setTabViewModes((prev) => ({ ...prev, [activeTabId]: "chat" }));
      }
    }
  }, [activeAltBuffer, activeProvider, activeTabId, cancelPendingAltSwitch]);

  const handleChangeViewMode = useCallback(
    (nextMode: TabViewMode) => {
      if (!activeTabId) {
        return;
      }
      cancelPendingAltSwitch(activeTabId);
      autoSwitchedTabsRef.current.delete(activeTabId);
      setTabViewModes((prev) => ({ ...prev, [activeTabId]: nextMode }));
    },
    [activeTabId, cancelPendingAltSwitch],
  );

  const handleOpenInTerminal = useCallback(() => {
    handleChangeViewMode("terminal");
  }, [handleChangeViewMode]);

  const clearTabViewState = useCallback(
    (tabId: string) => {
      cancelPendingAltSwitch(tabId);
      autoSwitchedTabsRef.current.delete(tabId);
      setPendingTurnsByTab((prev) => {
        if (!(tabId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[tabId];
        return next;
      });
      setAnchoredTabs((prev) => {
        if (!(tabId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[tabId];
        return next;
      });
    },
    [cancelPendingAltSwitch],
  );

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

  const handleRestartTab = useCallback(
    (tabId: string) => {
      if (session.restartTerminalTab(tabId)) {
        clearTabViewState(tabId);
      }
    },
    [session.restartTerminalTab, clearTabViewState],
  );

  const handleCreateTab = useCallback(() => {
    session.createTerminalTab();
  }, [session.createTerminalTab]);

  function sendToActiveTabFromVoice(text: string): boolean {
    if (activeViewMode === "chat") {
      return submitPromptToActiveTab(text);
    }
    const sent =
      sendTextToActiveTerminal(text) &&
      session.sendTerminalInput("\r", session.activeTabId ?? undefined);
    if (sent) {
      triggerScrollToBottom();
    }
    return sent;
  }

  function cancelActiveTabFromVoice(): boolean {
    return session.sendTerminalInput("\x03", session.activeTabId ?? undefined);
  }

  function openVoiceModal(modal: VoiceModalTarget) {
    if (modal === "files") {
      openModal({ type: "fileTree" });
      return;
    }
    if (modal === "models" && activeProvider !== "shell") {
      openModal({ type: "models" });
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
    activeTabId: session.activeTabId,
    activeProvider,
    activeChatState,
    onSendToActiveTab: sendToActiveTabFromVoice,
    onCancelActiveTab: cancelActiveTabFromVoice,
    onSaveLiveSendMode: (nextMode) => {
      void onSaveSettings({ ...settings, liveSendMode: nextMode }).catch((err) => {
        reportClientError("storage", "saveLiveSendMode", err, "warn");
      });
    },
  });

  useEffect(() => {
    if (voice.liveSessionActive) {
      Keyboard.dismiss();
    }
  }, [voice.liveSessionActive]);

  const showAccountQuota = shouldShowAccountQuota({
    activeProvider,
    tabs: session.terminalTabs,
    usage: session.usage,
  });

  useEffect(() => {
    if (
      session.status === "connected" &&
      activeProvider === "agy" &&
      session.usage === null &&
      !session.usageLoading &&
      !session.usageError
    ) {
      void session.refreshUsage();
    }
  }, [
    session.status,
    activeProvider,
    session.usage,
    session.usageLoading,
    session.usageError,
    session.refreshUsage,
  ]);

  const taskRunning = session.activeTaskId !== null;
  const closeModal = () => setActiveModal({ type: "none" });

  const openModal = useCallback(
    (next: ActiveModal) => {
      if (next.type === "settings" || next.type === "sessions") {
        if (showAccountQuota) {
          void session.refreshUsage();
        }
        void session.refreshMetadata();
        if (next.type === "sessions") {
          onRefreshOnlineProjects?.();
        }
      } else if (next.type === "fileTree") {
        void session.refreshMetadata();
      } else if (next.type === "slash" && activeProvider !== "shell") {
        if (
          !session.commandsByProvider[activeProvider] &&
          !session.commandsLoadingByProvider[activeProvider]
        ) {
          void session.loadCommandsForProvider(
            activeProvider,
            Boolean(session.commandsErrorByProvider[activeProvider]),
          );
        }
      } else if (next.type === "models" && activeProvider !== "shell") {
        if (
          shouldLoadProviderModels({
            connected: session.status === "connected",
            provider: activeProvider,
            cachedModels: session.modelsByProvider[activeProvider],
            loading: Boolean(session.modelsLoadingByProvider[activeProvider]),
            error: session.modelsErrorByProvider[activeProvider] ?? null,
            allowRetryOnError: true,
          })
        ) {
          void session.loadModelsForProvider(
            activeProvider,
            Boolean(session.modelsErrorByProvider[activeProvider]),
          );
        }
      }
      setActiveModal(next);
    },
    [
      session.status,
      activeProvider,
      showAccountQuota,
      onRefreshOnlineProjects,
      session.refreshUsage,
      session.refreshMetadata,
      session.commandsByProvider,
      session.commandsLoadingByProvider,
      session.commandsErrorByProvider,
      session.loadCommandsForProvider,
      session.modelsByProvider,
      session.modelsLoadingByProvider,
      session.modelsErrorByProvider,
      session.loadModelsForProvider,
    ],
  );

  const handleOpenSlashCommandsModal = useCallback(() => {
    openModal({ type: "slash" });
  }, [openModal]);

  const handleOpenFileTreeModal = useCallback(() => {
    openModal({ type: "fileTree" });
  }, [openModal]);

  const handleMergePickedAttachments = useCallback(
    (result: { canceled: boolean; items: Omit<PendingAttachment, "id">[]; error: string | null }) => {
      if (result.canceled) {
        return;
      }
      if (result.error) {
        setAttachmentError(result.error);
        return;
      }
      const merged = validateAndMergeAttachments(pendingAttachments, result.items);
      setPendingAttachments(merged.attachments);
      setAttachmentError(merged.error);
      if (result.items.length > 0 && activeViewMode === "terminal" && activeTabId) {
        handleChangeViewMode("chat");
      }
    },
    [pendingAttachments, activeViewMode, activeTabId, handleChangeViewMode],
  );

  const handlePickImages = useCallback(() => {
    setAttachmentError(null);
    void pickDeviceImages().then(handleMergePickedAttachments);
  }, [handleMergePickedAttachments]);

  const handlePickFiles = useCallback(() => {
    setAttachmentError(null);
    void pickDeviceFiles().then(handleMergePickedAttachments);
  }, [handleMergePickedAttachments]);

  const handleRemoveAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => removePendingAttachment(prev, id));
    setAttachmentError(null);
  }, []);

  const handleReadProjectFile = useCallback(
    (filePath: string, options?: { allowImages?: boolean }) =>
      fetchFileContent(paired.qr, filePath, options),
    [paired.qr],
  );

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

  const activeTerminalError =
    (session.activeTabId ? session.terminalErrorsByTab[session.activeTabId] : null) ??
    session.globalError;

  const activePendingTurn = activeTabId ? (pendingTurnsByTab[activeTabId] ?? null) : null;

  useEffect(() => {
    if (!activeTabId || !activeChatState || activeChatState.turns.length > 0) {
      return;
    }
    setAnchoredTabs((prev) => {
      if (!(activeTabId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[activeTabId];
      return next;
    });
  }, [activeTabId, activeChatState?.turns.length]);

  useEffect(() => {
    if (!activeTabId || !activePendingTurn) {
      return;
    }
    if (
      shouldClearOptimisticTurn(activePendingTurn, activeChatState?.turns ?? [], {
        hasActiveInteraction: Boolean(activeChatState?.active_interaction),
        tabExited: session.activeTab?.status === "exited",
        hasError: Boolean(activeTerminalError),
      })
    ) {
      setPendingTurnsByTab((prev) => {
        if (prev[activeTabId] !== activePendingTurn) {
          return prev;
        }
        const next = { ...prev };
        delete next[activeTabId];
        return next;
      });
    }
  }, [
    activeTabId,
    activePendingTurn,
    activeChatState,
    session.activeTab?.status,
    activeTerminalError,
  ]);

  const displayChatState = useMemo(() => {
    if (activeChatState) {
      const mergedTurns = mergeOptimisticTurn(activeChatState.turns, activePendingTurn);
      return mergedTurns === activeChatState.turns
        ? activeChatState
        : { ...activeChatState, turns: mergedTurns as ChatTurnEntry[] };
    }
    if (activeTabId && activePendingTurn) {
      return {
        tab_id: activeTabId,
        meta: { provider: activeProvider, is_alternate_buffer: false },
        leading_block: null,
        turns: [activePendingTurn.turn],
        active_interaction: null,
      };
    }
    return null;
  }, [activeTabId, activeProvider, activeChatState, activePendingTurn]);

  const banner = resolveComposerBanner({
    validationError: attachmentError,
    terminalError: activeTerminalError,
    voiceError: voice.recorderError,
    modelLoadError: voice.modelLoadError,
    offlinePackMissing: voice.offlinePackMissing,
    offlinePackReason: voice.offlinePackReason,
    offlinePackStatus: voice.offlinePackStatus,
    voiceNotice: voice.voiceNotice,
    flowState: voice.voiceFlow.flowState,
  });

  function handleBannerAction(kind: ComposerBannerActionKind) {
    if (kind === "dismiss_terminal_error") {
      session.clearTerminalError(session.activeTabId ?? undefined);
    } else if (kind === "install_offline_pack") {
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
          ? {
              backgroundColor: palette.dangerMuted,
              borderTopColor: palette.dangerBorder,
            }
          : banner.tone === "warning"
            ? {
                backgroundColor: palette.warningMuted,
                borderTopColor: palette.warning,
              }
            : {
                backgroundColor: palette.well,
                borderTopColor: palette.borderSubtle,
              },
      ]}
    >
      <Text
        style={[
          styles.bannerText,
          { color: banner.tone === "error" ? palette.dangerText : palette.textSecondary },
        ]}
      >
        {banner.message}
      </Text>
      {banner.actionLabel && banner.actionKind ? (
        <Pressable
          onPress={() => handleBannerAction(banner.actionKind!)}
          accessibilityRole="button"
          accessibilityLabel={banner.actionLabel}
          style={[
            styles.bannerActionBtn,
            {
              backgroundColor: palette.elevated,
              borderColor: palette.borderDefault,
            },
          ]}
        >
          <Text style={[styles.bannerActionText, { color: palette.textPrimary }]}>
            {banner.actionLabel.toUpperCase()}
          </Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const micSlot = (
    <Pressable
      style={({ pressed }) => [
        styles.micBtn,
        {
          borderColor: pressed && !micView.disabled ? palette.borderStrong : palette.borderDefault,
          backgroundColor: pressed && !micView.disabled ? palette.card : "transparent",
        },
        micView.disabled ? styles.micBtnDisabled : undefined,
      ]}
      accessibilityRole="button"
      accessibilityLabel={micView.accessibilityLabel}
      disabled={micView.disabled}
      onPress={() => {
        if (voice.liveSessionActive) {
          voice.endLiveSession();
        } else if (voice.voiceFlow.flowState === "normal") {
          Keyboard.dismiss();
          voice.startLiveSession();
        } else {
          voice.handleToggleMic();
        }
      }}
    >
      <Ionicons
        name={micView.iconName}
        size={COMPOSER_MIC_CONTROL.iconSize}
        color={palette.textPrimary}
      />
    </Pressable>
  );

  const livePreview = voice.liveSessionActive
    ? buildLiveDraftPreview(draft, voice.interimTranscript, session.contextFiles)
    : null;
  const holdChars = livePreview?.full.length ?? 0;
  const liveIsProcessing =
    voice.isRestructuring || voice.recorderStatus === "transcribing";
  const liveStatusLabel = voice.speaking
    ? "Speaking reply…"
    : voice.isHoldRecording
      ? voice.liveSendMode === "safe"
        ? `Recording… release to polish (${holdChars} chars)`
        : `Recording… release to polish & send (${holdChars} chars)`
      : liveIsProcessing
        ? voice.liveSendMode === "safe"
          ? "Polishing draft…"
          : "Polishing & sending…"
        : voice.isPaused
          ? "Paused — tap orb to resume or hold to talk"
          : voice.liveSendMode === "safe"
            ? Boolean(livePreview?.full)
              ? "Safe mode · Edit or tap Send"
              : "Safe mode · Speak or type your prompt"
            : Boolean(livePreview?.committed) &&
                !voice.isSpeechActive &&
                !livePreview?.interim
              ? "Sending after pause…"
              : "Listening… pause 1.2s to send";

  const liveDockSlot = voice.liveSessionActive ? (
    <LiveVoiceDock
      uiTheme={settings.uiTheme}
      statusLabel={liveStatusLabel}
      committedDraft={livePreview?.committed ?? ""}
      liveInterim={livePreview?.interim ?? ""}
      isListening={voice.isListening}
      isSpeechActive={voice.isSpeechActive}
      isProcessing={liveIsProcessing}
      isPolishing={voice.isPolishing}
      streamingPolishText={voice.streamingPolishDraft}
      isSpeaking={voice.speaking}
      isPaused={voice.isPaused}
      isHoldRecording={voice.isHoldRecording}
      holdProgress={computeHoldTextProgress(livePreview?.full ?? "")}
      bottomInset={bottomInset}
      sendMode={voice.liveSendMode}
      onToggleSendMode={voice.handleToggleLiveSendMode}
      draftValue={draft}
      onChangeDraft={voice.handleEditLiveDraft}
      onClearDraft={() => voice.handleEditLiveDraft("")}
      rightButtonMode={voice.liveRightButtonMode}
      onPressSend={() => {
        Keyboard.dismiss();
        voice.handleSendLiveDraft();
      }}
      onPressOrb={() => {
        if (voice.speaking) {
          voice.handleInterruptTalkback();
        } else {
          voice.handleToggleLivePause();
        }
      }}
      onLongPressOrb={voice.handleStartHoldRecording}
      onReleaseOrb={voice.handleReleaseHoldRecording}
      onPressCancel={voice.handleCancelLiveCommand}
      cancelAccessibilityLabel={getLiveCancelAccessibilityLabel(voice.liveCancelAction)}
    />
  ) : null;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: palette.canvas }]}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <SessionHeader
        uiTheme={settings.uiTheme}
        topInset={safeArea.paddingTop}
        projectName={paired.host.project_name}
        activeProvider={activeProvider}
        activeModelLabel={activeHeaderModelLabel}
        connectionStatus={session.status}
        viewMode={session.activeTab ? activeViewMode : undefined}
        onChangeViewMode={session.activeTab ? handleChangeViewMode : undefined}
        speakerMuted={voice.speakerMuted}
        onToggleMute={voice.handleToggleMute}
        onOpenMenu={() => openModal({ type: "sessions" })}
        onOpenFileTree={() => openModal({ type: "fileTree" })}
        onPickImages={handlePickImages}
        onPickFiles={handlePickFiles}
        onOpenSlashCommands={isAiCliTab ? handleOpenSlashCommandsModal : undefined}
        onOpenPlans={() => openModal({ type: "plans" })}
        planCount={session.activePlans.length}
        onOpenCliModelPicker={handleOpenCliModelPicker}
        onDisconnectLocally={() => leaveSession(false)}
      />

      <TerminalTabBar
        uiTheme={settings.uiTheme}
        tabs={session.terminalTabs}
        activeTabId={session.activeTabId}
        onSelectTab={session.selectTerminalTab}
        onCloseTab={handleCloseTab}
        onCreateTab={handleCreateTab}
      />

      <View style={[styles.workspaceArea, { backgroundColor: surfaceBg }]}>
        <XtermView
          uiTheme={settings.uiTheme}
          activeTab={session.activeTab}
          getBufferSnapshot={session.getTerminalBufferSnapshot}
          subscribeBuffer={session.subscribeTerminalBuffer}
          hostIp={paired.qr.ip}
          hidden={showChatOverlay}
          backgroundColor={surfaceBg}
          onSendInput={handleTerminalInput}
          onResize={handleTerminalResize}
          onRestartTab={handleRestartTab}
          onCreateTab={handleCreateTab}
          bottomInset={bottomInset}
          micSlot={showChatOverlay ? undefined : micSlot}
          noticeSlot={showChatOverlay ? undefined : noticeSlot}
          liveDockSlot={showChatOverlay ? undefined : liveDockSlot}
          liveVoiceActive={voice.liveSessionActive}
          focusSignal={focusSignal}
          scrollToBottomSignal={scrollToBottomSignal}
          commandsByProvider={session.commandsByProvider}
          commandsError={
            isAiCliTab ? (session.commandsErrorByProvider[activeProvider] ?? null) : null
          }
          contextFiles={session.contextFiles}
          recentBangCommands={recentBangCommands}
          onOpenSlashCommandsModal={handleOpenSlashCommandsModal}
          onOpenFileTreeModal={handleOpenFileTreeModal}
        />

        {showChatOverlay && session.activeTab ? (
          <TerminalChatOverlay
            uiTheme={settings.uiTheme}
            activeTab={session.activeTab}
            projectName={paired.host.project_name}
            chatState={displayChatState}
            backgroundColor={surfaceBg}
            hostIp={paired.qr.ip}
            draft={draft}
            onChangeDraft={setDraft}
            onSubmitPrompt={handleSubmitPrompt}
            onSubmitWriteIn={handleSubmitWriteIn}
            onSendRawInput={handleTerminalInput}
            onSendMenuSequences={sendMenuSequences}
            onOpenInTerminal={handleOpenInTerminal}
            onRestartTab={handleRestartTab}
            micSlot={micSlot}
            noticeSlot={noticeSlot}
            liveDockSlot={liveDockSlot}
            bottomInset={bottomInset}
            commandsByProvider={session.commandsByProvider}
            commandsError={
              isAiCliTab ? (session.commandsErrorByProvider[activeProvider] ?? null) : null
            }
            contextFiles={session.contextFiles}
            recentBangCommands={recentBangCommands}
            onOpenSlashCommandsModal={handleOpenSlashCommandsModal}
            onOpenFileTreeModal={handleOpenFileTreeModal}
            attachments={pendingAttachments}
            uploadingAttachments={uploadingAttachments}
            onRemoveAttachment={handleRemoveAttachment}
            editSummariesByTurnId={session.terminalEditSummaries}
            revertResultsByTurnId={session.terminalRevertResults}
            revertingTaskIds={session.revertingTaskIds}
            onRevertTurn={session.revertTask}
            scrollToBottomSignal={scrollToBottomSignal}
            anchorLastTurn={Boolean(activeTabId && anchoredTabs[activeTabId])}
          />
        ) : null}
      </View>

      <SideNavDrawer
        visible={activeModal.type === "sessions"}
        uiTheme={settings.uiTheme}
        projects={savedProjects}
        activeProjectId={activeProjectId}
        activeProjectName={paired.host.project_name}
        onlineProjectIds={onlineProjectIds}
        connectingProjectId={connectingProjectId}
        activeTabs={session.terminalTabs}
        activeTabId={session.activeTabId}
        displayName={settings.displayName}
        usage={showAccountQuota ? session.usage : undefined}
        usageLoading={showAccountQuota ? session.usageLoading : false}
        usageError={showAccountQuota ? session.usageError : null}
        onRefreshUsage={showAccountQuota ? () => void session.refreshUsage() : undefined}
        onRequestEndSession={() => openModal({ type: "endSession" })}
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
          taskRunning,
        }}
        onSave={onSaveSettings}
        onClose={closeModal}
      />

      <FailureModal
        uiTheme={settings.uiTheme}
        message={drawerAlertError}
        onClose={() => setDrawerAlertError(null)}
      />

      <ConfirmActionModal
        uiTheme={settings.uiTheme}
        request={session.pendingConfirm}
        onRespond={session.respondConfirm}
      />

      <FileTreeModal
        visible={activeModal.type === "fileTree"}
        uiTheme={settings.uiTheme}
        projectName={paired.host.project_name}
        files={session.contextFiles}
        lastProjectFilesUpdate={session.lastProjectFilesUpdate}
        mode={isAiCliTab ? "agent" : "shell"}
        onRefresh={() => void session.refreshMetadata()}
        onApplyMentions={handleApplyFileMentions}
        onReadFile={handleReadProjectFile}
        onClose={closeModal}
      />

      <SlashCommandsModal
        visible={activeModal.type === "slash"}
        uiTheme={settings.uiTheme}
        provider={activeSlashProvider}
        commands={activeSlashCommands}
        loading={Boolean(session.commandsLoadingByProvider[activeSlashProvider])}
        loadError={session.commandsErrorByProvider[activeSlashProvider] ?? null}
        onRefresh={() => void session.loadCommandsForProvider(activeSlashProvider, true)}
        onSelectCommand={(trigger) => {
          closeModal();
          if (activeViewMode === "chat") {
            setDraft((prev) => applySlashCommandToDraft(prev, trigger));
            return;
          }
          sendTextToActiveTerminal(`${trigger} `);
          setFocusSignal((prev) => prev + 1);
        }}
        onCreateSkill={session.createSkill}
        onClose={closeModal}
      />

      <PlanDrawerModal
        visible={activeModal.type === "plans"}
        uiTheme={settings.uiTheme}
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
            if (activeViewMode !== "chat") {
              triggerScrollToBottom();
            }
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
            if (activeViewMode !== "chat") {
              triggerScrollToBottom();
            }
            session.setPlanStatus(plan.id, "changes_requested");
          }
          return sent;
        }}
        onDisregardPlan={(plan) => {
          session.setPlanStatus(plan.id, "disregarded");
        }}
        onClose={closeModal}
      />

      <ModelPickerModal
        visible={activeModal.type === "models"}
        uiTheme={settings.uiTheme}
        families={activeModelFamilies}
        selection={activeTabModelSelection}
        loading={
          activeProvider === "shell"
            ? false
            : Boolean(session.modelsLoadingByProvider[activeProvider])
        }
        error={
          activeProvider === "shell"
            ? null
            : (session.modelsErrorByProvider[activeProvider] ?? null)
        }
        onSelect={(next) => {
          if (activeTabId) {
            session.applyTabModelSelection(activeTabId, next);
          }
        }}
        onRefresh={() => {
          if (activeProvider !== "shell") {
            void session.loadModelsForProvider(activeProvider, true);
          }
        }}
        onClose={closeModal}
      />

      <EndSessionModal
        visible={activeModal.type === "endSession"}
        uiTheme={settings.uiTheme}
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
  root: {
    flex: 1,
  },
  workspaceArea: {
    flex: 1,
    position: "relative",
  },
  micBtn: {
    width: 44,
    height: 44,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  micBtnDisabled: {
    opacity: 0.42,
  },
  bannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  bannerText: {
    flex: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  bannerActionBtn: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  bannerActionText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
});
