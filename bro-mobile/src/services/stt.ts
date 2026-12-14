import { NativeModules, PermissionsAndroid, Platform, TurboModuleRegistry } from "react-native";
import type {
  AudioPcmInitOptions,
  AudioPcmStreamModule,
  AudioPcmSubscription,
} from "@fugood/react-native-audio-pcm-stream";
import { Asset } from "expo-asset";
import type {
  VadOptions,
  VadSegment,
  WhisperContext,
  WhisperVadContext,
} from "whisper.rn";
import whisperModelAsset from "../../assets/models/ggml-tiny.en-q5_1.bin";
import sileroVadModelAsset from "../../assets/models/ggml-silero-v6.2.0.bin";
import {
  HybridUtteranceFramer,
  MAX_UTTERANCE_MS,
  PCM_SAMPLE_RATE,
  concatPcmChunksToArrayBuffer,
  type FramingOptions,
  type UtteranceCandidate,
} from "./vadFraming";
import { base64ToBytes } from "./wav";

export const STT_SAMPLE_RATE = PCM_SAMPLE_RATE;
export const STT_CHANNELS = 1;
export const STT_BITS_PER_SAMPLE = 16;
export const MAX_RECORDING_MS = MAX_UTTERANCE_MS;
export const OFFLINE_STT_UNAVAILABLE_MESSAGE =
  "Offline voice is unavailable in Expo Go. Use a Development Build APK for voice, or type commands below.";

export interface NativeSttRuntime {
  nativeModules?: Record<string, unknown>;
  turboModuleRegistry?: { get?: (name: string) => unknown };
}

interface AudioPcmRequiredModule {
  default?: AudioPcmStreamModule;
}

interface WhisperRequiredModule {
  initWhisper: (options: { filePath: string | number }) => Promise<WhisperContext>;
  initWhisperVad: (options: { filePath: string | number }) => Promise<WhisperVadContext>;
}

/** Return true when both RNWhisper and RNLiveAudioStream native modules are linked. */
export function isNativeSttAvailable(runtime?: NativeSttRuntime): boolean {
  const mods = runtime?.nativeModules ?? (NativeModules as Record<string, unknown> | undefined);
  const turbo = runtime?.turboModuleRegistry ?? TurboModuleRegistry;
  const hasAudio = Boolean(mods?.RNLiveAudioStream);
  const hasWhisper = Boolean(turbo?.get?.("RNWhisper") ?? mods?.RNWhisper);
  return hasAudio && hasWhisper;
}

export interface SttTranscriptionResult {
  text: string;
  durationMs: number;
}

export interface WhisperLikeContext {
  transcribeData(
    data: string | ArrayBuffer,
    options?: { language?: string; prompt?: string },
  ): { promise: Promise<{ result: string }> };
  release(): Promise<void>;
}

export interface WhisperVadLikeContext {
  detectSpeechData(
    audioData: string | ArrayBuffer,
    options?: VadOptions,
  ): Promise<VadSegment[]>;
  release(): Promise<void>;
}

export interface ContinuousSttCallbacks {
  onUtterance: (result: SttTranscriptionResult) => void;
  onSpeechStateChange?: (speaking: boolean) => void;
  onTranscribingChange?: (transcribing: boolean) => void;
  onNoiseDropped?: (durationMs: number) => void;
  onError?: (error: Error) => void;
}

export interface SttDependencies {
  audioStream?: AudioPcmStreamModule;
  resolveModelPath?: () => Promise<string | number>;
  resolveVadModelPath?: () => Promise<string | number>;
  initWhisperContext?: (filePath: string | number) => Promise<WhisperLikeContext>;
  initVadContext?: (filePath: string | number) => Promise<WhisperVadLikeContext>;
  requestMicPermission?: () => Promise<boolean>;
  vadOptions?: VadOptions;
  framingOptions?: FramingOptions;
  getPrompt?: () => string;
  now?: () => number;
}

