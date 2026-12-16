import { useCallback, useEffect, useRef, useState } from "react";
import {
  triggerOfflineSpeechPackInstall,
  type OfflinePackInstallResult,
  type SttTranscriptionResult,
} from "../services/stt";
import { VoiceSessionController, type RecorderStatus } from "../services/voiceLifecycle";

export type { RecorderStatus } from "../services/voiceLifecycle";

export interface UseVoiceRecorderOptions {
  continuous?: boolean;
}

export interface UseVoiceRecorderResult {
  status: RecorderStatus;
  isListening: boolean;
  isPaused: boolean;
  isSpeechActive: boolean;
  error: string | null;
  offlinePackMissing: boolean;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<string | null>;
  cancel: () => void;
  setMutedForTts: (muted: boolean) => void;
  setPausedForProcessing: (paused: boolean) => void;
  installOfflineSpeechPack: () => Promise<OfflinePackInstallResult>;
}

export function useVoiceRecorder(
  onTranscribed?: (result: SttTranscriptionResult) => void,
  options: UseVoiceRecorderOptions = {},
): UseVoiceRecorderResult {
  const continuous = options.continuous ?? true;
  const onTranscribedRef = useRef(onTranscribed);
  onTranscribedRef.current = onTranscribed;

  const controllerRef = useRef<VoiceSessionController | null>(null);
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [isSpeechActive, setIsSpeechActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlinePackMissing, setOfflinePackMissing] = useState(false);

  if (!controllerRef.current) {
    controllerRef.current = new VoiceSessionController({
      onStatusChange: setStatus,
      onTranscribed: (result) => {
        onTranscribedRef.current?.(result);
      },
      onError: setError,
      onSpeechStateChange: setIsSpeechActive,
      onOfflinePackMissing: () => {
        setOfflinePackMissing(true);
      },
    });
  }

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
    await controller.start(continuous);
  }, [continuous, status]);

  const pause = useCallback(async () => {
    await controllerRef.current?.pause();
  }, []);

  const resume = useCallback(async () => {
    setOfflinePackMissing(false);
    await controllerRef.current?.resume();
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

  const installOfflineSpeechPack = useCallback(
    () => triggerOfflineSpeechPackInstall(),
    [],
  );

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
    error,
    offlinePackMissing,
    start,
    pause,
    resume,
    stop,
    cancel,
    setMutedForTts,
    setPausedForProcessing,
    installOfflineSpeechPack,
  };
}
