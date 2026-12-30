import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  createSkill as apiCreateSkill,
  fetchCommands,
  fetchContextMap,
  fetchModels,
  fetchSessions,
  fetchUsage,
} from "../services/network/api";
import { useAsyncResource } from "./useAsyncResource";
import {
  DEFAULT_MODEL_SELECTION,
  mergeCachedModelMeta,
  toCommandModelFields,
  type CachedModelMeta,
  type ModelSelection,
} from "../services/session/models";
import { applyDoneToFeedEntries } from "../services/session/planMarkdown";
import {
  DEFAULT_CONVERSATION_RETENTION_HOURS,
  filterActiveSessions,
} from "../services/session/sessions";
import {
  loadConversationEntries,
  saveConversationEntries,
} from "../services/session/chatCache";
import {
  appendOutputChunkToEntries,
  clearPlansForConversation,
  getPlansForConversation,
  planStorageKey,
  rebuildPlansFromEntries,
  recordPlanFromDone,
  recordPlanFromTerminal,
  rekeyDraftPlans,
  updatePlanStatus,
  type ConversationPlanRecord,
  type FeedEntry,
  type OutputSegment,
  type PlanStatus,
  type PlansByConversation,
} from "../services/session/sessionState";
import { saveActiveConversationId, savePairing } from "../services/core/storage";
export type { FeedEntry, OutputSegment };
import {
  attachClientLogSender,
  detachClientLogSender,
  reportClientError,
  reportClientLog,
} from "../services/core/clientLogger";
import { BrogrammerWsClient, type WsConnectionStatus } from "../services/network/wsClient";
export type { WsConnectionStatus };
import {
  applyTerminalClosed,
  applyTerminalExited,
  applyTerminalList,
  applyTerminalProviderChanged,
  applyTerminalResize,
  createInitialTerminalTabsState,
  createTerminalBufferStore,
  type TerminalBufferListener,
  type TerminalBufferSnapshot,
  type TerminalBufferStore,
  type TerminalTabsState,
} from "../services/session/terminalTabs";
import {
  applyTerminalChatPatch,
  reconcileTerminalChatState,
} from "../services/session/terminalChatView";
import type { AiCliProvider } from "../services/session/chatSuggestions";
import type {
  AgentMode,
  CommandMode,
  ConfirmRequestMessage,
  CreateSkillRequest,
  CreateSkillResponse,
  EditSummaryMessage,
  ModelOption,
  PairVerifyResponse,
  PairingQR,
  ProjectFilesUpdatedMessage,
  RevertResultMessage,
  SessionRecord,
  SlashCommandItem,
  TerminalChatState,
  TerminalProvider,
  TerminalTabInfo,
  UsageResponse,
  WsServerMessage,
} from "../types/protocol";

const EMPTY_MODELS: ModelOption[] = [];
const EMPTY_COMMANDS: SlashCommandItem[] = [];

export interface UseBrogrammerSessionResult {
  status: WsConnectionStatus;
  entries: FeedEntry[];
  activeTaskId: string | null;
  revertingTaskIds: ReadonlySet<string>;
  pendingConfirm: ConfirmRequestMessage | null;
  sessions: SessionRecord[];
  contextFiles: string[];
  lastProjectFilesUpdate: ProjectFilesUpdatedMessage | null;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  startNewChat: () => void;
  activePlans: ConversationPlanRecord[];
  setPlanStatus: (planId: string, status: PlanStatus) => void;
  models: ModelOption[];
  modelsLoading: boolean;
  modelsError: string | null;
  modelsByProvider: Partial<Record<AiCliProvider, ModelOption[]>>;
  modelsLoadingByProvider: Partial<Record<AiCliProvider, boolean>>;
  modelsErrorByProvider: Partial<Record<AiCliProvider, string | null>>;
  modelSelectionByTab: Record<string, ModelSelection>;
  lastKnownModelMetaByTab: Record<string, CachedModelMeta>;
  lastKnownModelMetaByProvider: Partial<Record<AiCliProvider, CachedModelMeta>>;
  commands: SlashCommandItem[];
  commandsByProvider: Partial<Record<AiCliProvider, SlashCommandItem[]>>;
  commandsLoadingByProvider: Partial<Record<AiCliProvider, boolean>>;
  commandsErrorByProvider: Partial<Record<AiCliProvider, string | null>>;
  commandsLoading: boolean;
  commandsError: string | null;
  usage: UsageResponse | null;
  usageLoading: boolean;
  usageError: string | null;
  modelSelection: ModelSelection;
  setModelSelection: (next: ModelSelection) => void;
  sendCommand: (text: string, mode: CommandMode, agentMode: AgentMode) => boolean;
  appendLocalInfo: (title: string, body: string) => void;
  cancelActiveTask: () => void;
  respondConfirm: (actionId: string, approved: boolean) => void;
  revertTask: (taskId: string) => void;
  endSession: () => void;
  disconnectLocally: () => void;
  refreshMetadata: () => Promise<void>;
  refreshCommands: () => Promise<SlashCommandItem[]>;
  loadCommandsForProvider: (
    provider: AiCliProvider,
    refresh?: boolean,
  ) => Promise<SlashCommandItem[]>;
  createSkill: (payload: CreateSkillRequest) => Promise<CreateSkillResponse>;
  refreshModels: (refresh?: boolean) => Promise<ModelOption[]>;
  loadModelsForProvider: (provider: AiCliProvider, refresh?: boolean) => Promise<ModelOption[]>;
  applyTabModelSelection: (tabId: string, next: ModelSelection) => boolean;
  refreshUsage: () => Promise<UsageResponse | null>;
  terminalTabs: TerminalTabInfo[];
  activeTabId: string | null;
  activeTab: TerminalTabInfo | null;
  getTerminalBufferSnapshot: (tabId: string) => TerminalBufferSnapshot;
  subscribeTerminalBuffer: (tabId: string, listener: TerminalBufferListener) => () => void;
  terminalChatStates: Record<string, TerminalChatState>;
  terminalEditSummaries: Record<string, EditSummaryMessage>;
  terminalRevertResults: Record<string, RevertResultMessage>;
  terminalErrorsByTab: Record<string, string>;
  globalError: string | null;
  clearTerminalError: (tabId?: string) => void;
  selectTerminalTab: (tabId: string) => void;
  createTerminalTab: (cols?: number, rows?: number) => boolean;
  restartTerminalTab: (tabId: string, cols?: number, rows?: number) => boolean;
  closeTerminalTab: (tabId: string) => boolean;
  sendTerminalInput: (data: string, tabId?: string) => boolean;
  sendTerminalLine: (text: string, tabId?: string) => boolean;
  submitTerminalChatPrompt: (
    text: string,
    tabId?: string,
    sensitive?: boolean,
    attachmentIds?: string[],
  ) => boolean;
  resizeTerminal: (tabId: string, cols: number, rows: number) => boolean;
  openActiveTabModelPicker: () => boolean;
}

