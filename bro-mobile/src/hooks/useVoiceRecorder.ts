import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_RECORDING_MS } from "../services/stt";
import { VoiceSessionController, type RecorderStatus } from "../services/voiceLifecycle";

export type { RecorderStatus } from "../services/voiceLifecycle";

export interface UseVoiceRecorderOptions {
  continuous?: boolean;
  getPrompt?: () => string;
}

export interface UseVoiceRecorderResult {
  status: RecorderStatus;
  isListening: boolean;
  isPaused: boolean;
  isSpeechActive: boolean;
  elapsedMs: number;
  maxMs: number;
  error: string | null;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<string | null>;
  cancel: () => void;
  setMutedForTts: (muted: boolean) => void;
}

export function useVoiceRecorder(
  onTranscribed?: (text: string) => void,
  options: UseVoiceRecorderOptions = {},
): UseVoiceRecorderResult {
  const continuous = Boolean(options.continuous);
  const onTranscribedRef = useRef(onTranscribed);
  onTranscribedRef.current = onTranscribed;
  const getPromptRef = useRef(options.getPrompt);
  getPromptRef.current = options.getPrompt;

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const controllerRef = useRef<VoiceSessionController | null>(null);
  const stopRef = useRef<() => Promise<string | null>>(async () => null);

  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [isSpeechActive, setIsSpeechActive] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const clearTick = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  if (!controllerRef.current) {
    controllerRef.current = new VoiceSessionController(
      {
        onStatusChange: setStatus,
        onTranscribed: (text) => {
          onTranscribedRef.current?.(text);
        },
        onError: setError,
        onSpeechStateChange: setIsSpeechActive,
        onAutoStop: () => {
          void stopRef.current();
        },
      },
      {
        getPrompt: () => getPromptRef.current?.() ?? "",
      },
    );
  }

  const stop = useCallback(async (): Promise<string | null> => {
    clearTick();
    setElapsedMs(0);
    const controller = controllerRef.current;
    if (!controller) {
      return null;
    }
    return controller.stop();
  }, [clearTick]);
  stopRef.current = stop;

  const start = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller || (status !== "idle" && status !== "paused")) {
      return;
    }
    await controller.start(continuous, () => {
      void stopRef.current();
    });
    if (!continuous && controller.currentStatus === "recording") {
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      timerRef.current = setInterval(() => {
        setElapsedMs(Math.min(MAX_RECORDING_MS, Date.now() - startedAtRef.current));
      }, 100);
    }
  }, [continuous, status]);

  const pause = useCallback(async () => {
    clearTick();
    await controllerRef.current?.pause();
  }, [clearTick]);

  const resume = useCallback(async () => {
    await controllerRef.current?.resume();
  }, []);

  const cancel = useCallback(() => {
    clearTick();
    setElapsedMs(0);
    void controllerRef.current?.cancel();
  }, [clearTick]);

  const setMutedForTts = useCallback((muted: boolean) => {
    controllerRef.current?.setMutedForTts(muted);
  }, []);

  useEffect(() => {
    return () => {
      clearTick();
      void controllerRef.current?.release();
    };
  }, [clearTick]);

  return {
    status,
    isListening: status === "listening" || status === "recording" || status === "transcribing",
    isPaused: status === "paused",
    isSpeechActive,
    elapsedMs,
    maxMs: MAX_RECORDING_MS,
    error,
    start,
    pause,
    resume,
    stop,
    cancel,
    setMutedForTts,
  };
}
