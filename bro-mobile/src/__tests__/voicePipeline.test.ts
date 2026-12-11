jest.mock("react-native", () => ({
  Platform: { OS: "android" },
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: "android.permission.RECORD_AUDIO" },
    RESULTS: { GRANTED: "granted" },
    request: jest.fn(),
  },
}));
jest.mock("expo-asset", () => ({
  Asset: { fromModule: jest.fn() },
}));
jest.mock("whisper.rn", () => ({
  initWhisper: jest.fn(),
  initWhisperVad: jest.fn(),
}));
jest.mock("@fugood/react-native-audio-pcm-stream", () => ({
  __esModule: true,
  default: { init: jest.fn(), start: jest.fn(), stop: jest.fn(), on: jest.fn() },
}));
jest.mock("expo-keep-awake");
jest.mock("../../assets/models/ggml-tiny.en-q5_1.bin", () => 1, { virtual: true });
jest.mock("../../assets/models/ggml-silero-v6.2.0.bin", () => 2, { virtual: true });

import type { AudioPcmStreamModule } from "@fugood/react-native-audio-pcm-stream";
import {
  OfflineSttEngine,
  type SttTranscriptionResult,
  type WhisperLikeContext,
  type WhisperVadLikeContext,
} from "../services/stt";
import {
  HybridUtteranceFramer,
  PCM_BYTES_PER_MS,
  PcmRingBuffer,
  PRE_SPEECH_BUFFER_MS,
  computePcm16Rms,
} from "../services/vadFraming";
import {
  VOICE_KEEP_AWAKE_TAG,
  VoiceSessionController,
  type KeepAwakeAdapter,
  type RecorderStatus,
} from "../services/voiceLifecycle";
import { bytesToBase64 } from "../services/wav";

function makePcmChunk(durationMs: number, amplitudeInt16: number, markerByte?: number): Uint8Array {
  const bytes = new Uint8Array(Math.round(durationMs * PCM_BYTES_PER_MS));
  const view = new DataView(bytes.buffer);
  const sampleCount = bytes.length / 2;
  for (let i = 0; i < sampleCount; i += 1) {
    view.setInt16(i * 2, amplitudeInt16, true);
  }
  if (markerByte !== undefined && bytes.length >= 2) {
    bytes[0] = markerByte;
    bytes[1] = 0;
  }
  return bytes;
}

describe("0.5s ring buffer and RMS utterance framing", () => {
  it("retains trailing 500ms pre-speech audio without clipping opening syllables", () => {
    const ring = new PcmRingBuffer();
    expect(ring.maxBytes).toBe(PRE_SPEECH_BUFFER_MS * PCM_BYTES_PER_MS);

    // Push 700ms of quiet audio in 100ms increments; only last 500ms must remain.
    for (let i = 1; i <= 7; i += 1) {
      ring.push(makePcmChunk(100, 0, i));
    }
    expect(ring.byteLength).toBe(16000);
    const snap = ring.snapshot();
    expect(snap).toHaveLength(5);
    expect(snap[0][0]).toBe(3);
    expect(snap[4][0]).toBe(7);
  });

  it("frames speech by 1.2s silence, enforces 15s max cap, emits 128ms words, and drops <120ms clicks", () => {
    const framer = new HybridUtteranceFramer();
    expect(computePcm16Rms(makePcmChunk(100, 0))).toBe(0);
    expect(computePcm16Rms(makePcmChunk(100, 4000))).toBeGreaterThan(0.1);

    // Short 100ms click (<120ms) followed by 1.2s silence must be dropped.
    expect(framer.pushChunk(makePcmChunk(100, 3500))).toBeNull();
    for (let i = 0; i < 6; i += 1) {
      const res = framer.pushChunk(makePcmChunk(200, 0));
      expect(res).toBeNull();
    }
    expect(framer.isSpeaking).toBe(false);

    // Crisp 1-word utterance (128ms = 1 AudioRecord chunk >= 120ms) must emit after 1.2s silence.
    expect(framer.pushChunk(makePcmChunk(128, 3500))).toBeNull();
    expect(framer.isSpeaking).toBe(true);
    let shortEmitted = null;
    for (let i = 0; i < 6; i += 1) {
      shortEmitted = framer.pushChunk(makePcmChunk(200, 0));
    }
    expect(shortEmitted).not.toBeNull();
    expect(shortEmitted?.reason).toBe("silence");

    // Valid speech: 200ms pre-speech + 400ms speech + 1200ms silence -> emits ~1800ms.
    framer.pushChunk(makePcmChunk(200, 10));
    expect(framer.pushChunk(makePcmChunk(400, 4000))).toBeNull();
    expect(framer.isSpeaking).toBe(true);

    let emitted = null;
    for (let i = 0; i < 6; i += 1) {
      emitted = framer.pushChunk(makePcmChunk(200, 10));
    }
    expect(emitted).not.toBeNull();
    expect(emitted?.reason).toBe("silence");
    expect(emitted?.durationMs).toBe(1800);
    expect(emitted?.pcm16Buffer.byteLength).toBe(1800 * PCM_BYTES_PER_MS);

    // Continuous speech hits 15s cap and finalizes with max_duration.
    let capped = null;
    for (let i = 0; i < 15; i += 1) {
      capped = framer.pushChunk(makePcmChunk(1000, 4000));
    }
    expect(capped).not.toBeNull();
    expect(capped?.reason).toBe("max_duration");
    expect(capped?.durationMs).toBe(15000);
  });
});

