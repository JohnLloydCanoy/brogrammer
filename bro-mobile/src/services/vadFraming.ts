export const PCM_SAMPLE_RATE = 16000;
export const PCM_BYTES_PER_SAMPLE = 2;
export const PCM_BYTES_PER_MS = (PCM_SAMPLE_RATE * PCM_BYTES_PER_SAMPLE) / 1000;
export const PRE_SPEECH_BUFFER_MS = 500;
export const SILENCE_END_MS = 1200;
export const MAX_UTTERANCE_MS = 15000;
export const MIN_UTTERANCE_MS = 250;
export const DEFAULT_RMS_THRESHOLD = 0.015;

export interface UtteranceCandidate {
  pcm16Buffer: ArrayBuffer;
  durationMs: number;
  reason: "silence" | "max_duration" | "manual";
}

export interface FramingOptions {
  preSpeechMs?: number;
  silenceEndMs?: number;
  maxUtteranceMs?: number;
  minUtteranceMs?: number;
  rmsThreshold?: number;
}

export function computePcm16Rms(chunk: Uint8Array): number {
  const sampleCount = Math.floor(chunk.length / PCM_BYTES_PER_SAMPLE);
  if (sampleCount === 0) {
    return 0;
  }
  const view = new DataView(chunk.buffer, chunk.byteOffset, sampleCount * PCM_BYTES_PER_SAMPLE);
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const normalized = view.getInt16(i * PCM_BYTES_PER_SAMPLE, true) / 32768;
    sumSquares += normalized * normalized;
  }
  return Math.sqrt(sumSquares / sampleCount);
}

export function concatPcmChunksToArrayBuffer(chunks: readonly Uint8Array[]): ArrayBuffer {
  const totalBytes = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const buffer = new ArrayBuffer(totalBytes);
  const out = new Uint8Array(buffer);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return buffer;
}

export class PcmRingBuffer {
  readonly maxBytes: number;
  private chunks: Uint8Array[] = [];
  private totalBytes = 0;

  constructor(maxBytes: number = PRE_SPEECH_BUFFER_MS * PCM_BYTES_PER_MS) {
    this.maxBytes = Math.max(0, maxBytes);
  }

  get byteLength(): number {
    return this.totalBytes;
  }

  push(chunk: Uint8Array): void {
    if (chunk.length === 0 || this.maxBytes === 0) {
      return;
    }
    if (chunk.length >= this.maxBytes) {
      this.chunks = [chunk.slice(chunk.length - this.maxBytes)];
      this.totalBytes = this.maxBytes;
      return;
    }
    this.chunks.push(chunk);
    this.totalBytes += chunk.length;
    while (this.totalBytes > this.maxBytes && this.chunks.length > 0) {
      const overflow = this.totalBytes - this.maxBytes;
      const head = this.chunks[0];
      if (head.length <= overflow) {
        this.chunks.shift();
        this.totalBytes -= head.length;
      } else {
        this.chunks[0] = head.slice(overflow);
        this.totalBytes -= overflow;
      }
    }
  }

  snapshot(): Uint8Array[] {
    return [...this.chunks];
  }

  clear(): void {
    this.chunks = [];
    this.totalBytes = 0;
  }
}

export class HybridUtteranceFramer {
  private readonly silenceEndMs: number;
  private readonly maxUtteranceMs: number;
  private readonly minUtteranceMs: number;
  private readonly rmsThreshold: number;
  private readonly ringBuffer: PcmRingBuffer;

  private activeChunks: Uint8Array[] = [];
  private speaking = false;
  private activeDurationMs = 0;
  private activeSpeechMs = 0;
  private trailingSilenceMs = 0;

  constructor(options: FramingOptions = {}) {
    const preSpeechMs = options.preSpeechMs ?? PRE_SPEECH_BUFFER_MS;
    this.silenceEndMs = options.silenceEndMs ?? SILENCE_END_MS;
    this.maxUtteranceMs = options.maxUtteranceMs ?? MAX_UTTERANCE_MS;
    this.minUtteranceMs = options.minUtteranceMs ?? MIN_UTTERANCE_MS;
    this.rmsThreshold = options.rmsThreshold ?? DEFAULT_RMS_THRESHOLD;
    this.ringBuffer = new PcmRingBuffer(preSpeechMs * PCM_BYTES_PER_MS);
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  get currentUtteranceMs(): number {
    return this.activeDurationMs;
  }

  pushChunk(chunk: Uint8Array): UtteranceCandidate | null {
    if (chunk.length === 0) {
      return null;
    }
    const chunkMs = chunk.length / PCM_BYTES_PER_MS;
    const isSpeech = computePcm16Rms(chunk) >= this.rmsThreshold;

    if (!this.speaking) {
      if (!isSpeech) {
        this.ringBuffer.push(chunk);
        return null;
      }
      const preChunks = this.ringBuffer.snapshot();
      const preBytes = this.ringBuffer.byteLength;
      this.ringBuffer.clear();
      this.speaking = true;
      this.activeChunks = [...preChunks, chunk];
      this.activeDurationMs = preBytes / PCM_BYTES_PER_MS + chunkMs;
      this.activeSpeechMs = chunkMs;
      this.trailingSilenceMs = 0;
      if (this.activeDurationMs >= this.maxUtteranceMs) {
        return this.finalize("max_duration");
      }
      return null;
    }

    this.activeChunks.push(chunk);
    this.activeDurationMs += chunkMs;
    if (isSpeech) {
      this.activeSpeechMs += chunkMs;
      this.trailingSilenceMs = 0;
    } else {
      this.trailingSilenceMs += chunkMs;
    }

    if (this.activeDurationMs >= this.maxUtteranceMs) {
      return this.finalize("max_duration");
    }
    if (this.trailingSilenceMs >= this.silenceEndMs) {
      return this.finalize("silence");
    }
    return null;
  }

  flush(): UtteranceCandidate | null {
    if (!this.speaking) {
      return null;
    }
    return this.finalize("manual");
  }

  reset(): void {
    this.ringBuffer.clear();
    this.activeChunks = [];
    this.speaking = false;
    this.activeDurationMs = 0;
    this.activeSpeechMs = 0;
    this.trailingSilenceMs = 0;
  }

  private finalize(reason: UtteranceCandidate["reason"]): UtteranceCandidate | null {
    const chunks = this.activeChunks;
    const durationMs = Math.round(this.activeDurationMs);
    const speechMs = this.activeSpeechMs;
    this.activeChunks = [];
    this.speaking = false;
    this.activeDurationMs = 0;
    this.activeSpeechMs = 0;
    this.trailingSilenceMs = 0;

    if (speechMs < this.minUtteranceMs) {
      return null;
    }
    return {
      pcm16Buffer: concatPcmChunksToArrayBuffer(chunks),
      durationMs,
      reason,
    };
  }
}
