import * as Speech from "expo-speech";

export const ECHO_RESUME_BUFFER_MS = 400;

export interface SpeechEngineAdapter {
  speak: (text: string, options?: Speech.SpeechOptions) => void;
  stop: () => Promise<void>;
}

const defaultSpeechAdapter: SpeechEngineAdapter = {
  speak: (text, options) => Speech.speak(text, options),
  stop: () => Speech.stop(),
};

export interface EchoGuardedSpeakerDeps {
  speech?: SpeechEngineAdapter;
  isListening: () => boolean;
  pauseMic: () => Promise<void>;
  resumeMic: () => Promise<void>;
  onSpeakingChange?: (speaking: boolean) => void;
  onError?: (error: Error) => void;
  resumeBufferMs?: number;
}

export class EchoGuardedSpeaker {
  private readonly speech: SpeechEngineAdapter;
  private readonly deps: EchoGuardedSpeakerDeps;
  private readonly resumeBufferMs: number;

  private muted = false;
  private speaking = false;
  private pausedMicForSpeech = false;
  private generation = 0;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(deps: EchoGuardedSpeakerDeps) {
    this.deps = deps;
    this.speech = deps.speech ?? defaultSpeechAdapter;
    this.resumeBufferMs = deps.resumeBufferMs ?? ECHO_RESUME_BUFFER_MS;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  async speak(text: string): Promise<void> {
    const clean = text.trim();
    if (this.muted || this.disposed || !clean) {
      return;
    }

    this.clearResumeTimer();
    this.generation += 1;
    const activeGen = this.generation;
    await this.speech.stop();

    if (this.disposed || this.muted || activeGen !== this.generation) {
      return;
    }

    if (!this.pausedMicForSpeech && this.deps.isListening()) {
      this.pausedMicForSpeech = true;
      await this.deps.pauseMic();
    }

    if (this.disposed || this.muted || activeGen !== this.generation) {
      await this.resumeMicNow();
      return;
    }

    this.setSpeaking(true);
    const finishSpeech = () => {
      if (this.disposed || activeGen !== this.generation) {
        return;
      }
      this.setSpeaking(false);
      this.scheduleMicResume(activeGen);
    };

    this.speech.speak(clean, {
      language: "en-US",
      onDone: finishSpeech,
      onStopped: finishSpeech,
      onError: finishSpeech,
    });
  }

  async interrupt(): Promise<void> {
    this.clearResumeTimer();
    this.generation += 1;
    this.setSpeaking(false);
    await this.speech.stop();
    await this.resumeMicNow();
  }

  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted;
    if (muted && (this.speaking || this.pausedMicForSpeech || this.resumeTimer !== null)) {
      await this.interrupt();
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.clearResumeTimer();
    this.generation += 1;
    this.pausedMicForSpeech = false;
    this.setSpeaking(false);
    await this.speech.stop();
  }

  private setSpeaking(next: boolean): void {
    if (this.speaking === next) {
      return;
    }
    this.speaking = next;
    this.deps.onSpeakingChange?.(next);
  }

  private scheduleMicResume(expectedGen: number): void {
    if (!this.pausedMicForSpeech || this.disposed) {
      return;
    }
    this.clearResumeTimer();
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (this.disposed || expectedGen !== this.generation) {
        return;
      }
      void this.resumeMicNow();
    }, this.resumeBufferMs);
  }

  private async resumeMicNow(): Promise<void> {
    if (!this.pausedMicForSpeech || this.disposed) {
      return;
    }
    this.pausedMicForSpeech = false;
    try {
      await this.deps.resumeMic();
    } catch (err) {
      this.deps.onError?.(err instanceof Error ? err : new Error("Could not resume microphone."));
    }
  }

  private clearResumeTimer(): void {
    if (this.resumeTimer !== null) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
  }
}