function normalizePromptComparison(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,!?;:'"()-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isWhisperPromptEcho(rawText: string, rawPrompt: string): boolean {
  const normText = normalizePromptComparison(rawText);
  const normPrompt = normalizePromptComparison(rawPrompt);
  if (!normText || !normPrompt) {
    return false;
  }
  if (normText === normPrompt) {
    return true;
  }
  if (!normPrompt.includes(normText)) {
    return false;
  }
  const sentenceParts = rawPrompt
    .split(/[.;!?]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const rawClauses =
    sentenceParts.length > 1
      ? sentenceParts
      : rawPrompt.split(/,+/).map((part) => part.trim()).filter(Boolean);
  const clauses = rawClauses.map(normalizePromptComparison).filter(Boolean);
  const matchedClauses = new Set(clauses.filter((clause) => normText.includes(clause)));
  return matchedClauses.size >= 2;
}

async function resolveBundledAssetPath(assetModule: number, label: string): Promise<string> {
  const asset = Asset.fromModule(assetModule);
  await asset.downloadAsync();
  const localUri = asset.localUri ?? asset.uri;
  if (!localUri) {
    throw new Error(`Bundled ${label} asset could not be resolved.`);
  }
  return localUri;
}

function defaultResolveModelPath(): Promise<string> {
  return resolveBundledAssetPath(whisperModelAsset, "Whisper model");
}

function defaultResolveVadModelPath(): Promise<string> {
  return resolveBundledAssetPath(sileroVadModelAsset, "Silero VAD model");
}

function loadDefaultAudioStream(): AudioPcmStreamModule {
  if (!isNativeSttAvailable()) {
    throw new Error(OFFLINE_STT_UNAVAILABLE_MESSAGE);
  }
  const mod = require("@fugood/react-native-audio-pcm-stream") as
    | AudioPcmRequiredModule
    | AudioPcmStreamModule;
  const resolved = "default" in mod && mod.default ? mod.default : (mod as AudioPcmStreamModule);
  return resolved;
}

const defaultAudioStream: AudioPcmStreamModule = {
  init: (options: AudioPcmInitOptions) => loadDefaultAudioStream().init(options),
  start: () => loadDefaultAudioStream().start(),
  stop: () => loadDefaultAudioStream().stop(),
  on: (event: "data", callback: (base64Chunk: string) => void) =>
    loadDefaultAudioStream().on(event, callback),
};

function defaultInitWhisper(filePath: string | number): Promise<WhisperContext> {
  if (!isNativeSttAvailable()) {
    return Promise.reject(new Error(OFFLINE_STT_UNAVAILABLE_MESSAGE));
  }
  const mod = require("whisper.rn") as WhisperRequiredModule;
  return mod.initWhisper({ filePath });
}

function defaultInitWhisperVad(filePath: string | number): Promise<WhisperVadContext> {
  if (!isNativeSttAvailable()) {
    return Promise.reject(new Error(OFFLINE_STT_UNAVAILABLE_MESSAGE));
  }
  const mod = require("whisper.rn") as WhisperRequiredModule;
  return mod.initWhisperVad({ filePath });
}

async function defaultRequestMicPermission(): Promise<boolean> {
  if (Platform.OS !== "android") {
    return true;
  }
  const granted = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: "Microphone Permission",
      message: "Brogrammer needs microphone access for offline voice-to-text commands.",
      buttonPositive: "Allow",
      buttonNegative: "Deny",
    },
  );
  return granted === PermissionsAndroid.RESULTS.GRANTED;
}

export class OfflineSttEngine {
  private readonly audioStream: AudioPcmStreamModule;
  private readonly resolveModelPath: () => Promise<string | number>;
  private readonly resolveVadModelPath: () => Promise<string | number>;
  private readonly initWhisperContext: (filePath: string | number) => Promise<WhisperLikeContext>;
  private readonly initVadContext: (filePath: string | number) => Promise<WhisperVadLikeContext>;
  private readonly requestMicPermission: () => Promise<boolean>;
  private readonly vadOptions?: VadOptions;
  private readonly framer: HybridUtteranceFramer;
  private readonly getPrompt?: () => string;
  private readonly now: () => number;

  private whisperCtx: WhisperLikeContext | null = null;
  private vadCtx: WhisperVadLikeContext | null = null;
  private initPromise: Promise<void> | null = null;
  private subscription: AudioPcmSubscription | null = null;
  private chunks: Uint8Array[] = [];
  private recording = false;
  private continuous = false;
  private continuousCallbacks: ContinuousSttCallbacks | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private transcriptionQueue: Promise<SttTranscriptionResult | null> = Promise.resolve(null);
  private ttsMuted = false;
  private muteEpoch = 0;

