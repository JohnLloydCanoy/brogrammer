import { PermissionsAndroid, Platform } from "react-native";
import AudioRecord, {
  type AudioPcmStreamModule,
  type AudioPcmSubscription,
} from "@fugood/react-native-audio-pcm-stream";
import { Asset } from "expo-asset";
import { initWhisper, type WhisperContext } from "whisper.rn";
import whisperModelAsset from "../../assets/models/ggml-tiny.en-q5_1.bin";
import { base64ToBytes, buildWavDataUri } from "./wav";

export const STT_SAMPLE_RATE = 16000;
export const STT_CHANNELS = 1;
export const STT_BITS_PER_SAMPLE = 16;
export const MAX_RECORDING_MS = 15000;

export interface SttTranscriptionResult {
  text: string;
  durationMs: number;
}

export interface WhisperLikeContext {
  transcribe(
    filePathOrBase64: string | number,
    options?: { language?: string },
  ): { promise: Promise<{ result: string }> };
  release(): Promise<void>;
}

export interface SttDependencies {
  audioStream?: AudioPcmStreamModule;
  resolveModelPath?: () => Promise<string | number>;
  initWhisperContext?: (filePath: string | number) => Promise<WhisperLikeContext>;
  requestMicPermission?: () => Promise<boolean>;
  now?: () => number;
}

async function defaultResolveModelPath(): Promise<string> {
  const asset = Asset.fromModule(whisperModelAsset);
  await asset.downloadAsync();
  const localUri = asset.localUri ?? asset.uri;
  if (!localUri) {
    throw new Error("Bundled Whisper model asset could not be resolved.");
  }
  return localUri;
}

async function defaultInitWhisper(filePath: string | number): Promise<WhisperContext> {
  return initWhisper({ filePath });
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
  private readonly initWhisperContext: (filePath: string | number) => Promise<WhisperLikeContext>;
  private readonly requestMicPermission: () => Promise<boolean>;
  private readonly now: () => number;

  private whisperCtx: WhisperLikeContext | null = null;
  private initPromise: Promise<WhisperLikeContext> | null = null;
  private subscription: AudioPcmSubscription | null = null;
  private chunks: Uint8Array[] = [];
  private recording = false;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: SttDependencies = {}) {
    this.audioStream = deps.audioStream ?? AudioRecord;
    this.resolveModelPath = deps.resolveModelPath ?? defaultResolveModelPath;
    this.initWhisperContext = deps.initWhisperContext ?? defaultInitWhisper;
    this.requestMicPermission = deps.requestMicPermission ?? defaultRequestMicPermission;
    this.now = deps.now ?? (() => Date.now());
  }

  async init(): Promise<void> {
    if (this.whisperCtx) {
      return;
    }
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const modelPath = await this.resolveModelPath();
        const ctx = await this.initWhisperContext(modelPath);
        this.whisperCtx = ctx;
        return ctx;
      })();
    }
    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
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
    this.audioStream.init({
      sampleRate: STT_SAMPLE_RATE,
      channels: STT_CHANNELS,
      bitsPerSample: STT_BITS_PER_SAMPLE,
      audioSource: 6,
      bufferSize: 4096,
    });
    this.subscription = this.audioStream.on("data", (base64Chunk: string) => {
      if (base64Chunk) {
        this.chunks.push(base64ToBytes(base64Chunk));
      }
    });
    this.audioStream.start();
    this.recording = true;

    this.maxTimer = setTimeout(() => {
      if (this.recording && onAutoStop) {
        onAutoStop();
      }
    }, MAX_RECORDING_MS);
  }

  async stopAndTranscribe(): Promise<SttTranscriptionResult> {
    if (!this.recording) {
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

    const startMs = this.now();
    const wavDataUri = buildWavDataUri(
      capturedChunks,
      STT_SAMPLE_RATE,
      STT_CHANNELS,
      STT_BITS_PER_SAMPLE,
    );
    const { promise } = this.whisperCtx.transcribe(wavDataUri, { language: "en" });
    const result = await promise;
    const text = result.result.replace(/\s+/g, " ").trim();
    return { text, durationMs: Math.max(0, this.now() - startMs) };
  }

  cancelRecording(): void {
    if (!this.recording) {
      return;
    }
    this.stopCapture();
    this.chunks = [];
  }

  async release(): Promise<void> {
    this.cancelRecording();
    if (this.whisperCtx) {
      await this.whisperCtx.release();
      this.whisperCtx = null;
      this.initPromise = null;
    }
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
