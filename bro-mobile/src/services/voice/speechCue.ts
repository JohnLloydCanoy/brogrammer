import * as Speech from "expo-speech";

export const ECHO_RESUME_BUFFER_MS = 600;
export const ECHO_INTERRUPT_BUFFER_MS = 200;

export interface SpeechEngineAdapter {
  speak: (text: string, options?: Speech.SpeechOptions) => void;
  stop: () => Promise<void>;
}

export interface SpeakOptions {
  onFinished?: () => void;
  allowBargeIn?: boolean;
}

export interface InterruptOptions {
  flushMic?: boolean;
}

const defaultSpeechAdapter: SpeechEngineAdapter = {
  speak: (text, options) => Speech.speak(text, options),
  stop: () => Speech.stop(),
};

export interface EchoGuardedSpeakerDeps {
  speech?: SpeechEngineAdapter;
  setMicMutedForTts: (muted: boolean) => void;
  onSpeakingChange?: (speaking: boolean) => void;
  onError?: (error: Error) => void;
  resumeBufferMs?: number;
  interruptBufferMs?: number;
}

export class EchoGuardedSpeaker {
  private readonly speech: SpeechEngineAdapter;
  private readonly deps: EchoGuardedSpeakerDeps;
  private readonly resumeBufferMs: number;
  private readonly interruptBufferMs: number;

  private muted = false;
  private speaking = false;
  private spokenText = "";
  private micMutedForSpeech = false;
  private generation = 0;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingOnFinished: (() => void) | null = null;
  private disposed = false;

  constructor(deps: EchoGuardedSpeakerDeps) {
    this.deps = deps;
    this.speech = deps.speech ?? defaultSpeechAdapter;
    this.resumeBufferMs = deps.resumeBufferMs ?? ECHO_RESUME_BUFFER_MS;
    this.interruptBufferMs = deps.interruptBufferMs ?? ECHO_INTERRUPT_BUFFER_MS;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  get currentSpokenText(): string {
    return this.spokenText;
  }

  async speak(text: string, options?: SpeakOptions): Promise<void> {
    const clean = text.trim();
    if (this.disposed) {
      return;
    }
    if (this.muted || !clean) {
      options?.onFinished?.();
      return;
    }

    const allowBargeIn = options?.allowBargeIn === true;
    this.clearResumeTimer();
    this.generation += 1;
    const activeGen = this.generation;
    this.pendingOnFinished = options?.onFinished ?? null;

    if (!allowBargeIn) {
      // Gate mic capture synchronously before stopping prior playback so no race window exists.
      this.micMutedForSpeech = true;
      this.deps.setMicMutedForTts(true);
    } else if (this.micMutedForSpeech) {
      this.micMutedForSpeech = false;
      this.deps.setMicMutedForTts(false);
    }

    await this.speech.stop();

    if (this.disposed || this.muted || activeGen !== this.generation) {
      return;
    }

    this.spokenText = clean;
    this.setSpeaking(true);
    const finishSpeech = () => {
      if (this.disposed || activeGen !== this.generation) {
        return;
      }
      this.spokenText = "";
      this.setSpeaking(false);
      if (this.micMutedForSpeech) {
        this.scheduleMicUnmute(activeGen, this.resumeBufferMs);
        return;
      }
      const cb = this.pendingOnFinished;
      this.pendingOnFinished = null;
      cb?.();
    };

    this.speech.speak(clean, {
      language: "en-US",
      onDone: finishSpeech,
      onStopped: finishSpeech,
      onError: finishSpeech,
    });
  }

  async interrupt(options?: InterruptOptions): Promise<void> {
    this.clearResumeTimer();
    this.generation += 1;
    const activeGen = this.generation;
    this.spokenText = "";
    this.setSpeaking(false);
    if (options?.flushMic && !this.micMutedForSpeech && !this.disposed) {
      this.micMutedForSpeech = true;
      this.deps.setMicMutedForTts(true);
    }
    await this.speech.stop();

    if (this.disposed || activeGen !== this.generation) {
      return;
    }
    if (this.micMutedForSpeech) {
      this.scheduleMicUnmute(activeGen, this.interruptBufferMs);
      return;
    }
    const cb = this.pendingOnFinished;
    this.pendingOnFinished = null;
    cb?.();
  }

  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted;
    if (muted && (this.speaking || this.micMutedForSpeech || this.resumeTimer !== null)) {
      await this.interrupt();
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.clearResumeTimer();
    this.generation += 1;
    this.pendingOnFinished = null;
    this.spokenText = "";
    if (this.micMutedForSpeech) {
      this.micMutedForSpeech = false;
      this.deps.setMicMutedForTts(false);
    }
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

  private scheduleMicUnmute(expectedGen: number, delayMs: number): void {
    if (!this.micMutedForSpeech || this.disposed) {
      return;
    }
    this.clearResumeTimer();
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (this.disposed || expectedGen !== this.generation) {
        return;
      }
      this.unmuteMicAndFinish();
    }, delayMs);
  }

  private unmuteMicAndFinish(): void {
    if (!this.micMutedForSpeech || this.disposed) {
      return;
    }
    this.micMutedForSpeech = false;
    try {
      this.deps.setMicMutedForTts(false);
    } catch (err) {
      this.deps.onError?.(err instanceof Error ? err : new Error("Could not unmute microphone."));
    }
    const cb = this.pendingOnFinished;
    this.pendingOnFinished = null;
    cb?.();
  }

  private clearResumeTimer(): void {
    if (this.resumeTimer !== null) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
  }
}
