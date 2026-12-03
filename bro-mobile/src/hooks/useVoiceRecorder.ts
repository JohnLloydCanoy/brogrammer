import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_RECORDING_MS, OfflineSttEngine } from "../services/stt";

export type RecorderStatus = "idle" | "loading_model" | "recording" | "transcribing";

export interface UseVoiceRecorderResult {
  status: RecorderStatus;
  elapsedMs: number;
  maxMs: number;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<string | null>;
  cancel: () => void;
}

export function useVoiceRecorder(
  onTranscribed?: (text: string) => void,
): UseVoiceRecorderResult {
  const engineRef = useRef<OfflineSttEngine | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);

  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  if (!engineRef.current) {
    engineRef.current = new OfflineSttEngine();
  }

  const clearTick = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stop = useCallback(async (): Promise<string | null> => {
    const engine = engineRef.current;
    if (!engine) {
      return null;
    }
    clearTick();
    setStatus("transcribing");
    try {
      const { text } = await engine.stopAndTranscribe();
      setStatus("idle");
      setElapsedMs(0);
      if (text && onTranscribed) {
        onTranscribed(text);
      }
      return text;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Offline transcription failed.");
      setStatus("idle");
      setElapsedMs(0);
      return null;
    }
  }, [clearTick, onTranscribed]);

  const start = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || status !== "idle") {
      return;
    }
    setError(null);
    setStatus("loading_model");
    try {
      await engine.startRecording(() => {
        void stop();
      });
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setStatus("recording");
      timerRef.current = setInterval(() => {
        setElapsedMs(Math.min(MAX_RECORDING_MS, Date.now() - startedAtRef.current));
      }, 100);
    } catch (err) {
      clearTick();
      setError(err instanceof Error ? err.message : "Could not start recording.");
      setStatus("idle");
    }
  }, [clearTick, status, stop]);

  const cancel = useCallback(() => {
    clearTick();
    engineRef.current?.cancelRecording();
    setStatus("idle");
    setElapsedMs(0);
  }, [clearTick]);

  useEffect(() => {
    return () => {
      clearTick();
      void engineRef.current?.release();
    };
  }, [clearTick]);

  return {
    status,
    elapsedMs,
    maxMs: MAX_RECORDING_MS,
    error,
    start,
    stop,
    cancel,
  };
}
