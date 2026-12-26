import { useCallback, useEffect, useRef, useState } from "react";
import { reportClientLog } from "../services/core/clientLogger";
import {
  checkOfflineEnglishSpeechPack,
  triggerOfflineSpeechPackInstall,
  type OfflinePackInstallResult,
  type SttTranscriptionResult,
} from "../services/speech/stt";
import { VoiceSessionController, type RecorderStatus } from "../services/voice/voiceLifecycle";

export type { RecorderStatus } from "../services/voice/voiceLifecycle";

export interface UseVoiceRecorderOptions {
  continuous?: boolean;
  requireOfflineSpeech?: boolean;
  onSttFallback?: (message: string) => void;
}

export interface UseVoiceRecorderResult {
  status: RecorderStatus;
  isListening: boolean;
  isPaused: boolean;
  isSpeechActive: boolean;
  interimTranscript: string;
  error: string | null;
  offlinePackMissing: boolean;
  offlinePackReason: "unsupported" | "pack_missing" | null;
  offlinePackStatus: string | null;
  start: () => Promise<void>;
  pause: () => Promise<boolean>;
  resume: () => Promise<boolean>;
  stop: () => Promise<string | null>;
  cancel: () => void;
  setMutedForTts: (muted: boolean) => void;
  setPausedForProcessing: (paused: boolean) => void;
  installOfflineSpeechPack: () => Promise<OfflinePackInstallResult>;
  recheckOfflinePack: () => Promise<boolean>;
}

export function useVoiceRecorder(
  onTranscribed?: (result: SttTranscriptionResult) => void,
  options: UseVoiceRecorderOptions = {},
): UseVoiceRecorderResult {
  const continuous = options.continuous ?? true;
  const requireOfflineSpeech = options.requireOfflineSpeech ?? false;
  const onTranscribedRef = useRef(onTranscribed);
  onTranscribedRef.current = onTranscribed;
  const onSttFallbackRef = useRef(options.onSttFallback);
  onSttFallbackRef.current = options.onSttFallback;

  const controllerRef = useRef<VoiceSessionController | null>(null);
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [isSpeechActive, setIsSpeechActive] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [offlinePackMissing, setOfflinePackMissing] = useState(false);
  const [offlinePackReason, setOfflinePackReason] = useState<
    "unsupported" | "pack_missing" | null
  >(null);
  const [offlinePackStatus, setOfflinePackStatus] = useState<string | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = new VoiceSessionController(
      {
        onStatusChange: setStatus,
        onTranscribed: (result) => {
          setInterimTranscript("");
          reportClientLog(
            "info",
            "stt",
            `Heard (${result.confidence.toFixed(2)}): ${result.text}`,
          );
          onTranscribedRef.current?.(result);
        },
        onInterimTranscript: setInterimTranscript,
        onLowConfidenceDropped: (result) => {
          setInterimTranscript("");
          reportClientLog(
            "warn",
            "stt",
            `Dropped low-confidence speech (${result.confidence.toFixed(2)}): ${result.text}`,
          );
        },
        onError: (msg) => {
          setError(msg);
          if (msg) {
            reportClientLog("error", "stt", msg);
          }
        },
        onSpeechStateChange: setIsSpeechActive,
        onOfflinePackMissing: (message, reason) => {
          setOfflinePackMissing(true);
          setOfflinePackReason(reason ?? "pack_missing");
          setOfflinePackStatus(null);
          reportClientLog(
            "warn",
            "stt",
            `Offline speech pack ${reason ?? "pack_missing"}: ${message}`,
          );
        },
        onSttFallback: (_reason, message) => {
          reportClientLog("warn", "stt", message);
          onSttFallbackRef.current?.(message);
        },
      },
      { requireOfflineSpeech },
    );
  }

  useEffect(() => {
    controllerRef.current?.setRequireOfflineSpeech(requireOfflineSpeech);
    if (!requireOfflineSpeech) {
      setOfflinePackMissing(false);
      setOfflinePackReason(null);
      setOfflinePackStatus(null);
    }
  }, [requireOfflineSpeech]);

  const stop = useCallback(async (): Promise<string | null> => {
    const controller = controllerRef.current;
    if (!controller) {
      return null;
    }
    return controller.stop();
  }, []);

  const start = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller || (status !== "idle" && status !== "paused")) {
      return;
    }
    setOfflinePackMissing(false);
    setOfflinePackReason(null);
    setOfflinePackStatus(null);
    await controller.start(continuous);
  }, [continuous, status]);

  const pause = useCallback(async (): Promise<boolean> => {
    return (await controllerRef.current?.pause()) ?? false;
  }, []);

  const resume = useCallback(async (): Promise<boolean> => {
    setOfflinePackMissing(false);
    setOfflinePackReason(null);
    setOfflinePackStatus(null);
    return (await controllerRef.current?.resume()) ?? false;
  }, []);

  const cancel = useCallback(() => {
    void controllerRef.current?.cancel();
  }, []);

  const setMutedForTts = useCallback((muted: boolean) => {
    controllerRef.current?.setMutedForTts(muted);
  }, []);

  const setPausedForProcessing = useCallback((paused: boolean) => {
    controllerRef.current?.setPausedForProcessing(paused);
  }, []);

  const recheckOfflinePack = useCallback(async (): Promise<boolean> => {
    const check = await checkOfflineEnglishSpeechPack();
    if (check.ok) {
      setOfflinePackMissing(false);
      setOfflinePackReason(null);
      setOfflinePackStatus(null);
      return true;
    }
    setOfflinePackMissing(true);
    setOfflinePackReason(check.reason);
    return false;
  }, []);

  const installOfflineSpeechPack = useCallback(async () => {
    setOfflinePackStatus("Opening offline speech-pack installer...");
    const res = await triggerOfflineSpeechPackInstall(
      undefined,
      undefined,
      undefined,
      { openSettingsOnly: offlinePackReason === "unsupported" },
    );
    if (res.ok) {
      if (res.method === "android_download" && res.status === "download_success") {
        const installedNow = await recheckOfflinePack();
        if (!installedNow) {
          setOfflinePackStatus(res.message);
        }
      } else {
        setOfflinePackStatus(res.message);
      }
    } else {
      setOfflinePackStatus(res.error);
      reportClientLog("error", "stt", `installOfflineSpeechPack: ${res.error}`);
    }
    return res;
  }, [offlinePackReason, recheckOfflinePack]);

  useEffect(() => {
    return () => {
      void controllerRef.current?.release();
    };
  }, []);

  return {
    status,
    isListening:
      status === "listening" || status === "recording" || status === "transcribing",
    isPaused: status === "paused",
    isSpeechActive,
    interimTranscript,
    error,
    offlinePackMissing,
    offlinePackReason,
    offlinePackStatus,
    start,
    pause,
    resume,
    stop,
    cancel,
    setMutedForTts,
    setPausedForProcessing,
    installOfflineSpeechPack,
    recheckOfflinePack,
  };
}
