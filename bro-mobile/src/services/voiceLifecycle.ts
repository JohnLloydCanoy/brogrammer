import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { OfflineSttEngine, type SttTranscriptionResult } from "./stt";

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
  onTranscribed: (text: string, result: SttTranscriptionResult) => void;
  onError: (message: string | null) => void;
  onSpeechStateChange?: (speaking: boolean) => void;
  onAutoStop?: () => void;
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
      getPrompt?: () => string;
    } = {},
  ) {
    this.callbacks = callbacks;
    this.engine = deps.engine ?? new OfflineSttEngine({ getPrompt: deps.getPrompt });
    this.keepAwake = deps.keepAwake ?? defaultKeepAwake;
  }

  get currentStatus(): RecorderStatus {
    return this.status;
  }

  setMutedForTts(muted: boolean): void {
    this.engine.setMutedForTts(muted);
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

  async start(continuous: boolean, onAutoStop?: () => void): Promise<void> {
    if (this.status !== "idle" && this.status !== "paused") {
      return;
    }
    this.continuous = continuous;
    this.callbacks.onError(null);
    this.setStatus("loading_model");

    try {
      await this.activateWakeLock();
      if (continuous) {
        await this.startContinuousEngine();
        this.setStatus("listening");
      } else {
        await this.engine.startRecording(onAutoStop ?? this.callbacks.onAutoStop);
        this.setStatus("recording");
      }
    } catch (err) {
      await this.releaseWakeLock();
      this.setStatus("idle");
      this.callbacks.onError(err instanceof Error ? err.message : "Could not start recording.");
    }
  }

  async pause(): Promise<void> {
    if (!this.continuous || (this.status !== "listening" && this.status !== "transcribing")) {
      return;
    }
    this.engine.pauseContinuous();
    this.callbacks.onSpeechStateChange?.(false);
    await this.releaseWakeLock();
    this.setStatus("paused");
  }

  async resume(): Promise<void> {
    if (!this.continuous || this.status !== "paused") {
      return;
    }
    this.callbacks.onError(null);
    this.setStatus("loading_model");
    try {
      await this.activateWakeLock();
      await this.engine.resumeContinuous();
      this.setStatus("listening");
    } catch (err) {
      await this.releaseWakeLock();
      this.setStatus("paused");
      this.callbacks.onError(err instanceof Error ? err.message : "Could not resume listening.");
    }
  }

  async stop(): Promise<string | null> {
    if (this.continuous) {
      if (this.status === "idle") {
        return null;
      }
      this.callbacks.onSpeechStateChange?.(false);
      await this.releaseWakeLock();
      this.setStatus("transcribing");
      try {
        const last = await this.engine.stopContinuous();
        this.setStatus("idle");
        this.continuous = false;
        return last?.text ?? null;
      } catch (err) {
        this.setStatus("idle");
        this.continuous = false;
        this.callbacks.onError(
          err instanceof Error ? err.message : "Offline transcription failed.",
        );
        return null;
      }
    }

    if (this.status !== "recording") {
      return null;
    }
    this.callbacks.onSpeechStateChange?.(false);
    await this.releaseWakeLock();
    this.setStatus("transcribing");
    try {
      const res = await this.engine.stopAndTranscribe();
      this.setStatus("idle");
      if (res.text) {
        this.callbacks.onTranscribed(res.text, res);
      }
      return res.text;
    } catch (err) {
      this.setStatus("idle");
      this.callbacks.onError(
        err instanceof Error ? err.message : "Offline transcription failed.",
      );
      return null;
    }
  }

  async cancel(): Promise<void> {
    this.engine.cancelRecording();
    this.callbacks.onSpeechStateChange?.(false);
    await this.releaseWakeLock();
    this.continuous = false;
    this.setStatus("idle");
  }

  async release(): Promise<void> {
    this.callbacks.onSpeechStateChange?.(false);
    await this.releaseWakeLock();
    this.continuous = false;
    await this.engine.release();
    this.status = "idle";
  }

  private async startContinuousEngine(): Promise<void> {
    await this.engine.startContinuous({
      onUtterance: (result) => {
        this.callbacks.onTranscribed(result.text, result);
      },
      onSpeechStateChange: (speaking) => {
        this.callbacks.onSpeechStateChange?.(speaking);
      },
      onTranscribingChange: (transcribing) => {
        if (this.continuous && (this.status === "listening" || this.status === "transcribing")) {
          this.setStatus(transcribing ? "transcribing" : "listening");
        }
      },
      onError: (err) => {
        this.callbacks.onError(err.message);
      },
    });
  }
}
