import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { OfflineSttEngine, type SttTranscriptionResult } from "../speech/stt";

export const VOICE_KEEP_AWAKE_TAG = "brogrammer-voice-listening";

export type RecorderStatus =
  | "idle"
  | "loading_model"
  | "listening"
  | "recording"
  | "transcribing"
  | "paused";

export interface KeepAwakeAdapter {
  activate: (tag: string) => Promise<void>;
  deactivate: (tag: string) => Promise<void>;
}

const defaultKeepAwake: KeepAwakeAdapter = {
  activate: (tag) => activateKeepAwakeAsync(tag),
  deactivate: (tag) => deactivateKeepAwake(tag),
};

export interface VoiceControllerCallbacks {
  onStatusChange: (status: RecorderStatus) => void;
  onTranscribed: (result: SttTranscriptionResult) => void;
  onInterimTranscript?: (text: string) => void;
  onLowConfidenceDropped?: (result: SttTranscriptionResult) => void;
  onError: (message: string | null) => void;
  onSpeechStateChange?: (speaking: boolean) => void;
  onOfflinePackMissing?: (
    message: string,
    reason?: "unsupported" | "pack_missing",
  ) => void;
  onSttFallback?: (reason: "unsupported" | "pack_missing", message: string) => void;
}

export class VoiceSessionController {
  private readonly engine: OfflineSttEngine;
  private readonly keepAwake: KeepAwakeAdapter;
  private readonly callbacks: VoiceControllerCallbacks;

  private status: RecorderStatus = "idle";
  private continuous = false;
  private wakeActive = false;

  constructor(
    callbacks: VoiceControllerCallbacks,
    deps: {
      engine?: OfflineSttEngine;
      keepAwake?: KeepAwakeAdapter;
      requireOfflineSpeech?: boolean;
    } = {},
  ) {
    this.callbacks = callbacks;
    this.engine =
      deps.engine ??
      new OfflineSttEngine({
        requireOfflineSpeech: deps.requireOfflineSpeech,
      });
    this.keepAwake = deps.keepAwake ?? defaultKeepAwake;
  }

  setRequireOfflineSpeech(required: boolean): void {
    this.engine.setRequireOfflineSpeech(required);
  }

  get currentStatus(): RecorderStatus {
    return this.status;
  }

  setMutedForTts(muted: boolean): void {
    this.engine.setMutedForTts(muted);
  }

  setPausedForProcessing(paused: boolean): void {
    this.engine.setPausedForProcessing(paused);
    if (paused) {
      this.callbacks.onInterimTranscript?.("");
    }
    if (this.continuous && (this.status === "listening" || this.status === "transcribing")) {
      this.setStatus(paused ? "transcribing" : "listening");
    }
  }

  private setStatus(next: RecorderStatus): void {
    this.status = next;
    this.callbacks.onStatusChange(next);
  }

  private async activateWakeLock(): Promise<void> {
    if (this.wakeActive) {
      return;
    }
    this.wakeActive = true;
    await this.keepAwake.activate(VOICE_KEEP_AWAKE_TAG);
  }

  private async releaseWakeLock(): Promise<void> {
    if (!this.wakeActive) {
      return;
    }
    this.wakeActive = false;
    await this.keepAwake.deactivate(VOICE_KEEP_AWAKE_TAG);
  }

  async start(_continuous = true): Promise<void> {
    if (this.status !== "idle" && this.status !== "paused") {
      return;
    }
    this.continuous = true;
    this.callbacks.onError(null);
    this.setStatus("loading_model");

    try {
      await this.activateWakeLock();
      await this.startContinuousEngine();
      this.setStatus("listening");
    } catch (err) {
      await this.releaseWakeLock();
      this.continuous = false;
      this.setStatus("idle");
      this.callbacks.onError(
        err instanceof Error ? err.message : "Could not start voice recognition.",
      );
    }
  }

  async pause(): Promise<boolean> {
    if (!this.continuous || (this.status !== "listening" && this.status !== "transcribing")) {
      return false;
    }
    this.engine.pauseContinuous();
    this.callbacks.onSpeechStateChange?.(false);
    this.callbacks.onInterimTranscript?.("");
    await this.releaseWakeLock();
    this.setStatus("paused");
    return true;
  }

  async resume(): Promise<boolean> {
    if (!this.continuous || this.status !== "paused") {
      return false;
    }
    this.callbacks.onError(null);
    this.setStatus("loading_model");
    try {
      await this.activateWakeLock();
      await this.engine.resumeContinuous();
      this.setStatus("listening");
      return true;
    } catch (err) {
      await this.releaseWakeLock();
      this.setStatus("paused");
      this.callbacks.onError(
        err instanceof Error ? err.message : "Could not resume listening.",
      );
      return false;
    }
  }

  async stop(): Promise<string | null> {
    if (this.status === "idle") {
      return null;
    }
    this.callbacks.onSpeechStateChange?.(false);
    this.callbacks.onInterimTranscript?.("");
    await this.releaseWakeLock();
    try {
      const last = await this.engine.stopContinuous();
      this.setStatus("idle");
      this.continuous = false;
      return last?.text ?? null;
    } catch (err) {
      this.setStatus("idle");
      this.continuous = false;
      this.callbacks.onError(
        err instanceof Error ? err.message : "Offline speech recognition failed.",
      );
      return null;
    }
  }

  async cancel(): Promise<void> {
    this.engine.cancelRecording();
    this.callbacks.onSpeechStateChange?.(false);
    this.callbacks.onInterimTranscript?.("");
    await this.releaseWakeLock();
    this.continuous = false;
    this.setStatus("idle");
  }

  async release(): Promise<void> {
    this.callbacks.onSpeechStateChange?.(false);
    this.callbacks.onInterimTranscript?.("");
    await this.releaseWakeLock();
    this.continuous = false;
    await this.engine.release();
    this.status = "idle";
  }

  private async startContinuousEngine(): Promise<void> {
    await this.engine.startContinuous({
      onUtterance: (result) => {
        this.callbacks.onTranscribed(result);
      },
      onInterimTranscript: (text) => {
        this.callbacks.onInterimTranscript?.(text);
      },
      onLowConfidenceDropped: (result) => {
        this.callbacks.onLowConfidenceDropped?.(result);
      },
      onSpeechStateChange: (speaking) => {
        this.callbacks.onSpeechStateChange?.(speaking);
      },
      onOfflinePackMissing: (message, reason) => {
        this.callbacks.onOfflinePackMissing?.(message, reason);
      },
      onSttFallback: (reason, message) => {
        this.callbacks.onSttFallback?.(reason, message);
      },
      onError: (err) => {
        void this.releaseWakeLock();
        this.continuous = false;
        this.setStatus("idle");
        this.callbacks.onError(err.message);
      },
    });
  }
}