export function useBrogrammerSession(
  qr: PairingQR,
  initialHost: PairVerifyResponse,
  onSessionEnded?: () => void,
  retentionHours: number = DEFAULT_CONVERSATION_RETENTION_HOURS,
  initialConversationId: string | null = null,
  initialEntries: readonly FeedEntry[] = [],
  onSessionsSynced?: (projectName: string, sessions: readonly SessionRecord[]) => void,
): UseBrogrammerSessionResult {
  const clientRef = useRef<BrogrammerWsClient | null>(null);
  const taskCounterRef = useRef(0);
  const onEndedRef = useRef(onSessionEnded);
  onEndedRef.current = onSessionEnded;
  const retentionHoursRef = useRef(retentionHours);
  retentionHoursRef.current = retentionHours;
  const onSessionsSyncedRef = useRef(onSessionsSynced);
  onSessionsSyncedRef.current = onSessionsSynced;

  const [status, setStatus] = useState<WsConnectionStatus>("connecting");
  const [terminalState, setTerminalState] = useState<TerminalTabsState>(() =>
    createInitialTerminalTabsState(),
  );
  const terminalBufferStoreRef = useRef<TerminalBufferStore | null>(null);
  if (!terminalBufferStoreRef.current) {
    terminalBufferStoreRef.current = createTerminalBufferStore();
  }
  const getTerminalBufferSnapshot = useCallback(
    (tabId: string) => terminalBufferStoreRef.current!.getSnapshot(tabId),
    [],
  );
  const subscribeTerminalBuffer = useCallback(
    (tabId: string, listener: TerminalBufferListener) =>
      terminalBufferStoreRef.current!.subscribe(tabId, listener),
    [],
  );
  const [terminalChatStates, setTerminalChatStates] = useState<Record<string, TerminalChatState>>({});
  const terminalChatStatesRef = useRef<Record<string, TerminalChatState>>(terminalChatStates);
  terminalChatStatesRef.current = terminalChatStates;
  const [terminalEditSummaries, setTerminalEditSummaries] = useState<
    Record<string, EditSummaryMessage>
  >({});
  const [terminalRevertResults, setTerminalRevertResults] = useState<
    Record<string, RevertResultMessage>
  >({});
  const [terminalErrorsByTab, setTerminalErrorsByTab] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);
  const terminalStateRef = useRef<TerminalTabsState>(terminalState);
  terminalStateRef.current = terminalState;
  const autoCreatedTerminalRef = useRef(false);
  const pendingSelectNewTabRef = useRef(false);
  const lastTerminalSizeRef = useRef<{ cols: number; rows: number } | null>(null);
  const [entries, setEntries] = useState<FeedEntry[]>(() => [...initialEntries]);
  const entriesRef = useRef<FeedEntry[]>(entries);
  entriesRef.current = entries;
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [revertingTaskIds, setRevertingTaskIds] = useState<Set<string>>(() => new Set());
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmRequestMessage | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>(() =>
    filterActiveSessions(initialHost.sessions, retentionHours),
  );
  const [contextFiles, setContextFiles] = useState<string[]>([]);
  const [lastProjectFilesUpdate, setLastProjectFilesUpdate] =
    useState<ProjectFilesUpdatedMessage | null>(null);
  const contextMapReqSeqRef = useRef(0);
  const prevStatusRef = useRef<WsConnectionStatus>("connecting");
  const [activeConversationId, setActiveConversationIdState] = useState<string | null>(
    initialConversationId,
  );
  const activeConversationIdRef = useRef<string | null>(initialConversationId);
  const [plansByConversation, setPlansByConversation] = useState<PlansByConversation>(() =>
    rebuildPlansFromEntries(initialEntries, initialConversationId),
  );
  const activePlanScopeRef = useRef<string | null>(initialConversationId);
  activePlanScopeRef.current = terminalState.activeTabId ?? activeConversationId;

  const persistEntriesFor = useCallback(
    (conversationId: string | null, nextEntries: readonly FeedEntry[]) => {
      if (!conversationId) {
        return;
      }
      try {
        saveConversationEntries(conversationId, nextEntries);
      } catch (err) {
        reportClientError("storage", "saveConversationEntries", err, "warn");
      }
    },
    [],
  );

  const persistActiveConversation = useCallback((nextId: string | null) => {
    void saveActiveConversationId(nextId).catch((err) =>
      reportClientError("storage", "saveActiveConversationId", err, "warn"),
    );
  }, []);
  const modelsResource = useAsyncResource<ModelOption[], [refresh?: boolean]>({
    initialValue: EMPTY_MODELS,
    fetcher: async (refresh = false) => {
      const res = await fetchModels(qr, { refresh });
      return res.models;
    },
    fallbackError: "Could not load models.",
  });
  const commandsResource = useAsyncResource<SlashCommandItem[]>({
    initialValue: EMPTY_COMMANDS,
    fetcher: async () => {
      const res = await fetchCommands(qr);
      return res.commands;
    },
    fallbackError: "Could not load slash commands.",
  });
  const [commandsByProvider, setCommandsByProvider] = useState<
    Partial<Record<AiCliProvider, SlashCommandItem[]>>
  >({});
  const [commandsLoadingByProvider, setCommandsLoadingByProvider] = useState<
    Partial<Record<AiCliProvider, boolean>>
  >({});
  const [commandsErrorByProvider, setCommandsErrorByProvider] = useState<
    Partial<Record<AiCliProvider, string | null>>
  >({});
  const fetchedProvidersRef = useRef<Set<AiCliProvider>>(new Set());
  const [modelsByProvider, setModelsByProvider] = useState<
    Partial<Record<AiCliProvider, ModelOption[]>>
  >({});
  const [modelsLoadingByProvider, setModelsLoadingByProvider] = useState<
    Partial<Record<AiCliProvider, boolean>>
  >({});
  const [modelsErrorByProvider, setModelsErrorByProvider] = useState<
    Partial<Record<AiCliProvider, string | null>>
  >({});
  const [modelSelectionByTab, setModelSelectionByTab] = useState<
    Record<string, ModelSelection>
  >({});
  const modelSelectionByTabRef = useRef<Record<string, ModelSelection>>(modelSelectionByTab);
  modelSelectionByTabRef.current = modelSelectionByTab;
  const [lastKnownModelMetaByTab, setLastKnownModelMetaByTab] = useState<
    Record<string, CachedModelMeta>
  >({});
  const lastKnownModelMetaByTabRef = useRef<Record<string, CachedModelMeta>>(
    lastKnownModelMetaByTab,
  );
  lastKnownModelMetaByTabRef.current = lastKnownModelMetaByTab;
  const [lastKnownModelMetaByProvider, setLastKnownModelMetaByProvider] = useState<
    Partial<Record<AiCliProvider, CachedModelMeta>>
  >({});
  const pendingModelRollbackRef = useRef<
    Record<
      string,
      {
        prev: ModelSelection | undefined;
        hadPrev: boolean;
        prevCachedMeta: CachedModelMeta | undefined;
        targetHint: string | null;
      }
    >
  >({});
  const fetchedModelProvidersRef = useRef<Set<AiCliProvider>>(new Set());
  const usageResource = useAsyncResource<UsageResponse | null>({
    initialValue: null,
    fetcher: () => fetchUsage(qr),
    fallbackError: "Could not load quota usage.",
    returnOnError: "initial",
  });
  // Session-scoped model selection: intentionally resets to Host Default on every new session.
  const [modelSelection, setModelSelection] = useState<ModelSelection>(DEFAULT_MODEL_SELECTION);

  const modelSelectionRef = useRef<ModelSelection>(modelSelection);
  modelSelectionRef.current = modelSelection;

  const refreshCommands = commandsResource.refresh;
  const refreshModels = modelsResource.refresh;
  const refreshUsage = usageResource.refresh;

  useEffect(() => {
    setCommandsByProvider((prev) => {
      if (prev.agy === commandsResource.data) {
        return prev;
      }
      return { ...prev, agy: commandsResource.data };
    });
  }, [commandsResource.data]);

  useEffect(() => {
    setCommandsLoadingByProvider((prev) => {
      if (prev.agy === commandsResource.loading) {
        return prev;
      }
      return { ...prev, agy: commandsResource.loading };
    });
  }, [commandsResource.loading]);

  useEffect(() => {
    setCommandsErrorByProvider((prev) => {
      if (prev.agy === commandsResource.error) {
        return prev;
      }
      return { ...prev, agy: commandsResource.error };
    });
  }, [commandsResource.error]);

  useEffect(() => {
    if (modelsResource.data.length === 0) {
      return;
    }
    setModelsByProvider((prev) => {
      if (prev.agy === modelsResource.data) {
        return prev;
      }
      return { ...prev, agy: modelsResource.data };
    });
  }, [modelsResource.data]);

  useEffect(() => {
    setModelsLoadingByProvider((prev) => {
      if (prev.agy === modelsResource.loading) {
        return prev;
      }
      return { ...prev, agy: modelsResource.loading };
    });
  }, [modelsResource.loading]);

  useEffect(() => {
    setModelsErrorByProvider((prev) => {
      if (prev.agy === modelsResource.error) {
        return prev;
      }
      return { ...prev, agy: modelsResource.error };
    });
  }, [modelsResource.error]);

  const loadModelsForProvider = useCallback(
    async (provider: AiCliProvider, refresh = false): Promise<ModelOption[]> => {
      if (provider === "agy") {
        const loaded = await refreshModels(refresh);
        if (loaded.length > 0) {
          setModelsByProvider((prev) => ({ ...prev, agy: loaded }));
        }
        return loaded;
      }
      if (!refresh && fetchedModelProvidersRef.current.has(provider)) {
        return modelsByProvider[provider] ?? EMPTY_MODELS;
      }
      fetchedModelProvidersRef.current.add(provider);
      setModelsLoadingByProvider((prev) => ({ ...prev, [provider]: true }));
      setModelsErrorByProvider((prev) => ({ ...prev, [provider]: null }));
      try {
        const res = await fetchModels(qr, { provider, refresh });
        setModelsByProvider((prev) => ({ ...prev, [provider]: res.models }));
        return res.models;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Could not load models.";
        fetchedModelProvidersRef.current.delete(provider);
        setModelsErrorByProvider((prev) => ({ ...prev, [provider]: message }));
        reportClientError("network", `fetchModels:${provider}`, err, "warn");
        return modelsByProvider[provider] ?? EMPTY_MODELS;
      } finally {
        setModelsLoadingByProvider((prev) => ({ ...prev, [provider]: false }));
      }
    },
    [qr, refreshModels, modelsByProvider],
  );

  const loadCommandsForProvider = useCallback(
    async (provider: AiCliProvider, refresh = false): Promise<SlashCommandItem[]> => {
      if (provider === "agy") {
        const loaded = await refreshCommands();
        setCommandsByProvider((prev) => ({ ...prev, agy: loaded }));
        return loaded;
      }
      if (!refresh && fetchedProvidersRef.current.has(provider)) {
        return commandsByProvider[provider] ?? EMPTY_COMMANDS;
      }
      fetchedProvidersRef.current.add(provider);
      setCommandsLoadingByProvider((prev) => ({ ...prev, [provider]: true }));
      setCommandsErrorByProvider((prev) => ({ ...prev, [provider]: null }));
      try {
        const res = await fetchCommands(qr, 4000, fetch, provider);
        setCommandsByProvider((prev) => ({ ...prev, [provider]: res.commands }));
        return res.commands;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Could not load slash commands.";
        fetchedProvidersRef.current.delete(provider);
        setCommandsErrorByProvider((prev) => ({ ...prev, [provider]: message }));
        reportClientError("network", `fetchCommands:${provider}`, err, "warn");
        return commandsByProvider[provider] ?? EMPTY_COMMANDS;
      } finally {
        setCommandsLoadingByProvider((prev) => ({ ...prev, [provider]: false }));
      }
    },
    [qr, refreshCommands, commandsByProvider],
  );

  const createSkill = useCallback(
    async (payload: CreateSkillRequest): Promise<CreateSkillResponse> => {
      try {
        const created = await apiCreateSkill(qr, payload);
        await refreshCommands();
        return created;
      } catch (err) {
        reportClientError("network", "createSkill", err);
        throw err;
      }
    },
    [qr, refreshCommands],
  );

  const refreshContextMap = useCallback(
    async (refresh = false): Promise<void> => {
      const reqSeq = contextMapReqSeqRef.current + 1;
      contextMapReqSeqRef.current = reqSeq;
      try {
        const res = await fetchContextMap(qr, 3000, fetch, refresh);
        if (contextMapReqSeqRef.current === reqSeq) {
          setContextFiles(res.files);
        }
      } catch (err) {
        reportClientError("network", "fetchContextMap", err, "warn");
      }
    },
    [qr],
  );

  const refreshMetadata = useCallback(async () => {
    const activeRetention = retentionHoursRef.current;
    const mapReqSeq = contextMapReqSeqRef.current + 1;
    contextMapReqSeqRef.current = mapReqSeq;
    const [sessResult, mapResult, cmdResult] = await Promise.allSettled([
      fetchSessions(qr, 3000, fetch, activeRetention),
      fetchContextMap(qr, 3000, fetch, true),
      fetchCommands(qr),
    ]);
    if (sessResult.status === "fulfilled") {
      const filtered = filterActiveSessions(sessResult.value.sessions, retentionHoursRef.current);
      setSessions(filtered);
      onSessionsSyncedRef.current?.(initialHost.project_name, filtered);
    } else {
      reportClientError("network", "fetchSessions", sessResult.reason, "warn");
    }
    if (mapResult.status === "fulfilled") {
      if (contextMapReqSeqRef.current === mapReqSeq) {
        setContextFiles(mapResult.value.files);
      }
    } else {
      reportClientError("network", "fetchContextMap", mapResult.reason, "warn");
    }
    if (cmdResult.status === "fulfilled") {
      commandsResource.setData(cmdResult.value.commands);
      commandsResource.setError(null);
    } else {
      reportClientError("network", "fetchCommands", cmdResult.reason, "warn");
      commandsResource.setError(
        cmdResult.reason instanceof Error
          ? cmdResult.reason.message
          : "Could not load slash commands.",
      );
    }
  }, [qr, commandsResource.setData, commandsResource.setError]);

  useEffect(() => {
    setSessions((prev) => filterActiveSessions(prev, retentionHours));
  }, [retentionHours]);

  useEffect(() => {
    if (status === "connected" && commandsResource.dataRef.current.length === 0) {
      void refreshCommands();
    }
  }, [status, refreshCommands, commandsResource.dataRef]);

  const recordLiveModelMeta = useCallback(
    (tabId: string, meta: { provider: TerminalProvider; model?: string | null; effort?: string | null } | undefined) => {
      if (!meta || meta.provider === "shell" || !meta.model?.trim()) {
        return;
      }
      const provider: AiCliProvider = meta.provider;
      setLastKnownModelMetaByTab((prev) => {
        const current = prev[tabId];
        const merged = mergeCachedModelMeta(current, meta);
        if (
          !merged ||
          (current && current.model === merged.model && current.effort === merged.effort)
        ) {
          return prev;
        }
        return { ...prev, [tabId]: merged };
      });
      setLastKnownModelMetaByProvider((prev) => {
        const current = prev[provider];
        const merged = mergeCachedModelMeta(current, meta);
        if (
          !merged ||
          (current && current.model === merged.model && current.effort === merged.effort)
        ) {
          return prev;
        }
        return { ...prev, [provider]: merged };
      });
    },
    [],
  );

  const handleServerMessage = useCallback(
    (msg: WsServerMessage) => {
      if (msg.type === "terminal_list") {
        const selectNewest = pendingSelectNewTabRef.current;
        pendingSelectNewTabRef.current = false;
        const validIds = new Set(msg.terminals.map((t) => t.tab_id));
        terminalBufferStoreRef.current?.prune(validIds);
        setTerminalState((prev) => {
          const next = applyTerminalList(prev, msg.terminals, { selectNewest });
          terminalStateRef.current = next;
          return next;
        });
        if (msg.terminals.length > 0) {
          autoCreatedTerminalRef.current = true;
        } else if (!autoCreatedTerminalRef.current) {
          const size = lastTerminalSizeRef.current;
          if (clientRef.current?.sendCreateTerminal(size ?? undefined)) {
            autoCreatedTerminalRef.current = true;
          }
        }
        return;
      }
      if (msg.type === "terminal_output") {
        const store = terminalBufferStoreRef.current;
        if (store) {
          if (msg.replace) {
            store.replace(msg.tab_id, msg.data);
          } else {
            store.append(msg.tab_id, msg.data);
          }
        }
        return;
      }
      if (msg.type === "terminal_provider_changed") {
        setTerminalState((prev) => {
          const next = {
            ...prev,
            tabs: applyTerminalProviderChanged(prev.tabs, msg.tab_id, msg.provider),
          };
          terminalStateRef.current = next;
          return next;
        });
        setModelSelectionByTab((prev) => {
          if (!(msg.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[msg.tab_id];
          return next;
        });
        setLastKnownModelMetaByTab((prev) => {
          if (!(msg.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[msg.tab_id];
          return next;
        });
        return;
      }
      if (msg.type === "terminal_exited") {
        setTerminalState((prev) => {
          const next = {
            ...prev,
            tabs: applyTerminalExited(prev.tabs, msg.tab_id, msg.exit_code),
          };
          terminalStateRef.current = next;
          return next;
        });
        return;
      }
      if (msg.type === "terminal_closed") {
        terminalBufferStoreRef.current?.remove(msg.tab_id);
        setTerminalState((prev) => {
          const next = applyTerminalClosed(prev, msg.tab_id);
          terminalStateRef.current = next;
          return next;
        });
        setTerminalChatStates((prev) => {
          if (!(msg.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[msg.tab_id];
          return next;
        });
        setModelSelectionByTab((prev) => {
          if (!(msg.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[msg.tab_id];
          return next;
        });
        setLastKnownModelMetaByTab((prev) => {
          if (!(msg.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[msg.tab_id];
          return next;
        });
        setTerminalErrorsByTab((prev) => {
          if (!(msg.tab_id in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[msg.tab_id];
          return next;
        });
        setPendingConfirm((cur) => (cur?.tab_id === msg.tab_id ? null : cur));
        setPlansByConversation((prev) => clearPlansForConversation(prev, msg.tab_id));
        setTerminalEditSummaries((prev) => {
          const entriesToKeep = Object.entries(prev).filter(([, s]) => s.tab_id !== msg.tab_id);
          return entriesToKeep.length === Object.keys(prev).length
            ? prev
            : Object.fromEntries(entriesToKeep);
        });
        setTerminalRevertResults((prev) => {
          const entriesToKeep = Object.entries(prev).filter(([, r]) => r.tab_id !== msg.tab_id);
          return entriesToKeep.length === Object.keys(prev).length
            ? prev
            : Object.fromEntries(entriesToKeep);
        });
        delete pendingModelRollbackRef.current[msg.tab_id];
        return;
      }
      if (msg.type === "terminal_plan_document") {
        setPlansByConversation((prev) => recordPlanFromTerminal(prev, msg));
        return;
      }
      if (msg.type === "project_files_updated") {
        setLastProjectFilesUpdate(msg);
        void refreshContextMap(false);
        return;
      }
      if (msg.type === "terminal_chat_state") {
        const { type: _type, seq: _seq, ...state } = msg;
        recordLiveModelMeta(state.tab_id, state.meta);
        const pending = pendingModelRollbackRef.current[state.tab_id];
        if (pending && state.meta?.model) {
          const observed = state.meta.model.toLowerCase();
          if (
            !pending.targetHint ||
            observed.includes(pending.targetHint.toLowerCase())
          ) {
            delete pendingModelRollbackRef.current[state.tab_id];
          }
        }
        const prevChatState = terminalChatStatesRef.current[state.tab_id] ?? null;
        const reconciledState = reconcileTerminalChatState(prevChatState, state);
        if (reconciledState !== prevChatState) {
          terminalChatStatesRef.current = {
            ...terminalChatStatesRef.current,
            [state.tab_id]: reconciledState,
          };
        }
        if (prevChatState && prevChatState.turns.length > 0 && reconciledState.turns.length === 0) {
          setPlansByConversation((prev) => clearPlansForConversation(prev, state.tab_id));
          setTerminalEditSummaries((prev) => {
            const entriesToKeep = Object.entries(prev).filter(([, s]) => s.tab_id !== state.tab_id);
            return entriesToKeep.length === Object.keys(prev).length
              ? prev
              : Object.fromEntries(entriesToKeep);
          });
          setTerminalRevertResults((prev) => {
            const entriesToKeep = Object.entries(prev).filter(([, r]) => r.tab_id !== state.tab_id);
            return entriesToKeep.length === Object.keys(prev).length
              ? prev
              : Object.fromEntries(entriesToKeep);
          });
        }
        setTerminalChatStates((prev) => {
          const current = prev[state.tab_id] ?? null;
          const reconciled = reconcileTerminalChatState(current, state);
          if (reconciled === current) {
            return prev;
          }
          return { ...prev, [state.tab_id]: reconciled };
        });
        return;
      }
      if (msg.type === "terminal_chat_patch") {
        const { type: _type, seq: _seq, ...patch } = msg;
        recordLiveModelMeta(patch.tab_id, patch.meta);
        const pending = pendingModelRollbackRef.current[patch.tab_id];
        if (pending && patch.meta?.model) {
          const observed = patch.meta.model.toLowerCase();
          if (
            !pending.targetHint ||
            observed.includes(pending.targetHint.toLowerCase())
          ) {
            delete pendingModelRollbackRef.current[patch.tab_id];
          }
        }
        const prevPatched = terminalChatStatesRef.current[patch.tab_id] ?? null;
        const nextPatched = applyTerminalChatPatch(prevPatched, patch);
        if (nextPatched && nextPatched !== prevPatched) {
          terminalChatStatesRef.current = {
            ...terminalChatStatesRef.current,
            [patch.tab_id]: nextPatched,
          };
        }
        setTerminalChatStates((prev) => {
          const current = prev[patch.tab_id] ?? null;
          const updated = applyTerminalChatPatch(current, patch);
          if (!updated || updated === current) {
            return prev;
          }
          return { ...prev, [patch.tab_id]: updated };
        });
        return;
      }
      if (msg.type === "ack") {
        setActiveTaskId(msg.task_id);
        return;
      }
      if (msg.type === "output_chunk") {
        setEntries((prev) => {
          const next = appendOutputChunkToEntries(prev, msg);
          entriesRef.current = next;
          return next;
        });
        return;
      }
      if (msg.type === "confirm_request") {
        setPendingConfirm(msg);
        return;
      }
      if (msg.type === "edit_summary") {
        if (msg.tab_id) {
          setTerminalEditSummaries((prev) => ({ ...prev, [msg.task_id]: msg }));
          return;
        }
        activeConversationIdRef.current = msg.conversation_id;
        setActiveConversationIdState(msg.conversation_id);
        persistActiveConversation(msg.conversation_id);
        setPlansByConversation((prev) => rekeyDraftPlans(prev, msg.conversation_id));
        const nextEntries = entriesRef.current.map((entry) =>
          entry.taskId === msg.task_id ? { ...entry, editSummary: msg } : entry,
        );
        entriesRef.current = nextEntries;
        setEntries(nextEntries);
        persistEntriesFor(msg.conversation_id, nextEntries);
        void refreshMetadata();
        return;
      }
      if (msg.type === "revert_result") {
        setRevertingTaskIds((prev) => {
          const next = new Set(prev);
          next.delete(msg.task_id);
          return next;
        });
        if (msg.tab_id) {
          setTerminalRevertResults((prev) => ({ ...prev, [msg.task_id]: msg }));
          return;
        }
        const nextEntries = entriesRef.current.map((entry) =>
          entry.taskId === msg.task_id ? { ...entry, revertResult: msg } : entry,
        );
        entriesRef.current = nextEntries;
        setEntries(nextEntries);
        persistEntriesFor(activeConversationIdRef.current, nextEntries);
        return;
      }
      if (msg.type === "done") {
        setActiveTaskId((cur) => (cur === msg.task_id ? null : cur));
        setPendingConfirm((cur) => (cur?.task_id === msg.task_id ? null : cur));
        const nextEntries = applyDoneToFeedEntries(entriesRef.current, msg);
        entriesRef.current = nextEntries;
        setEntries(nextEntries);
        persistEntriesFor(activeConversationIdRef.current, nextEntries);
        if (typeof msg.plan_document === "string" && msg.plan_document.trim()) {
          setPlansByConversation((prev) =>
            recordPlanFromDone(prev, activeConversationIdRef.current, msg),
          );
        }
        void refreshUsage();
        return;
      }
      if (msg.type === "error") {
        pendingSelectNewTabRef.current = false;
        const targetId = msg.task_id;
        if (targetId) {
          setActiveTaskId((cur) => (cur === targetId ? null : cur));
          setPendingConfirm((cur) => (cur?.task_id === targetId ? null : cur));
          const nextEntries = entriesRef.current.map((entry) =>
            entry.taskId === targetId
              ? { ...entry, error: msg.message, running: false }
              : entry,
          );
          entriesRef.current = nextEntries;
          setEntries(nextEntries);
          persistEntriesFor(activeConversationIdRef.current, nextEntries);
        } else if (msg.tab_id) {
          const tabId = msg.tab_id;
          setTerminalErrorsByTab((prev) => ({ ...prev, [tabId]: msg.message }));
          const pending = pendingModelRollbackRef.current[tabId];
          if (pending) {
            delete pendingModelRollbackRef.current[tabId];
            setModelSelectionByTab((prev) => {
              const next = { ...prev };
              if (pending.hadPrev && pending.prev) {
                next[tabId] = pending.prev;
              } else {
                delete next[tabId];
              }
              return next;
            });
            setModelSelection(pending.prev ?? DEFAULT_MODEL_SELECTION);
            if (pending.prevCachedMeta) {
              const restored = pending.prevCachedMeta;
              setLastKnownModelMetaByTab((prev) => ({ ...prev, [tabId]: restored }));
            }
          }
        } else {
          setGlobalError(msg.message);
        }
        return;
      }
      if (msg.type === "session_ended") {
        setActiveTaskId(null);
        setPendingConfirm(null);
        autoCreatedTerminalRef.current = false;
        terminalBufferStoreRef.current?.clearAll();
        const resetTabs = createInitialTerminalTabsState();
        terminalStateRef.current = resetTabs;
        setTerminalState(resetTabs);
        setTerminalChatStates({});
        setLastKnownModelMetaByTab({});
        setLastKnownModelMetaByProvider({});
        setTerminalEditSummaries({});
        setTerminalRevertResults({});
        setTerminalErrorsByTab({});
        setGlobalError(null);
        pendingModelRollbackRef.current = {};
        entriesRef.current = [];
        setEntries([]);
        setPlansByConversation({});
        activeConversationIdRef.current = null;
        setActiveConversationIdState(null);
        persistActiveConversation(null);
        onEndedRef.current?.();
      }
    },
    [
      refreshMetadata,
      refreshContextMap,
      refreshUsage,
      persistActiveConversation,
      persistEntriesFor,
      recordLiveModelMeta,
    ],
  );

  useEffect(() => {
    let client: BrogrammerWsClient;
    const sendLog = (msg: Parameters<BrogrammerWsClient["sendClientLog"]>[0]) =>
      client.sendClientLog(msg);

    client = new BrogrammerWsClient(qr, initialHost.session_boot_id, {
      onMessage: handleServerMessage,
      onStatusChange: (next) => {
        const prev = prevStatusRef.current;
        prevStatusRef.current = next;
        setStatus(next);
        if (next === "connected") {
          attachClientLogSender(sendLog);
          if (prev === "reconnecting") {
            void refreshContextMap(true);
          }
        } else if (next === "reconnecting") {
          if (terminalStateRef.current.tabs.length === 0) {
            autoCreatedTerminalRef.current = false;
          }
          detachClientLogSender(sendLog);
          reportClientLog("warn", "network", "WebSocket disconnected — reconnecting...");
        }
      },
      onProtocolError: (err) => {
        reportClientError("network", "wsProtocol", err);
      },
      onUnauthorized: (err) => {
        reportClientError("network", "wsReconnectUnauthorized", err, "warn");
      },
      onHostIpChanged: (nextQr) => {
        void savePairing(nextQr).catch((err) =>
          reportClientError("storage", "savePairingOnFailover", err, "warn"),
        );
      },
      onDaemonRestarted: () => {
        if (terminalStateRef.current.tabs.length === 0) {
          autoCreatedTerminalRef.current = false;
        }
        setActiveTaskId(null);
        setPendingConfirm(null);
        setLastProjectFilesUpdate(null);
        void refreshMetadata();
      },
    });
    clientRef.current = client;
    client.connect();
    void refreshMetadata();

    const appStateSub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        client.pauseReconnect();
      } else if (next === "active") {
        client.resumeReconnect();
      }
    });

    return () => {
      appStateSub.remove();
      detachClientLogSender(sendLog);
      client.disconnect();
      clientRef.current = null;
    };
  }, [qr, initialHost.session_boot_id, handleServerMessage, refreshMetadata, refreshContextMap]);

  const sendCommand = useCallback(
    (text: string, mode: CommandMode, agentMode: AgentMode): boolean => {
      const client = clientRef.current;
      if (!client || activeTaskId !== null) {
        return false;
      }
      taskCounterRef.current += 1;
      const taskId = `task-${Date.now()}-${taskCounterRef.current}`;
      const modelFields = mode === "agent" ? toCommandModelFields(modelSelectionRef.current) : {};
      const ok = client.sendCommand({
        task_id: taskId,
        mode,
        agent_mode: agentMode,
        text,
        conversation_id: mode === "agent" ? (activeConversationId ?? undefined) : undefined,
        ...modelFields,
      });
      if (!ok) {
        return false;
      }
      setActiveTaskId(taskId);
      const nextEntries: FeedEntry[] = [
        ...entriesRef.current,
        {
          taskId,
          mode,
          commandText: text,
          segments: [],
          running: true,
        },
      ];
      entriesRef.current = nextEntries;
      setEntries(nextEntries);
      persistEntriesFor(activeConversationIdRef.current, nextEntries);
      return true;
    },
    [activeTaskId, activeConversationId, persistEntriesFor],
  );

  const appendLocalInfo = useCallback((title: string, body: string) => {
    taskCounterRef.current += 1;
    const localId = `local-${Date.now()}-${taskCounterRef.current}`;
    setEntries((prev) => [
      ...prev,
      {
        taskId: localId,
        mode: "agent",
        commandText: title,
        segments: [{ stream: "agent", data: body }],
        running: false,
        localSystem: true,
      },
    ]);
  }, []);

  const cancelActiveTask = useCallback(() => {
    if (activeTaskId) {
      clientRef.current?.sendCancel(activeTaskId);
    }
  }, [activeTaskId]);

  const respondConfirm = useCallback((actionId: string, approved: boolean) => {
    clientRef.current?.sendConfirmResponse(actionId, approved);
    setPendingConfirm(null);
  }, []);

  const revertTask = useCallback((taskId: string) => {
    const sent = clientRef.current?.sendRevertChanges(taskId);
    if (sent) {
      setRevertingTaskIds((prev) => new Set(prev).add(taskId));
    }
  }, []);

  const selectConversation = useCallback(
    (nextId: string | null) => {
      const prevId = activeConversationIdRef.current;
      if (nextId !== prevId || nextId === null) {
        if (prevId) {
          persistEntriesFor(prevId, entriesRef.current);
        }
        activeConversationIdRef.current = nextId;
        setActiveConversationIdState(nextId);
        persistActiveConversation(nextId);
        if (nextId === null) {
          entriesRef.current = [];
          setEntries([]);
        } else {
          let loaded: FeedEntry[] = [];
          try {
            loaded = loadConversationEntries(nextId);
          } catch (err) {
            reportClientError("storage", "loadConversationEntries", err, "warn");
          }
          entriesRef.current = loaded;
          setEntries(loaded);
          const rebuilt = rebuildPlansFromEntries(loaded, nextId);
          const key = planStorageKey(nextId);
          if (rebuilt[key]) {
            setPlansByConversation((prev) =>
              prev[key] && prev[key].length > 0 ? prev : { ...prev, [key]: rebuilt[key] },
            );
          }
        }
      }
    },
    [persistActiveConversation, persistEntriesFor],
  );

  const startNewChat = useCallback(() => {
    selectConversation(null);
  }, [selectConversation]);

  const setPlanStatus = useCallback((planId: string, nextStatus: PlanStatus) => {
    setPlansByConversation((prev) =>
      updatePlanStatus(prev, activePlanScopeRef.current, planId, nextStatus),
    );
  }, []);

  const endSession = useCallback(() => {
    setPlansByConversation({});
    clientRef.current?.sendEndSession();
  }, []);

  const disconnectLocally = useCallback(() => {
    clientRef.current?.disconnect();
    setActiveTaskId(null);
    setPendingConfirm(null);
    setRevertingTaskIds(new Set());
    autoCreatedTerminalRef.current = false;
    terminalBufferStoreRef.current?.clearAll();
    const resetTabs = createInitialTerminalTabsState();
    terminalStateRef.current = resetTabs;
    setTerminalState(resetTabs);
    setTerminalChatStates({});
    setLastKnownModelMetaByTab({});
    setLastKnownModelMetaByProvider({});
    setTerminalEditSummaries({});
    setTerminalRevertResults({});
    entriesRef.current = [];
    setEntries([]);
    setPlansByConversation({});
    activeConversationIdRef.current = null;
    setActiveConversationIdState(null);
    persistActiveConversation(null);
    onEndedRef.current?.();
  }, [persistActiveConversation]);

  useEffect(() => {
    if (status !== "connected" || autoCreatedTerminalRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      if (!autoCreatedTerminalRef.current && terminalStateRef.current.tabs.length === 0) {
        const size = lastTerminalSizeRef.current;
        if (clientRef.current?.sendCreateTerminal(size ?? undefined)) {
          autoCreatedTerminalRef.current = true;
        }
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [status]);

  const selectTerminalTab = useCallback((tabId: string) => {
    setTerminalState((prev) => {
      if (!prev.tabs.some((tab) => tab.tab_id === tabId)) {
        return prev;
      }
      const next = { ...prev, activeTabId: tabId };
      terminalStateRef.current = next;
      return next;
    });
  }, []);

  const createTerminalTab = useCallback((cols?: number, rows?: number): boolean => {
    autoCreatedTerminalRef.current = true;
    const measured = lastTerminalSizeRef.current;
    const sent =
      clientRef.current?.sendCreateTerminal({
        cols: cols ?? measured?.cols,
        rows: rows ?? measured?.rows,
      }) ?? false;
    if (sent) {
      pendingSelectNewTabRef.current = true;
    }
    return sent;
  }, []);

  const restartTerminalTab = useCallback(
    (tabId: string, cols?: number, rows?: number): boolean => {
      const measured = lastTerminalSizeRef.current;
      const sent =
        clientRef.current?.sendRestartTerminal(
          tabId,
          cols ?? measured?.cols,
          rows ?? measured?.rows,
        ) ?? false;
      if (sent) {
        terminalBufferStoreRef.current?.clear(tabId);
        setTerminalChatStates((prev) => {
          if (!(tabId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[tabId];
          return next;
        });
        setModelSelectionByTab((prev) => {
          if (!(tabId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[tabId];
          return next;
        });
        setLastKnownModelMetaByTab((prev) => {
          if (!(tabId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[tabId];
          return next;
        });
        setTerminalErrorsByTab((prev) => {
          if (!(tabId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[tabId];
          return next;
        });
        setPendingConfirm((cur) => (cur?.tab_id === tabId ? null : cur));
        setPlansByConversation((prev) => clearPlansForConversation(prev, tabId));
        setTerminalEditSummaries((prev) => {
          const entriesToKeep = Object.entries(prev).filter(([, s]) => s.tab_id !== tabId);
          return entriesToKeep.length === Object.keys(prev).length
            ? prev
            : Object.fromEntries(entriesToKeep);
        });
        setTerminalRevertResults((prev) => {
          const entriesToKeep = Object.entries(prev).filter(([, r]) => r.tab_id !== tabId);
          return entriesToKeep.length === Object.keys(prev).length
            ? prev
            : Object.fromEntries(entriesToKeep);
        });
        delete pendingModelRollbackRef.current[tabId];
      }
      return sent;
    },
    [],
  );

  const closeTerminalTab = useCallback((tabId: string): boolean => {
    return clientRef.current?.sendCloseTerminal(tabId) ?? false;
  }, []);

  const sendTerminalInput = useCallback((data: string, tabId?: string): boolean => {
    const targetId = tabId ?? terminalStateRef.current.activeTabId;
    if (!targetId) {
      return false;
    }
    return clientRef.current?.sendTerminalInput(targetId, data) ?? false;
  }, []);

  const sendTerminalLine = useCallback(
    (text: string, tabId?: string): boolean => sendTerminalInput(`${text}\r`, tabId),
    [sendTerminalInput],
  );

  const submitTerminalChatPrompt = useCallback(
    (
      text: string,
      tabId?: string,
      sensitive?: boolean,
      attachmentIds?: string[],
    ): boolean => {
      const targetId = tabId ?? terminalStateRef.current.activeTabId;
      if (!targetId) {
        return false;
      }
      return (
        clientRef.current?.sendTerminalChatSubmit(targetId, text, sensitive, attachmentIds) ??
        false
      );
    },
    [],
  );

  const resizeTerminal = useCallback((tabId: string, cols: number, rows: number): boolean => {
    lastTerminalSizeRef.current = { cols, rows };
    const sent = clientRef.current?.sendTerminalResize(tabId, cols, rows) ?? false;
    if (sent) {
      setTerminalState((prev) => {
        const nextTabs = applyTerminalResize(prev.tabs, tabId, cols, rows);
        if (nextTabs === prev.tabs) {
          return prev;
        }
        const next = { ...prev, tabs: nextTabs };
        terminalStateRef.current = next;
        return next;
      });
    }
    return sent;
  }, []);

  const clearTerminalError = useCallback((tabId?: string) => {
    if (!tabId) {
      setGlobalError(null);
      return;
    }
    setTerminalErrorsByTab((prev) => {
      if (!(tabId in prev)) {
        setGlobalError(null);
        return prev;
      }
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
  }, []);

  const applyTabModelSelection = useCallback(
    (tabId: string, next: ModelSelection): boolean => {
      const hadPrev = tabId in modelSelectionByTabRef.current;
      const prev = modelSelectionByTabRef.current[tabId];
      const prevCachedMeta = lastKnownModelMetaByTabRef.current[tabId];
      const targetHint =
        next.kind === "default"
          ? null
          : next.kind === "standard"
            ? next.displayName
            : "Orchestrator";
      pendingModelRollbackRef.current[tabId] = {
        prev,
        hadPrev,
        prevCachedMeta,
        targetHint,
      };
      setTerminalErrorsByTab((cur) => {
        if (!(tabId in cur)) {
          return cur;
        }
        const copy = { ...cur };
        delete copy[tabId];
        return copy;
      });
      if (next.kind !== "default") {
        setLastKnownModelMetaByTab((cur) => {
          if (!(tabId in cur)) {
            return cur;
          }
          const copy = { ...cur };
          delete copy[tabId];
          return copy;
        });
      }
      setModelSelectionByTab((cur) => ({ ...cur, [tabId]: next }));
      setModelSelection(next);
      const fields =
        next.kind === "default"
          ? {}
          : next.kind === "standard"
            ? {
                model: next.modelId,
                display_name: next.displayName,
                effort: next.effort,
              }
            : {
                model: next.modelId,
                display_name: "Orchestrator",
                orchestrator: {
                  planner: next.plannerDisplayName,
                  executor: next.executorDisplayName,
                },
              };
      const sent = clientRef.current?.sendTerminalSetModel(tabId, fields) ?? false;
      if (!sent) {
        delete pendingModelRollbackRef.current[tabId];
        setModelSelectionByTab((cur) => {
          const copy = { ...cur };
          if (hadPrev && prev) {
            copy[tabId] = prev;
          } else {
            delete copy[tabId];
          }
          return copy;
        });
        setModelSelection(prev ?? DEFAULT_MODEL_SELECTION);
        if (prevCachedMeta) {
          setLastKnownModelMetaByTab((cur) => ({ ...cur, [tabId]: prevCachedMeta }));
        }
        setTerminalErrorsByTab((cur) => ({
          ...cur,
          [tabId]: "Not connected to host — could not switch model.",
        }));
      }
      return sent;
    },
    [],
  );

  const openActiveTabModelPicker = useCallback(
    (): boolean => sendTerminalLine("/model"),
    [sendTerminalLine],
  );

  const activePlans = getPlansForConversation(
    plansByConversation,
    terminalState.activeTabId ?? activeConversationId,
  );
  const activeTab =
    terminalState.tabs.find((tab) => tab.tab_id === terminalState.activeTabId) ?? null;

  return {
    status,
    entries,
    activeTaskId,
    revertingTaskIds,
    pendingConfirm,
    sessions,
    contextFiles,
    lastProjectFilesUpdate,
    activeConversationId,
    setActiveConversationId: selectConversation,
    startNewChat,
    activePlans,
    setPlanStatus,
    models: modelsResource.data,
    modelsLoading: modelsResource.loading,
    modelsError: modelsResource.error,
    modelsByProvider,
    modelsLoadingByProvider,
    modelsErrorByProvider,
    modelSelectionByTab,
    lastKnownModelMetaByTab,
    lastKnownModelMetaByProvider,
    commands: commandsResource.data,
    commandsByProvider,
    commandsLoadingByProvider,
    commandsErrorByProvider,
    commandsLoading: commandsResource.loading,
    commandsError: commandsResource.error,
    usage: usageResource.data,
    usageLoading: usageResource.loading,
    usageError: usageResource.error,
    modelSelection,
    setModelSelection,
    sendCommand,
    appendLocalInfo,
    cancelActiveTask,
    respondConfirm,
    revertTask,
    endSession,
    disconnectLocally,
    refreshMetadata,
    refreshCommands,
    loadCommandsForProvider,
    createSkill,
    refreshModels,
    loadModelsForProvider,
    applyTabModelSelection,
    refreshUsage,
    terminalTabs: terminalState.tabs,
    activeTabId: terminalState.activeTabId,
    activeTab,
    getTerminalBufferSnapshot,
    subscribeTerminalBuffer,
    terminalChatStates,
    terminalEditSummaries,
    terminalRevertResults,
    terminalErrorsByTab,
    globalError,
    clearTerminalError,
    selectTerminalTab,
    createTerminalTab,
    restartTerminalTab,
    closeTerminalTab,
    sendTerminalInput,
    sendTerminalLine,
    submitTerminalChatPrompt,
    resizeTerminal,
    openActiveTabModelPicker,
  };
}
