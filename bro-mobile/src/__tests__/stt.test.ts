jest.mock("react-native", () => ({
  Platform: { OS: "ios" },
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
}));
jest.mock("@fugood/react-native-audio-pcm-stream", () => ({
  __esModule: true,
  default: { init: jest.fn(), start: jest.fn(), stop: jest.fn(), on: jest.fn() },
}));
jest.mock("../../assets/models/ggml-tiny.en-q5_1.bin", () => 1, { virtual: true });

import type { AudioPcmInitOptions, AudioPcmStreamModule } from "@fugood/react-native-audio-pcm-stream";
import {
  MAX_RECORDING_MS,
  OfflineSttEngine,
  STT_BITS_PER_SAMPLE,
  STT_CHANNELS,
  STT_SAMPLE_RATE,
  type WhisperLikeContext,
} from "../services/stt";
import { base64ToBytes, buildWavBuffer, bytesToBase64 } from "../services/wav";

describe("wav and base64 helpers", () => {
  it("roundtrips arbitrary byte arrays through base64", () => {
    const sample = new Uint8Array([0, 1, 2, 127, 128, 254, 255, 42]);
    const encoded = bytesToBase64(sample);
    expect(Array.from(base64ToBytes(encoded))).toEqual(Array.from(sample));
  });

  it("writes a valid 16 kHz mono 16-bit PCM RIFF/WAVE header", () => {
    const chunkA = new Uint8Array([1, 2, 3, 4]);
    const chunkB = new Uint8Array([5, 6]);
    const wav = buildWavBuffer([chunkA, chunkB], 16000, 1, 16);
    const view = new DataView(wav.buffer);

    expect(wav.length).toBe(44 + 6);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 6);
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000); // 16 kHz
    expect(view.getUint32(28, true)).toBe(32000); // byteRate
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(String.fromCharCode(...wav.slice(36, 40))).toBe("data");
    expect(view.getUint32(40, true)).toBe(6);
    expect(Array.from(wav.slice(44))).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("OfflineSttEngine", () => {
  it("captures 16 kHz mono 16-bit PCM, transcribes offline with zero fetch calls, and initializes once", async () => {
    const fetchSpy = jest.fn();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    let initOpts: AudioPcmInitOptions | null = null;
    const listener: { onData: ((chunk: string) => void) | null } = { onData: null };
    const removeMock = jest.fn();
    const stopMock = jest.fn();

    const fakeAudio: AudioPcmStreamModule = {
      init: (opts) => {
        initOpts = opts;
      },
      start: jest.fn(),
      stop: stopMock,
      on: (_event, cb) => {
        listener.onData = cb;
        return { remove: removeMock };
      },
    };

    const transcribeMock = jest.fn(() => ({
      promise: Promise.resolve({ result: "  git   status \n" }),
    }));
    const releaseMock = jest.fn(async () => {});
    const fakeCtx: WhisperLikeContext = {
      transcribe: transcribeMock,
      release: releaseMock,
    };
    const initWhisperMock = jest.fn(async () => fakeCtx);
    const resolveModelMock = jest.fn(async () => "file:///assets/ggml-tiny.en-q5_1.bin");

    let clock = 1000;
    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: resolveModelMock,
      initWhisperContext: initWhisperMock,
      requestMicPermission: async () => true,
      now: () => {
        clock += 250;
        return clock;
      },
    });

    try {
      await engine.startRecording();
      expect(initOpts).toMatchObject({
        sampleRate: STT_SAMPLE_RATE,
        channels: STT_CHANNELS,
        bitsPerSample: STT_BITS_PER_SAMPLE,
      });

      const pcmSample = new Uint8Array(64).fill(7);
      listener.onData?.(bytesToBase64(pcmSample));

      const res = await engine.stopAndTranscribe();
      expect(res.text).toBe("git status");
      expect(res.durationMs).toBe(250);
      expect(stopMock).toHaveBeenCalledTimes(1);
      expect(removeMock).toHaveBeenCalledTimes(1);
      expect(transcribeMock).toHaveBeenCalledWith(
        expect.stringMatching(/^data:audio\/wav;base64,/),
        { language: "en" },
      );

      // Second recording reuses initialized Whisper context.
      await engine.startRecording();
      engine.cancelRecording();
      expect(initWhisperMock).toHaveBeenCalledTimes(1);
      expect(fetchSpy).not.toHaveBeenCalled();

      await engine.release();
      expect(releaseMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("triggers auto-stop callback at MAX_RECORDING_MS (15s)", async () => {
    jest.useFakeTimers();
    const fakeAudio: AudioPcmStreamModule = {
      init: jest.fn(),
      start: jest.fn(),
      stop: jest.fn(),
      on: () => ({ remove: jest.fn() }),
    };
    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: async () => "model.bin",
      initWhisperContext: async () => ({
        transcribe: () => ({ promise: Promise.resolve({ result: "" }) }),
        release: async () => {},
      }),
      requestMicPermission: async () => true,
    });

    const onAutoStop = jest.fn();
    try {
      await engine.startRecording(onAutoStop);
      jest.advanceTimersByTime(MAX_RECORDING_MS - 1);
      expect(onAutoStop).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(onAutoStop).toHaveBeenCalledTimes(1);
      engine.cancelRecording();
    } finally {
      jest.useRealTimers();
    }
  });
});
