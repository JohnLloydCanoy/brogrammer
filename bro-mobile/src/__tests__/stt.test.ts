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
  initWhisperVad: jest.fn(),
}));
jest.mock("@fugood/react-native-audio-pcm-stream", () => ({
  __esModule: true,
  default: { init: jest.fn(), start: jest.fn(), stop: jest.fn(), on: jest.fn() },
}));
jest.mock("../../assets/models/ggml-tiny.en-q5_1.bin", () => 1, { virtual: true });
jest.mock("../../assets/models/ggml-silero-v6.2.0.bin", () => 2, { virtual: true });

import type { AudioPcmInitOptions, AudioPcmStreamModule } from "@fugood/react-native-audio-pcm-stream";
import {
  MAX_RECORDING_MS,
  OFFLINE_STT_UNAVAILABLE_MESSAGE,
  OfflineSttEngine,
  STT_BITS_PER_SAMPLE,
  STT_CHANNELS,
  STT_SAMPLE_RATE,
  isNativeSttAvailable,
  isWhisperPromptEcho,
  type WhisperLikeContext,
  type WhisperVadLikeContext,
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
    const callOrder: string[] = [];
    const listener: { onData: ((chunk: string) => void) | null } = { onData: null };
    const removeMock = jest.fn();
    const stopMock = jest.fn();

    const fakeAudio: AudioPcmStreamModule = {
      init: async (opts) => {
        await Promise.resolve();
        initOpts = opts;
        callOrder.push("init");
      },
      start: jest.fn(() => {
        callOrder.push("start");
      }),
      stop: stopMock,
      on: (_event, cb) => {
        listener.onData = cb;
        return { remove: removeMock };
      },
    };

    const transcribeDataMock = jest.fn(() => ({
      promise: Promise.resolve({ result: "  git   status \n" }),
    }));
    const releaseMock = jest.fn(async () => {});
    const fakeCtx: WhisperLikeContext = {
      transcribeData: transcribeDataMock,
      release: releaseMock,
    };
    const vadReleaseMock = jest.fn(async () => {});
    const fakeVadCtx: WhisperVadLikeContext = {
      detectSpeechData: jest.fn(async () => [{ t0: 0, t1: 100 }]),
      release: vadReleaseMock,
    };
    const initWhisperMock = jest.fn(async () => fakeCtx);
    const initVadMock = jest.fn(async () => fakeVadCtx);
    const resolveModelMock = jest.fn(async () => "file:///assets/ggml-tiny.en-q5_1.bin");
    const resolveVadModelMock = jest.fn(async () => "file:///assets/ggml-silero-v6.2.0.bin");

    let clock = 1000;
    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: resolveModelMock,
      resolveVadModelPath: resolveVadModelMock,
      initWhisperContext: initWhisperMock,
      initVadContext: initVadMock,
      requestMicPermission: async () => true,
      now: () => {
        clock += 250;
        return clock;
      },
    });

    try {
      await engine.startRecording();
      expect(callOrder).toEqual(["init", "start"]);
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
      expect(transcribeDataMock).toHaveBeenCalledTimes(1);
      const [passedBuf, passedOpts] = transcribeDataMock.mock.calls[0] as unknown as [
        ArrayBuffer,
        { language?: string; prompt?: string },
      ];
      expect(passedBuf).toBeInstanceOf(ArrayBuffer);
      expect(Array.from(new Uint8Array(passedBuf))).toEqual(Array.from(pcmSample));
      expect(passedOpts).toEqual({ language: "en" });

      // Second recording reuses initialized Whisper and VAD contexts.
      await engine.startRecording();
      engine.cancelRecording();
      expect(initWhisperMock).toHaveBeenCalledTimes(1);
      expect(initVadMock).toHaveBeenCalledTimes(1);
      expect(fetchSpy).not.toHaveBeenCalled();

      await engine.release();
      expect(releaseMock).toHaveBeenCalledTimes(1);
      expect(vadReleaseMock).toHaveBeenCalledTimes(1);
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
      resolveVadModelPath: async () => "vad.bin",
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

  it("passes dynamic prompt when non-empty, omits when empty, and filters prompt-echo hallucinations", async () => {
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

    const transcribeDataMock = jest
      .fn()
      .mockReturnValueOnce({
        promise: Promise.resolve({
          result: "Agent mode, Shell mode, Start a plan, Clear draft, Edit, Send it, Stop.",
        }),
      })
      .mockReturnValueOnce({
        promise: Promise.resolve({ result: "Yes, I want to send. Yes, send it." }),
      })
      .mockReturnValueOnce({
        promise: Promise.resolve({ result: "Yes, send it." }),
      })
      .mockReturnValueOnce({
        promise: Promise.resolve({ result: "also inspect tests" }),
      });

    let activePrompt = "Agent mode, Shell mode, Start a plan, Clear draft, Edit, Send it, Stop.";
    const engine = new OfflineSttEngine({
      audioStream: fakeAudio,
      resolveModelPath: async () => "model.bin",
      resolveVadModelPath: async () => "vad.bin",
      initWhisperContext: async () => ({
        transcribeData: transcribeDataMock,
        release: async () => {},
      }),
      initVadContext: async () => ({
        detectSpeechData: async () => [{ t0: 0, t1: 40 }],
        release: async () => {},
      }),
      requestMicPermission: async () => true,
      getPrompt: () => activePrompt,
    });

    const pcm = bytesToBase64(new Uint8Array(64).fill(5));

    // 1. Full prompt echo in normal state is filtered out.
    await engine.startRecording();
    listener.onData?.(pcm);
    const fullEcho = await engine.stopAndTranscribe();
    expect(fullEcho.text).toBe("");
    expect(transcribeDataMock.mock.calls[0]?.[1]).toEqual({
      language: "en",
      prompt: activePrompt,
    });

    // 2. Multi-clause echo in confirm_send is filtered out.
    activePrompt = "Yes, I want to send. Yes, send it. Cancel. No.";
    await engine.startRecording();
    listener.onData?.(pcm);
    const multiClauseEcho = await engine.stopAndTranscribe();
    expect(multiClauseEcho.text).toBe("");
    expect(transcribeDataMock.mock.calls[1]?.[1]).toEqual({
      language: "en",
      prompt: activePrompt,
    });

    // 3. Single legitimate confirmation phrase passes through intact.
    await engine.startRecording();
    listener.onData?.(pcm);
    const validConfirm = await engine.stopAndTranscribe();
    expect(validConfirm.text).toBe("Yes, send it.");

    // 4. Empty prompt omits prompt option completely.
    activePrompt = "   ";
    await engine.startRecording();
    listener.onData?.(pcm);
    const noPrompt = await engine.stopAndTranscribe();
    expect(noPrompt.text).toBe("also inspect tests");
    expect(transcribeDataMock.mock.calls[3]?.[1]).toEqual({ language: "en" });

    expect(isWhisperPromptEcho("Cancel. No.", "Yes, I want to send. Cancel. No.")).toBe(true);
    expect(isWhisperPromptEcho("Agent mode, Shell mode, Start a plan", "Agent mode, Shell mode, Start a plan, Clear draft")).toBe(true);
    expect(isWhisperPromptEcho("Send it.", "Agent mode, Shell mode, Start a plan, Clear draft, Edit, Send it, Stop.")).toBe(false);
    expect(isWhisperPromptEcho("Agent mode", "Agent mode, Shell mode, Start a plan")).toBe(false);
    await engine.release();
  });

  it("detects missing native STT modules in Expo Go and fails cleanly on init", async () => {
    expect(isNativeSttAvailable()).toBe(false);
    expect(
      isNativeSttAvailable({
        nativeModules: { RNLiveAudioStream: {} },
        turboModuleRegistry: { get: () => null },
      }),
    ).toBe(false);
    expect(
      isNativeSttAvailable({
        nativeModules: {},
        turboModuleRegistry: { get: () => ({}) },
      }),
    ).toBe(false);
    expect(
      isNativeSttAvailable({
        nativeModules: { RNLiveAudioStream: {} },
        turboModuleRegistry: { get: (name) => (name === "RNWhisper" ? {} : null) },
      }),
    ).toBe(true);
    expect(
      isNativeSttAvailable({
        nativeModules: { RNLiveAudioStream: {}, RNWhisper: {} },
        turboModuleRegistry: { get: () => null },
      }),
    ).toBe(true);

    const engine = new OfflineSttEngine();
    await expect(engine.init()).rejects.toThrow(OFFLINE_STT_UNAVAILABLE_MESSAGE);
  });
});
