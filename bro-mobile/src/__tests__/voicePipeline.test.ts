jest.mock("expo", () => ({
  requireOptionalNativeModule: jest.fn(() => null),
}));
jest.mock("react-native", () => ({
  Platform: { OS: "android" },
  Linking: { openSettings: jest.fn(async () => undefined) },
}));
jest.mock("expo-keep-awake");

import type {
  ExpoSpeechRecognitionNativeEventMap,
  ExpoSpeechRecognitionResultEvent,
} from "expo-speech-recognition";
import {
  ECHO_RESUME_BUFFER_MS,
  EchoGuardedSpeaker,
  type SpeechEngineAdapter,
} from "../services/voice/speechCue";
import {
  NORMAL_RESTART_DELAY_MS,
  OfflineSttEngine,
  STANDARD_STT_FALLBACK_NOTICE,
  type SpeechListenerEventName,
  type SpeechRecognitionAdapter,
  type SttTranscriptionResult,
} from "../services/speech/stt";
import {
  VOICE_KEEP_AWAKE_TAG,
  VoiceSessionController,
  type KeepAwakeAdapter,
  type RecorderStatus,
} from "../services/voice/voiceLifecycle";

function createPipelineAdapter() {
  const listeners = new Map<SpeechListenerEventName, Set<(event: unknown) => void>>();
  let startCount = 0;

  const adapter: SpeechRecognitionAdapter = {
    start: () => {
      startCount += 1;
    },
    stop: () => undefined,
    abort: () => undefined,
    requestPermissionsAsync: async () => ({ granted: true }),
    supportsOnDeviceRecognition: () => true,
    isRecognitionAvailable: () => true,
    getSupportedLocales: async () => ({
      locales: ["en-US"],
      installedLocales: ["en-US"],
    }),
    addListener: <K extends SpeechListenerEventName>(
      eventName: K,
      listener: (event: ExpoSpeechRecognitionNativeEventMap[K]) => void,
    ) => {
      let set = listeners.get(eventName);
      if (!set) {
        set = new Set();
        listeners.set(eventName, set);
      }
      const fn = listener as (event: unknown) => void;
      set.add(fn);
      return {
        remove: () => {
          set?.delete(fn);
        },
      };
    },
  };

  function emit<K extends SpeechListenerEventName>(
    eventName: K,
    event: ExpoSpeechRecognitionNativeEventMap[K],
  ) {
    for (const fn of listeners.get(eventName) ?? []) {
      fn(event);
    }
  }

  return {
    adapter,
    emit,
    getStartCount: () => startCount,
  };
}

describe("voicePipeline (Native OS Offline STT + WakeLock + EchoGuardedSpeaker)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("manages wake lock, forwards SttTranscriptionResult, and pauses around processing & TTS", async () => {
    const { adapter, emit, getStartCount } = createPipelineAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });

    const wakeEvents: string[] = [];
    const keepAwake: KeepAwakeAdapter = {
      activate: async (tag) => {
        wakeEvents.push(`activate:${tag}`);
      },
      deactivate: async (tag) => {
        wakeEvents.push(`deactivate:${tag}`);
      },
    };

    const statuses: RecorderStatus[] = [];
    const results: SttTranscriptionResult[] = [];
    const interims: string[] = [];
    const dropped: SttTranscriptionResult[] = [];
    const controller = new VoiceSessionController(
      {
        onStatusChange: (s) => statuses.push(s),
        onTranscribed: (r) => results.push(r),
        onInterimTranscript: (t) => interims.push(t),
        onLowConfidenceDropped: (r) => dropped.push(r),
        onError: () => undefined,
      },
      { engine, keepAwake },
    );

    const speechCallbacks: Array<{ onDone?: () => void }> = [];
    const speech: SpeechEngineAdapter = {
      speak: (_text, opts) => {
        speechCallbacks.push(opts ?? {});
      },
      stop: async () => undefined,
    };
    const speaker = new EchoGuardedSpeaker({
      speech,
      setMicMutedForTts: (muted) => controller.setMutedForTts(muted),
    });

    await controller.start(true);
    expect(wakeEvents).toEqual([`activate:${VOICE_KEEP_AWAKE_TAG}`]);
    expect(statuses[statuses.length - 1]).toBe("listening");
    expect(getStartCount()).toBe(1);

    emit("result", {
      isFinal: false,
      results: [{ transcript: "run", confidence: 0.8, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(interims).toEqual(["run"]);

    emit("result", {
      isFinal: true,
      results: [{ transcript: "noise", confidence: 0.25, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(dropped).toHaveLength(1);

    emit("result", {
      isFinal: true,
      results: [{ transcript: "run tests", confidence: 0.91, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(results).toEqual([{ text: "run tests", confidence: 0.91, isFinal: true }]);
    expect(interims).toEqual(["run", "", ""]);

    // Pause during LLM processing, then resume
    controller.setPausedForProcessing(true);
    expect(controller.currentStatus).toBe("transcribing");
    controller.setPausedForProcessing(false);
    expect(controller.currentStatus).toBe("listening");
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);
    expect(getStartCount()).toBe(2);

    // Pause during TTS playback, drop stray result while speaking, and resume after echo buffer + restart delay
    await speaker.speak("Are we confirming send?");
    emit("result", {
      isFinal: true,
      results: [{ transcript: "Are we confirming send", confidence: 0.99, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(results).toEqual([{ text: "run tests", confidence: 0.91, isFinal: true }]);
    speechCallbacks[0]?.onDone?.();
    jest.advanceTimersByTime(ECHO_RESUME_BUFFER_MS + NORMAL_RESTART_DELAY_MS - 1);
    expect(getStartCount()).toBe(2);
    jest.advanceTimersByTime(1);
    expect(getStartCount()).toBe(3);

    await expect(controller.pause()).resolves.toBe(true);
    await expect(controller.pause()).resolves.toBe(false);
    expect(controller.currentStatus).toBe("paused");
    expect(wakeEvents).toContain(`deactivate:${VOICE_KEEP_AWAKE_TAG}`);

    await expect(controller.resume()).resolves.toBe(true);
    await expect(controller.resume()).resolves.toBe(false);
    expect(controller.currentStatus).toBe("listening");

    await controller.release();
    await speaker.dispose();
  });

  it("forwards onSttFallback and keeps listening when on-device STT is unsupported in adaptive mode", async () => {
    const { adapter } = createPipelineAdapter();
    adapter.supportsOnDeviceRecognition = () => false;
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
      requireOfflineSpeech: false,
    });
    const fallbacks: string[] = [];
    const controller = new VoiceSessionController(
      {
        onStatusChange: () => undefined,
        onTranscribed: () => undefined,
        onError: () => undefined,
        onSttFallback: (_reason, message) => fallbacks.push(message),
      },
      {
        engine,
        keepAwake: {
          activate: async () => undefined,
          deactivate: async () => undefined,
        },
      },
    );

    await controller.start(true);
    expect(controller.currentStatus).toBe("listening");
    expect(fallbacks).toEqual([STANDARD_STT_FALLBACK_NOTICE]);
    await controller.release();
  });
});
