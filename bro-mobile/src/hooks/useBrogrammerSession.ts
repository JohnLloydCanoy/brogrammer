import { useCallback, useEffect, useRef, useState } from "react";
import { fetchContextMap, fetchModels, fetchSessions, fetchUsage } from "../services/api";
import {
  DEFAULT_MODEL_SELECTION,
  toCommandModelFields,
  type ModelSelection,
} from "../services/models";
import { applyDoneToFeedEntries } from "../services/planMarkdown";
import { BrogrammerWsClient, type WsConnectionStatus } from "../services/wsClient";
import type {
  AgentMode,
  CommandMode,
  ConfirmRequestMessage,
  EditSummaryMessage,
  ModelOption,
  OutputStream,
  PairVerifyResponse,
  PairingQR,
  RevertResultMessage,
  SessionRecord,
  UsageResponse,
  WsServerMessage,
} from "../types/protocol";

export interface OutputSegment {
  stream: OutputStream;
  data: string;
}

export interface FeedEntry {
  taskId: string;
  mode: CommandMode;
  commandText: string;
  segments: OutputSegment[];
  editSummary?: EditSummaryMessage;
  revertResult?: RevertResultMessage;
  planDocument?: string;
  exitCode?: number;
  error?: string;
  running: boolean;
  localSystem?: boolean;
}

export interface UseBrogrammerSessionResult {
  status: WsConnectionStatus;
  entries: FeedEntry[];
  activeTaskId: string | null;
  revertingTaskIds: ReadonlySet<string>;
  pendingConfirm: ConfirmRequestMessage | null;
  sessions: SessionRecord[];
  contextFiles: string[];
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  models: ModelOption[];
  modelsLoading: boolean;
  modelsError: string | null;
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
  refreshModels: (refresh?: boolean) => Promise<ModelOption[]>;
  refreshUsage: () => Promise<UsageResponse | null>;
}

