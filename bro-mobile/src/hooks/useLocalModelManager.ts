import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  LOCAL_MODEL_CATALOG,
  getLocalModelById,
  type LocalModelId,
  type LocalModelSpec,
} from "../constants/localModels";
import {
  reportClientError,
  reportClientLog,
} from "../services/core/clientLogger";
import {
  LocalLlmEngine,
  createLlmBackgroundUnloadScheduler,
  isNativeLlmAvailable,
  type LlmBackgroundUnloadScheduler,
  type LocalLlmStatus,
} from "../services/speech/localLlm";
import {
  createExpoLocalModelFsAdapter,
  createExpoNetworkAdapter,
  deleteInstalledLocalModel,
  downloadAndSwapLocalModel,
  inspectInstalledLocalModel,
  type LocalModelDownloadProgress,
  type LocalModelFsAdapter,
  type LocalModelNetworkAdapter,
} from "../services/speech/localModelStorage";

import {
  prepareOfflineEnglishSpeechPack,
  type SpeechPackPrepareResult,
} from "../services/speech/stt";

export type LocalModelDownloadState =
  | "idle"
  | "confirming_cellular"
  | "downloading"
  | "verifying"
  | "preparing_speech"
  | "error";

export interface UseLocalModelManagerDeps {
  fs?: LocalModelFsAdapter;
  network?: LocalModelNetworkAdapter;
  engine?: LocalLlmEngine;
  onStopVoiceLoop?: () => Promise<void> | void;
  prepareSpeechPack?: () => Promise<SpeechPackPrepareResult>;
}

export interface UseLocalModelManagerResult {
  catalog: readonly LocalModelSpec[];
  nativeAvailable: boolean;
  activeModelId: LocalModelId | null;
  activeModelUri: string | null;
  downloadState: LocalModelDownloadState;
  downloadingModelId: LocalModelId | null;
  progress: LocalModelDownloadProgress | null;
  pendingCellularModelId: LocalModelId | null;
  speechPackStatus: string | null;
  error: string | null;
  llmStatus: LocalLlmStatus;
  llmEngine: LocalLlmEngine;
  refreshInstalledModel: () => void;
  requestDownload: (modelId: LocalModelId, options?: { allowCellular?: boolean }) => Promise<boolean>;
  confirmCellularDownload: () => Promise<boolean>;
  dismissCellularWarning: () => void;
  cancelDownload: () => void;
  retryDownload: () => Promise<boolean>;
  deleteActiveModel: () => Promise<void>;
  ensureRuntimeLoaded: () => Promise<void>;
  unloadRuntime: () => Promise<void>;
}

/**
 * Own the single on-device GGUF model lifecycle, download/swap state, and
 * lazy-loaded `llama.rn` runtime so Home, Settings, and Chat share live state.
 */