describe("Hybrid VAD continuous STT pipeline", () => {
  it("drops non-speech noise via Silero VAD and serializes transcribeData(ArrayBuffer)", async () => {
    const listener: { onData: ((chunk: string) => void) | null } = { onData: null };
    const fakeAudio: AudioPcmStreamModule = {
      init: jest.fn(async () => {}),
      start: jest.fn(),
      stop: jest.fn(),
      on: (_event, cb) => {
        listener.onData = cb;
        return { remove: jest.fn() };
      },
    };

    let inFlight = 0;
    let maxInFlight = 0;
    const transcribeCalls: ArrayBuffer[] = [];
    const fakeWhisper: WhisperLikeContext = {
      transcribeData: jest.fn((buf: string | ArrayBuffer) => {
        transcribeCalls.push(buf as ArrayBuffer);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        return {
          promise: new Promise((resolve) => {
            setTimeout(() => {
              inFlight -= 1;
              resolve({ result: `utterance-${transcribeCalls.length}` });
            }, 5);
          }),
        };
      }),
      release: jest.fn(async () => {}),
    };

    const detectSpeechMock = jest
      .fn()
      .mockResolvedValueOnce([]) // 1st candidate is non-speech noise -> skip Whisper
      .mockResolvedValueOnce([{ t0: 0, t1: 40 }]) // 2nd candidate has speech
      .mockResolvedValueOnce([{ t0: 0, t1: 50 }]); // 3rd candidate has speech

    const fakeVad: WhisperVadLikeContext = {
      detectSpeechData: detectSpeechMock,
      release: jest.fn(async () => {}),
    };

    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: async () => "whisper.bin",
      resolveVadModelPath: async () => "silero.bin",
      initWhisperContext: async () => fakeWhisper,
      initVadContext: async () => fakeVad,
      requestMicPermission: async () => true,
      framingOptions: {
        preSpeechMs: 100,
        silenceEndMs: 200,
        minUtteranceMs: 100,
        maxUtteranceMs: 5000,
      },
    });

    const utterances: SttTranscriptionResult[] = [];
    const droppedDurations: number[] = [];

    await engine.startContinuous({
      onUtterance: (res) => utterances.push(res),
      onNoiseDropped: (ms) => droppedDurations.push(ms),
    });

    // Emit 3 loud bursts each followed by 200ms silence.
    for (let burst = 0; burst < 3; burst += 1) {
      listener.onData?.(bytesToBase64(makePcmChunk(150, 4500)));
      listener.onData?.(bytesToBase64(makePcmChunk(200, 0)));
    }

    await engine.stopContinuous();
    expect(detectSpeechMock).toHaveBeenCalledTimes(3);
    expect(droppedDurations).toHaveLength(1);
    expect(transcribeCalls).toHaveLength(2);
    expect(transcribeCalls.every((buf) => buf instanceof ArrayBuffer)).toBe(true);
    expect(maxInFlight).toBe(1);
    expect(utterances.map((u) => u.text)).toEqual(["utterance-1", "utterance-2"]);

    await engine.release();
  });

  it("suppresses PCM & stale queued candidates via muteEpoch without stopping AudioRecord, and drops queued candidates on pause", async () => {
    const listener: { onData: ((chunk: string) => void) | null } = { onData: null };
    const stopAudioMock = jest.fn();
    const fakeAudio: AudioPcmStreamModule = {
      init: jest.fn(async () => {}),
      start: jest.fn(),
      stop: stopAudioMock,
      on: (_event, cb) => {
        listener.onData = cb;
        return { remove: jest.fn() };
      },
    };

    const firstWhisper: { resolve: ((val: { result: string }) => void) | null } = { resolve: null };
    let callCount = 0;
    const fakeWhisper: WhisperLikeContext = {
      transcribeData: jest.fn(() => {
        callCount += 1;
        if (callCount === 1) {
          return {
            promise: new Promise<{ result: string }>((resolve) => {
              firstWhisper.resolve = resolve;
            }),
          };
        }
        return { promise: Promise.resolve({ result: "fresh utterance" }) };
      }),
      release: jest.fn(async () => {}),
    };

    const detectSpeechMock = jest.fn(async () => [{ t0: 0, t1: 50 }]);
    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: async () => "whisper.bin",
      resolveVadModelPath: async () => "silero.bin",
      initWhisperContext: async () => fakeWhisper,
      initVadContext: async () => ({
        detectSpeechData: detectSpeechMock,
        release: jest.fn(async () => {}),
      }),
      requestMicPermission: async () => true,
      framingOptions: {
        preSpeechMs: 100,
        silenceEndMs: 200,
        minUtteranceMs: 100,
        maxUtteranceMs: 5000,
      },
    });

    const utterances: string[] = [];
    const speechStates: boolean[] = [];
    const transcribingStates: boolean[] = [];

    await engine.startContinuous({
      onUtterance: (res) => utterances.push(res.text),
      onSpeechStateChange: (s) => speechStates.push(s),
      onTranscribingChange: (t) => transcribingStates.push(t),
    });

    // Queue utterance #1 (whisper holds it mid-decode), plus start speaking #2.
    listener.onData?.(bytesToBase64(makePcmChunk(150, 4500)));
    listener.onData?.(bytesToBase64(makePcmChunk(200, 0)));
    listener.onData?.(bytesToBase64(makePcmChunk(150, 4500)));
    await new Promise((r) => setTimeout(r, 10));
    expect(transcribingStates).toEqual([true]);

    // Muting for TTS resets active speech without calling audioStream.stop() and drops #1 on resolve.
    engine.setMutedForTts(true);
    expect(engine.isMutedForTts).toBe(true);
    expect(stopAudioMock).not.toHaveBeenCalled();
    expect(speechStates[speechStates.length - 1]).toBe(false);

    // PCM chunks arriving while muted (e.g. TTS echo) must be dropped completely.
    listener.onData?.(bytesToBase64(makePcmChunk(150, 4500)));
    listener.onData?.(bytesToBase64(makePcmChunk(200, 0)));

    firstWhisper.resolve?.({ result: "stale echo" });
    await new Promise((r) => setTimeout(r, 10));
    expect(utterances).toEqual([]);
    expect(transcribingStates).toEqual([true, false]);

    // Unmute -> clean speech emits normally.
    engine.setMutedForTts(false);
    listener.onData?.(bytesToBase64(makePcmChunk(150, 4500)));
    listener.onData?.(bytesToBase64(makePcmChunk(200, 0)));
    await new Promise((r) => setTimeout(r, 20));
    expect(utterances).toEqual(["fresh utterance"]);

    // Queued candidate before pauseContinuous() must be dropped by muteEpoch.
    detectSpeechMock.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve([{ t0: 0, t1: 50 }]), 20)),
    );
    listener.onData?.(bytesToBase64(makePcmChunk(150, 4500)));
    listener.onData?.(bytesToBase64(makePcmChunk(200, 0)));
    engine.pauseContinuous();
    await new Promise((r) => setTimeout(r, 35));
    expect(utterances).toEqual(["fresh utterance"]);

    await engine.release();
  });
});