  constructor(deps: SttDependencies = {}) {
    this.audioStream = deps.audioStream ?? defaultAudioStream;
    this.resolveModelPath = deps.resolveModelPath ?? defaultResolveModelPath;
    this.resolveVadModelPath = deps.resolveVadModelPath ?? defaultResolveVadModelPath;
    this.initWhisperContext = deps.initWhisperContext ?? defaultInitWhisper;
    this.initVadContext = deps.initVadContext ?? defaultInitWhisperVad;
    this.requestMicPermission = deps.requestMicPermission ?? defaultRequestMicPermission;
    this.vadOptions = deps.vadOptions;
    this.framer = new HybridUtteranceFramer(deps.framingOptions);
    this.getPrompt = deps.getPrompt;
    this.now = deps.now ?? (() => Date.now());
  }

  get isMutedForTts(): boolean {
    return this.ttsMuted;
  }

  setMutedForTts(muted: boolean): void {
    if (muted) {
      this.ttsMuted = true;
      this.muteEpoch += 1;
      const wasSpeaking = this.framer.isSpeaking;
      this.framer.reset();
      if (wasSpeaking) {
        this.continuousCallbacks?.onSpeechStateChange?.(false);
      }
      return;
    }
    this.ttsMuted = false;
  }

  async init(): Promise<void> {
    if (this.whisperCtx && this.vadCtx) {
      return;
    }
    if (this.initWhisperContext === defaultInitWhisper && !isNativeSttAvailable()) {
      throw new Error(OFFLINE_STT_UNAVAILABLE_MESSAGE);
    }
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const [modelPath, vadPath] = await Promise.all([
          this.resolveModelPath(),
          this.resolveVadModelPath(),
        ]);
        const whisper = await this.initWhisperContext(modelPath);
        try {
          const vad = await this.initVadContext(vadPath);
          this.whisperCtx = whisper;
          this.vadCtx = vad;
        } catch (err) {
          await whisper.release();
          throw err;
        }
      })();
    }
    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  private async startPcmCapture(onChunk: (bytes: Uint8Array) => void): Promise<void> {
    await this.audioStream.init({
      sampleRate: STT_SAMPLE_RATE,
      channels: STT_CHANNELS,
      bitsPerSample: STT_BITS_PER_SAMPLE,
      audioSource: 6,
      bufferSize: 4096,
    });
    this.subscription = this.audioStream.on("data", (base64Chunk: string) => {
      if (base64Chunk) {
        onChunk(base64ToBytes(base64Chunk));
      }
    });
    this.audioStream.start();
  }

  async startRecording(onAutoStop?: () => void): Promise<void> {
    if (this.recording) {
      return;
    }
    const allowed = await this.requestMicPermission();
    if (!allowed) {
      throw new Error("Microphone permission denied.");
    }
    await this.init();

    this.chunks = [];
    this.continuous = false;
    await this.startPcmCapture((bytes) => {
      this.chunks.push(bytes);
    });
    this.recording = true;

    this.maxTimer = setTimeout(() => {
      if (this.recording && onAutoStop) {
        onAutoStop();
      }
    }, MAX_RECORDING_MS);
  }

  async stopAndTranscribe(): Promise<SttTranscriptionResult> {
    if (!this.recording || this.continuous) {
      throw new Error("No active recording to transcribe.");
    }
    this.stopCapture();

    if (!this.whisperCtx) {
      throw new Error("Whisper context is not initialized.");
    }
    const capturedChunks = this.chunks;
    this.chunks = [];

    const totalBytes = capturedChunks.reduce((sum, c) => sum + c.length, 0);
    if (totalBytes === 0) {
      return { text: "", durationMs: 0 };
    }

    const pcm16Buffer = concatPcmChunksToArrayBuffer(capturedChunks);
    const result = await this.enqueueWork(() => this.transcribePcmBuffer(pcm16Buffer));
    return result ?? { text: "", durationMs: 0 };
  }

  async startContinuous(callbacks: ContinuousSttCallbacks): Promise<void> {
    if (this.recording) {
      return;
    }
    const allowed = await this.requestMicPermission();
    if (!allowed) {
      throw new Error("Microphone permission denied.");
    }
    await this.init();

    this.continuousCallbacks = callbacks;
    this.continuous = true;
    this.framer.reset();

    await this.startPcmCapture((bytes) => {
      if (this.ttsMuted) {
        return;
      }
      const wasSpeaking = this.framer.isSpeaking;
      const candidate = this.framer.pushChunk(bytes);
      const nowSpeaking = this.framer.isSpeaking;
      if (wasSpeaking !== nowSpeaking) {
        this.continuousCallbacks?.onSpeechStateChange?.(nowSpeaking);
      }
      if (candidate) {
        this.enqueueCandidate(candidate, callbacks);
      }
    });
    this.recording = true;
  }

  pauseContinuous(): void {
    if (!this.recording || !this.continuous) {
      return;
    }
    this.muteEpoch += 1;
    const wasSpeaking = this.framer.isSpeaking;
    this.stopCapture();
    this.framer.reset();
    if (wasSpeaking) {
      this.continuousCallbacks?.onSpeechStateChange?.(false);
    }
  }

  async resumeContinuous(): Promise<void> {
    if (this.recording) {
      return;
    }
    if (!this.continuousCallbacks) {
      throw new Error("No continuous listening session to resume.");
    }
    await this.startContinuous(this.continuousCallbacks);
  }

  async stopContinuous(): Promise<SttTranscriptionResult | null> {
    if (!this.continuous && !this.recording) {
      return null;
    }
    const callbacks = this.continuousCallbacks;
    this.stopCapture();
    const trailing = this.framer.flush();
    this.framer.reset();
    callbacks?.onSpeechStateChange?.(false);
    if (trailing && callbacks) {
      this.enqueueCandidate(trailing, callbacks);
    }
    const lastResult = await this.transcriptionQueue;
    this.continuous = false;
    this.continuousCallbacks = null;
    return lastResult;
  }

  cancelRecording(): void {
    this.muteEpoch += 1;
    if (!this.recording) {
      this.chunks = [];
      this.framer.reset();
      this.continuous = false;
      return;
    }
    this.stopCapture();
    this.chunks = [];
    this.framer.reset();
    this.continuous = false;
    this.continuousCallbacks = null;
  }

  async release(): Promise<void> {
    this.cancelRecording();
    this.ttsMuted = false;
    await this.transcriptionQueue;
    if (this.whisperCtx) {
      await this.whisperCtx.release();
      this.whisperCtx = null;
    }
    if (this.vadCtx) {
      await this.vadCtx.release();
      this.vadCtx = null;
    }
    this.initPromise = null;
  }

  private enqueueWork(
    task: () => Promise<SttTranscriptionResult | null>,
  ): Promise<SttTranscriptionResult | null> {
    const next = this.transcriptionQueue.then(task, task);
    this.transcriptionQueue = next;
    return next;
  }

  private enqueueCandidate(
    candidate: UtteranceCandidate,
    callbacks: ContinuousSttCallbacks,
  ): void {
    const capturedEpoch = this.muteEpoch;
    const isSuppressed = (): boolean => this.ttsMuted || capturedEpoch !== this.muteEpoch;

    void this.enqueueWork(async () => {
      if (isSuppressed()) {
        return null;
      }
      try {
        if (!this.vadCtx || !this.whisperCtx) {
          throw new Error("Whisper or VAD context is not initialized.");
        }
        const segments = await this.vadCtx.detectSpeechData(
          candidate.pcm16Buffer,
          this.vadOptions,
        );
        if (isSuppressed()) {
          return null;
        }
        if (segments.length === 0) {
          callbacks.onNoiseDropped?.(candidate.durationMs);
          return null;
        }
        callbacks.onTranscribingChange?.(true);
        try {
          const res = await this.transcribePcmBuffer(candidate.pcm16Buffer);
          if (isSuppressed()) {
            return null;
          }
          if (res.text) {
            callbacks.onUtterance(res);
          }
          return res;
        } finally {
          callbacks.onTranscribingChange?.(false);
        }
      } catch (err) {
        if (isSuppressed()) {
          return null;
        }
        const error = err instanceof Error ? err : new Error("Offline transcription failed.");
        callbacks.onError?.(error);
        return null;
      }
    });
  }

  private async transcribePcmBuffer(pcm16Buffer: ArrayBuffer): Promise<SttTranscriptionResult> {
    if (!this.whisperCtx) {
      throw new Error("Whisper context is not initialized.");
    }
    const startMs = this.now();
    const prompt = this.getPrompt?.().trim() ?? "";
    const options = prompt ? { language: "en", prompt } : { language: "en" };
    // whisper.rn@0.7.4 JSI decodes ArrayBuffer via decodePcm16 (int16 little-endian PCM).
    const { promise } = this.whisperCtx.transcribeData(pcm16Buffer, options);
    const result = await promise;
    const rawText = result.result.replace(/\s+/g, " ").trim();
    const text = prompt && isWhisperPromptEcho(rawText, prompt) ? "" : rawText;
    return { text, durationMs: Math.max(0, this.now() - startMs) };
  }

  private stopCapture(): void {
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    this.recording = false;
    this.audioStream.stop();
    if (this.subscription) {
      this.subscription.remove();
      this.subscription = null;
    }
  }
}