export function useLocalModelManager(
  deps: UseLocalModelManagerDeps = {},
): UseLocalModelManagerResult {
  const fsRef = useRef<LocalModelFsAdapter | null>(null);
  if (fsRef.current === null) {
    fsRef.current = deps.fs ?? createExpoLocalModelFsAdapter();
  }
  const networkRef = useRef<LocalModelNetworkAdapter | null>(null);
  if (networkRef.current === null) {
    networkRef.current = deps.network ?? createExpoNetworkAdapter();
  }
  const engineRef = useRef<LocalLlmEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = deps.engine ?? new LocalLlmEngine();
  } else if (!deps.engine && !(engineRef.current instanceof LocalLlmEngine)) {
    // Recreate stale Fast Refresh instances that lack newly added methods.
    void (engineRef.current as Partial<LocalLlmEngine>).unload?.();
    engineRef.current = new LocalLlmEngine();
  }
  const stopVoiceRef = useRef(deps.onStopVoiceLoop);
  stopVoiceRef.current = deps.onStopVoiceLoop;
  const prepareSpeechRef = useRef<() => Promise<SpeechPackPrepareResult>>(
    deps.prepareSpeechPack ?? (() => prepareOfflineEnglishSpeechPack()),
  );
  prepareSpeechRef.current =
    deps.prepareSpeechPack ?? (() => prepareOfflineEnglishSpeechPack());

  const mountedRef = useRef(true);
  const cancelRef = useRef<(() => void) | null>(null);
  const lastRequestedRef = useRef<LocalModelId | null>(null);
  const backgroundSchedulerRef = useRef<LlmBackgroundUnloadScheduler | null>(null);

  const [nativeAvailable] = useState(() => isNativeLlmAvailable());
  const [activeModelId, setActiveModelId] = useState<LocalModelId | null>(null);
  const [activeModelUri, setActiveModelUri] = useState<string | null>(null);
  const [downloadState, setDownloadState] = useState<LocalModelDownloadState>("idle");
  const [downloadingModelId, setDownloadingModelId] = useState<LocalModelId | null>(null);
  const [progress, setProgress] = useState<LocalModelDownloadProgress | null>(null);
  const [pendingCellularModelId, setPendingCellularModelId] =
    useState<LocalModelId | null>(null);
  const [speechPackStatus, setSpeechPackStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [llmStatus, setLlmStatus] = useState<LocalLlmStatus>(() =>
    engineRef.current ? engineRef.current.getStatus() : "unloaded",
  );

  const refreshInstalledModel = useCallback(() => {
    const installed = inspectInstalledLocalModel(fsRef.current ?? undefined);
    setActiveModelId(installed ? installed.model.id : null);
    setActiveModelUri(installed ? installed.uri : null);
  }, []);

  const unloadRuntime = useCallback(async () => {
    backgroundSchedulerRef.current?.cancel();
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    await engine.unload();
    if (mountedRef.current) {
      setLlmStatus(engine.getStatus());
    }
  }, []);

  const ensureRuntimeLoaded = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) {
      throw new Error("Local LLM engine unavailable.");
    }
    if (!activeModelId || !activeModelUri) {
      throw new Error("No local AI model is downloaded.");
    }
    const spec = getLocalModelById(activeModelId);
    setLlmStatus("loading");
    try {
      await engine.ensureLoaded(spec, activeModelUri);
      if (mountedRef.current) {
        setLlmStatus(engine.getStatus());
        setError(null);
      }
    } catch (err) {
      reportClientError("llm", "ensureRuntimeLoaded", err);
      if (mountedRef.current) {
        setLlmStatus(engine.getStatus());
        setError(err instanceof Error ? err.message : "Failed to load local model.");
      }
      throw err;
    }
  }, [activeModelId, activeModelUri]);

  const requestDownload = useCallback(
    async (
      modelId: LocalModelId,
      options: { allowCellular?: boolean } = {},
    ): Promise<boolean> => {
      if (cancelRef.current) {
        return false;
      }

      const spec = getLocalModelById(modelId);
      lastRequestedRef.current = modelId;
      setError(null);
      setSpeechPackStatus(null);
      setPendingCellularModelId(null);
      setDownloadingModelId(modelId);
      setProgress({ bytesWritten: 0, totalBytes: spec.sizeBytes, percent: 0 });
      setDownloadState("downloading");

      const task = downloadAndSwapLocalModel(spec, {
        allowCellular: options.allowCellular,
        fs: fsRef.current ?? undefined,
        network: networkRef.current ?? undefined,
        onStopVoiceLoop: () => stopVoiceRef.current?.(),
        onUnloadModel: unloadRuntime,
        onPhaseChange: (phase) => {
          if (mountedRef.current) {
            setDownloadState(phase);
          }
        },
        onProgress: (nextProgress) => {
          if (mountedRef.current) {
            setProgress(nextProgress);
          }
        },
      });

      cancelRef.current = task.cancel;
      const result = await task.promise;
      if (cancelRef.current === task.cancel) {
        cancelRef.current = null;
      }

      if (!mountedRef.current) {
        return result.ok;
      }

      if (result.ok) {
        setActiveModelId(result.installed.model.id);
        setActiveModelUri(result.installed.uri);
        setProgress(null);
        setDownloadState("preparing_speech");

        let speechMessage: string;
        try {
          const speechResult = await prepareSpeechRef.current();
          speechMessage = speechResult.message;
        } catch (err) {
          reportClientError("stt", "prepareSpeechPack", err, "warn");
          speechMessage =
            "AI model ready. Standard Android speech recognition will be used.";
        }

        reportClientLog(
          "info",
          "model",
          `Resources ready (${result.installed.model.id}): ${speechMessage}`,
        );

        if (mountedRef.current) {
          setSpeechPackStatus(speechMessage);
          setDownloadingModelId(null);
          setDownloadState("idle");
          setError(null);
        }
        return true;
      }

      setDownloadingModelId(null);
      setProgress(null);
      if (result.reason === "cellular_confirmation_required") {
        setPendingCellularModelId(modelId);
        setDownloadState("confirming_cellular");
        setError(null);
      } else if (result.reason === "cancelled") {
        setDownloadState("idle");
        setError(null);
      } else {
        setDownloadState("error");
        setError(result.error);
        reportClientLog(
          "error",
          "model",
          `Model download failed (${modelId}): ${result.error}`,
        );
      }
      return false;
    },
    [unloadRuntime],
  );

  const confirmCellularDownload = useCallback(async (): Promise<boolean> => {
    const modelId = pendingCellularModelId ?? lastRequestedRef.current;
    if (!modelId) {
      return false;
    }
    return requestDownload(modelId, { allowCellular: true });
  }, [pendingCellularModelId, requestDownload]);

  const dismissCellularWarning = useCallback(() => {
    setPendingCellularModelId(null);
    setDownloadState((prev) => (prev === "confirming_cellular" ? "idle" : prev));
  }, []);

  const cancelDownload = useCallback(() => {
    cancelRef.current?.();
  }, []);

  const retryDownload = useCallback(async (): Promise<boolean> => {
    const modelId = lastRequestedRef.current;
    if (!modelId) {
      return false;
    }
    return requestDownload(modelId);
  }, [requestDownload]);

  const deleteActiveModel = useCallback(async () => {
    if (!activeModelId) {
      return;
    }
    await deleteInstalledLocalModel(activeModelId, {
      onUnloadModel: unloadRuntime,
      fs: fsRef.current ?? undefined,
    });
    if (mountedRef.current) {
      setActiveModelId(null);
      setActiveModelUri(null);
      setSpeechPackStatus(null);
      setError(null);
    }
  }, [activeModelId, unloadRuntime]);

  useEffect(() => {
    mountedRef.current = true;
    refreshInstalledModel();

    const scheduler = createLlmBackgroundUnloadScheduler(() => {
      void unloadRuntime();
    });
    backgroundSchedulerRef.current = scheduler;

    const sub = AppState.addEventListener("change", (nextState) => {
      scheduler.handleAppStateChange(nextState);
    });

    return () => {
      mountedRef.current = false;
      cancelRef.current?.();
      scheduler.dispose();
      backgroundSchedulerRef.current = null;
      sub.remove();
      void engineRef.current?.unload();
    };
  }, [refreshInstalledModel, unloadRuntime]);

  return {
    catalog: LOCAL_MODEL_CATALOG,
    nativeAvailable,
    activeModelId,
    activeModelUri,
    downloadState,
    downloadingModelId,
    progress,
    pendingCellularModelId,
    speechPackStatus,
    error,
    llmStatus,
    llmEngine: engineRef.current,
    refreshInstalledModel,
    requestDownload,
    confirmCellularDownload,
    dismissCellularWarning,
    cancelDownload,
    retryDownload,
    deleteActiveModel,
    ensureRuntimeLoaded,
    unloadRuntime,
  };
}