describe("expo-keep-awake lifecycle in VoiceSessionController", () => {
  it("activates wake lock on start/resume and releases immediately on pause, stop, cancel, error, and release", async () => {
    const fakeAudio: AudioPcmStreamModule = {
      init: jest.fn(async () => {}),
      start: jest.fn(),
      stop: jest.fn(),
      on: () => ({ remove: jest.fn() }),
    };
    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: async () => "whisper.bin",
      resolveVadModelPath: async () => "silero.bin",
      initWhisperContext: async () => ({
        transcribeData: () => ({ promise: Promise.resolve({ result: "" }) }),
        release: async () => {},
      }),
      initVadContext: async () => ({
        detectSpeechData: async () => [],
        release: async () => {},
      }),
      requestMicPermission: async () => true,
    });

    const events: string[] = [];
    const keepAwake: KeepAwakeAdapter = {
      activate: jest.fn(async (tag) => {
        events.push(`activate:${tag}`);
      }),
      deactivate: jest.fn(async (tag) => {
        events.push(`deactivate:${tag}`);
      }),
    };
    const statuses: RecorderStatus[] = [];
    const errors: Array<string | null> = [];
    const speechStates: boolean[] = [];

    const controller = new VoiceSessionController(
      {
        onStatusChange: (s) => statuses.push(s),
        onTranscribed: () => {},
        onError: (e) => errors.push(e),
        onSpeechStateChange: (speaking) => speechStates.push(speaking),
      },
      { engine, keepAwake },
    );

    await controller.start(true);
    expect(controller.currentStatus).toBe("listening");
    expect(events).toEqual([`activate:${VOICE_KEEP_AWAKE_TAG}`]);

    controller.setMutedForTts(true);
    expect(engine.isMutedForTts).toBe(true);
    controller.setMutedForTts(false);
    expect(engine.isMutedForTts).toBe(false);

    await controller.pause();
    expect(controller.currentStatus).toBe("paused");
    expect(speechStates[speechStates.length - 1]).toBe(false);
    expect(events).toEqual([
      `activate:${VOICE_KEEP_AWAKE_TAG}`,
      `deactivate:${VOICE_KEEP_AWAKE_TAG}`,
    ]);

    await controller.resume();
    expect(controller.currentStatus).toBe("listening");
    expect(events).toHaveLength(3);

    await controller.stop();
    expect(controller.currentStatus).toBe("idle");
    expect(events[events.length - 1]).toBe(`deactivate:${VOICE_KEEP_AWAKE_TAG}`);

    await controller.start(true);
    await controller.cancel();
    expect(controller.currentStatus).toBe("idle");
    expect(events[events.length - 1]).toBe(`deactivate:${VOICE_KEEP_AWAKE_TAG}`);

    // Startup failure must immediately release wake lock.
    const failingEngine = new OfflineSttEngine({
      audioStream: fakeAudio,
      requestMicPermission: async () => false,
    });
    const failController = new VoiceSessionController(
      {
        onStatusChange: () => {},
        onTranscribed: () => {},
        onError: (e) => errors.push(e),
      },
      { engine: failingEngine, keepAwake },
    );
    await failController.start(true);
    expect(failController.currentStatus).toBe("idle");
    expect(errors[errors.length - 1]).toBe("Microphone permission denied.");
    expect(events[events.length - 1]).toBe(`deactivate:${VOICE_KEEP_AWAKE_TAG}`);

    await controller.release();
    expect(statuses).toContain("paused");
  });
});