export function useBrogrammerSession(
  qr: PairingQR,
  initialHost: PairVerifyResponse,
  onSessionEnded?: () => void,
): UseBrogrammerSessionResult {
  const clientRef = useRef<BrogrammerWsClient | null>(null);
  const taskCounterRef = useRef(0);
  const onEndedRef = useRef(onSessionEnded);
  onEndedRef.current = onSessionEnded;

  const [status, setStatus] = useState<WsConnectionStatus>("connecting");
  const [entries, setEntries] = useState<FeedEntry[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [revertingTaskIds, setRevertingTaskIds] = useState<Set<string>>(() => new Set());
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmRequestMessage | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>(initialHost.sessions);
  const [contextFiles, setContextFiles] = useState<string[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  // Session-scoped model selection: intentionally resets to Host Default on every new session.
  const [modelSelection, setModelSelection] = useState<ModelSelection>(DEFAULT_MODEL_SELECTION);

  const modelsRef = useRef<ModelOption[]>(models);
  modelsRef.current = models;
  const modelSelectionRef = useRef<ModelSelection>(modelSelection);
  modelSelectionRef.current = modelSelection;

  const refreshModels = useCallback(
    async (refresh = false): Promise<ModelOption[]> => {
      setModelsLoading(true);
      setModelsError(null);
      try {
        const res = await fetchModels(qr, { refresh });
        setModels(res.models);
        return res.models;
      } catch (err) {
        setModelsError(err instanceof Error ? err.message : "Could not load models.");
        return modelsRef.current;
      } finally {
        setModelsLoading(false);
      }
    },
    [qr],
  );

  const refreshUsage = useCallback(async (): Promise<UsageResponse | null> => {
    setUsageLoading(true);
    setUsageError(null);
    try {
      const res = await fetchUsage(qr);
      setUsage(res);
      return res;
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : "Could not load quota usage.");
      return null;
    } finally {
      setUsageLoading(false);
    }
  }, [qr]);

  const refreshMetadata = useCallback(async () => {
    const [sessResult, mapResult] = await Promise.allSettled([
      fetchSessions(qr),
      fetchContextMap(qr),
    ]);
    if (sessResult.status === "fulfilled") {
      setSessions(sessResult.value.sessions);
    }
    if (mapResult.status === "fulfilled") {
      setContextFiles(mapResult.value.files);
    }
  }, [qr]);

  const handleServerMessage = useCallback(
    (msg: WsServerMessage) => {
      if (msg.type === "ack") {
        setActiveTaskId(msg.task_id);
        return;
      }
      if (msg.type === "output_chunk") {
        setEntries((prev) =>
          prev.map((entry) =>
            entry.taskId === msg.task_id
              ? {
                  ...entry,
                  segments: [...entry.segments, { stream: msg.stream, data: msg.data }],
                }
              : entry,
          ),
        );
        return;
      }
      if (msg.type === "confirm_request") {
        setPendingConfirm(msg);
        return;
      }
      if (msg.type === "edit_summary") {
        setActiveConversationId(msg.conversation_id);
        setEntries((prev) =>
          prev.map((entry) =>
            entry.taskId === msg.task_id ? { ...entry, editSummary: msg } : entry,
          ),
        );
        void refreshMetadata();
        return;
      }
      if (msg.type === "revert_result") {
        setRevertingTaskIds((prev) => {
          const next = new Set(prev);
          next.delete(msg.task_id);
          return next;
        });
        setEntries((prev) =>
          prev.map((entry) =>
            entry.taskId === msg.task_id ? { ...entry, revertResult: msg } : entry,
          ),
        );
        return;
      }
      if (msg.type === "done") {
        setActiveTaskId((cur) => (cur === msg.task_id ? null : cur));
        setPendingConfirm((cur) => (cur?.task_id === msg.task_id ? null : cur));
        setEntries((prev) => applyDoneToFeedEntries(prev, msg));
        void refreshUsage();
        return;
      }
      if (msg.type === "error") {
        const targetId = msg.task_id;
        if (targetId) {
          setActiveTaskId((cur) => (cur === targetId ? null : cur));
          setPendingConfirm((cur) => (cur?.task_id === targetId ? null : cur));
          setEntries((prev) =>
            prev.map((entry) =>
              entry.taskId === targetId
                ? { ...entry, error: msg.message, running: false }
                : entry,
            ),
          );
        }
        return;
      }
      if (msg.type === "session_ended") {
        setActiveTaskId(null);
        setPendingConfirm(null);
        onEndedRef.current?.();
      }
    },
    [refreshMetadata, refreshUsage],
  );

  useEffect(() => {
    const client = new BrogrammerWsClient(qr, initialHost.session_boot_id, {
      onMessage: handleServerMessage,
      onStatusChange: setStatus,
      onDaemonRestarted: () => {
        setActiveTaskId(null);
        setPendingConfirm(null);
        void refreshMetadata();
        void refreshModels(false);
        void refreshUsage();
      },
    });
    clientRef.current = client;
    client.connect();
    void refreshMetadata();
    void refreshModels(false);
    void refreshUsage();

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [qr, initialHost.session_boot_id, handleServerMessage, refreshMetadata, refreshModels, refreshUsage]);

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
      setEntries((prev) => [
        ...prev,
        {
          taskId,
          mode,
          commandText: text,
          segments: [],
          running: true,
        },
      ]);
      return true;
    },
    [activeTaskId, activeConversationId],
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

  const endSession = useCallback(() => {
    clientRef.current?.sendEndSession();
  }, []);

  const disconnectLocally = useCallback(() => {
    clientRef.current?.disconnect();
    setActiveTaskId(null);
    setPendingConfirm(null);
    setRevertingTaskIds(new Set());
    setEntries([]);
    onEndedRef.current?.();
  }, []);

  return {
    status,
    entries,
    activeTaskId,
    revertingTaskIds,
    pendingConfirm,
    sessions,
    contextFiles,
    activeConversationId,
    setActiveConversationId,
    models,
    modelsLoading,
    modelsError,
    usage,
    usageLoading,
    usageError,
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
    refreshModels,
    refreshUsage,
  };
}
