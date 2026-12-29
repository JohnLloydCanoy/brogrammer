jest.mock("expo", () => ({
  requireOptionalNativeModule: jest.fn(() => null),
}));
jest.mock("react-native", () => ({
  Platform: { OS: "android" },
  Linking: { openSettings: jest.fn(async () => undefined) },
}));

import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionNativeEventMap,
  ExpoSpeechRecognitionOptions,
  ExpoSpeechRecognitionResultEvent,
} from "expo-speech-recognition";
import {
  MAX_CONSECUTIVE_TRANSIENT_ERRORS,
  MAX_RAPID_EMPTY_CONTINUOUS_SESSIONS,
  MIN_SEND_CONFIDENCE,
  MIN_STT_CONFIDENCE,
  NORMAL_RESTART_DELAY_MS,
  OFFLINE_SPEECH_PACK_MISSING_MESSAGE,
  OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE,
  OFFLINE_STT_UNAVAILABLE_MESSAGE,
  OfflineSttEngine,
  SPEECH_END_SETTLE_TIMEOUT_MS,
  STANDARD_STT_FALLBACK_NOTICE,
  TRANSIENT_BACKOFF_MS,
  checkOfflineEnglishSpeechPack,
  isConfidenceAcceptable,
  isNativeSttAvailable,
  prepareOfflineEnglishSpeechPack,
  triggerOfflineSpeechPackInstall,
  type SpeechListenerEventName,
  type SpeechRecognitionAdapter,
} from "../services/speech/stt";

function createFakeSpeechAdapter(overrides: Partial<SpeechRecognitionAdapter> = {}) {
  const listeners = new Map<
    SpeechListenerEventName,
    Set<(event: unknown) => void>
  >();
  const startCalls: ExpoSpeechRecognitionOptions[] = [];
  const abortCalls: number[] = [];

  const adapter: SpeechRecognitionAdapter = {
    start: jest.fn((options: ExpoSpeechRecognitionOptions) => {
      startCalls.push(options);
    }),
    stop: jest.fn(),
    abort: jest.fn(() => {
      abortCalls.push(Date.now());
    }),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    supportsOnDeviceRecognition: jest.fn(() => true),
    isRecognitionAvailable: jest.fn(() => true),
    getSupportedLocales: jest.fn(async () => ({
      locales: ["en-US"],
      installedLocales: ["en-US"],
    })),
    androidTriggerOfflineModelDownload: jest.fn(async () => ({
      status: "opened_dialog",
      message: "Opened offline speech pack download.",
    })),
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
    ...overrides,
  };

  function emit<K extends SpeechListenerEventName>(
    eventName: K,
    event: ExpoSpeechRecognitionNativeEventMap[K],
  ) {
    for (const fn of listeners.get(eventName) ?? []) {
      fn(event);
    }
  }

  return { adapter, startCalls, abortCalls, emit };
}

describe("stt (Native OS Offline Recognizer)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("checks native availability and confidence thresholds including -1 and 0 pass-through", () => {
    expect(isNativeSttAvailable({ getOptionalNativeModule: () => null })).toBe(false);
    expect(isNativeSttAvailable({ getOptionalNativeModule: () => ({}) })).toBe(true);

    expect(isConfidenceAcceptable(-1, MIN_STT_CONFIDENCE)).toBe(true);
    expect(isConfidenceAcceptable(0, MIN_STT_CONFIDENCE)).toBe(true);
    expect(isConfidenceAcceptable(0, MIN_SEND_CONFIDENCE)).toBe(true);
    expect(isConfidenceAcceptable(0.49, MIN_STT_CONFIDENCE)).toBe(false);
    expect(isConfidenceAcceptable(0.5, MIN_STT_CONFIDENCE)).toBe(true);
    expect(isConfidenceAcceptable(0.69, MIN_SEND_CONFIDENCE)).toBe(false);
    expect(isConfidenceAcceptable(0.7, MIN_SEND_CONFIDENCE)).toBe(true);
  });

  it("verifies offline English speech pack and triggers Android download or Settings fallback", async () => {
    const okFake = createFakeSpeechAdapter();
    await expect(checkOfflineEnglishSpeechPack(okFake.adapter)).resolves.toEqual({
      ok: true,
    });

    const missingPackFake = createFakeSpeechAdapter({
      getSupportedLocales: async () => ({
        locales: ["en-US", "fr-FR"],
        installedLocales: ["fr-FR"],
      }),
    });
    await expect(checkOfflineEnglishSpeechPack(missingPackFake.adapter)).resolves.toEqual({
      ok: false,
      reason: "pack_missing",
      message: OFFLINE_SPEECH_PACK_MISSING_MESSAGE,
    });

    const android12EmptyFake = createFakeSpeechAdapter({
      getSupportedLocales: async () => ({ locales: [], installedLocales: [] }),
    });
    await expect(checkOfflineEnglishSpeechPack(android12EmptyFake.adapter)).resolves.toEqual({
      ok: true,
    });

    const installRes = await triggerOfflineSpeechPackInstall(
      missingPackFake.adapter,
      async () => undefined,
      "android",
    );
    expect(installRes).toEqual({
      ok: true,
      method: "android_download",
      status: "opened_dialog",
      message: "Opened offline speech pack download.",
    });

    const unsupportedFake = createFakeSpeechAdapter({
      supportsOnDeviceRecognition: () => false,
    });
    await expect(checkOfflineEnglishSpeechPack(unsupportedFake.adapter)).resolves.toEqual({
      ok: false,
      reason: "unsupported",
      message: OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE,
    });

    const openSettings = jest.fn(async () => undefined);
    const fallbackFake = createFakeSpeechAdapter({
      androidTriggerOfflineModelDownload: async () => {
        throw new Error("Unsupported");
      },
    });
    const fallbackRes = await triggerOfflineSpeechPackInstall(
      fallbackFake.adapter,
      openSettings,
      "android",
    );
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(fallbackRes.ok).toBe(true);
    if (fallbackRes.ok) {
      expect(fallbackRes.method).toBe("settings");
      expect(fallbackRes.status).toBe("opened_settings");
    }
  });

  it("prepares offline English speech pack non-fatally during Resources Download", async () => {
    await expect(
      prepareOfflineEnglishSpeechPack(createFakeSpeechAdapter().adapter, "android"),
    ).resolves.toEqual({
      status: "ready",
      message: "Offline English speech pack ready.",
    });

    await expect(
      prepareOfflineEnglishSpeechPack(
        createFakeSpeechAdapter({ supportsOnDeviceRecognition: () => false }).adapter,
        "android",
      ),
    ).resolves.toMatchObject({ status: "unsupported" });

    const scheduledFake = createFakeSpeechAdapter({
      getSupportedLocales: async () => ({
        locales: ["en-US"],
        installedLocales: ["fr-FR"],
      }),
      androidTriggerOfflineModelDownload: async () => ({
        status: "download_scheduled",
        message: "Scheduled",
      }),
    });
    await expect(
      prepareOfflineEnglishSpeechPack(scheduledFake.adapter, "android"),
    ).resolves.toEqual({
      status: "scheduled",
      message: "Offline English speech pack download scheduled in background.",
    });

    const successFake = createFakeSpeechAdapter({
      getSupportedLocales: async () => ({
        locales: ["en-US"],
        installedLocales: ["fr-FR"],
      }),
      androidTriggerOfflineModelDownload: async () => ({
        status: "download_success",
        message: "Done",
      }),
    });
    await expect(
      prepareOfflineEnglishSpeechPack(successFake.adapter, "android"),
    ).resolves.toEqual({
      status: "ready",
      message: "Offline English speech pack downloaded.",
    });

    const throwingFake = createFakeSpeechAdapter({
      getSupportedLocales: async () => ({
        locales: ["en-US"],
        installedLocales: ["fr-FR"],
      }),
      androidTriggerOfflineModelDownload: async () => {
        throw new Error("OEM error");
      },
    });
    await expect(
      prepareOfflineEnglishSpeechPack(throwingFake.adapter, "android"),
    ).resolves.toMatchObject({ status: "fallback" });
  });

  it("enforces requiresOnDeviceRecognition, filters low confidence, and ignores muted/processing epochs", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });

    const utterances: Array<{ text: string; confidence: number }> = [];
    const dropped: number[] = [];
    const interims: string[] = [];

    await engine.startContinuous({
      onUtterance: (r) => utterances.push({ text: r.text, confidence: r.confidence }),
      onInterimTranscript: (t) => interims.push(t),
      onLowConfidenceDropped: (r) => dropped.push(r.confidence),
    });

    expect(startCalls[0]).toMatchObject({
      lang: "en-US",
      requiresOnDeviceRecognition: true,
      continuous: true,
    });

    // Interim results emit preview without triggering onUtterance
    emit("result", {
      isFinal: false,
      results: [{ transcript: "open", confidence: 0.9, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(utterances).toHaveLength(0);
    expect(interims).toEqual(["open"]);

    // Low confidence dropped (and interim cleared)
    emit("result", {
      isFinal: true,
      results: [{ transcript: "um background", confidence: 0.32, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(dropped).toEqual([0.32]);
    expect(utterances).toHaveLength(0);
    expect(interims).toEqual(["open", ""]);

    // Android unscored (confidence === 0) passes through
    emit("result", {
      isFinal: true,
      results: [{ transcript: "  open files  ", confidence: 0, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(utterances).toEqual([{ text: "open files", confidence: 0 }]);

    // Muted for TTS aborts and drops late results; unmuting schedules restart
    engine.setMutedForTts(true);
    expect(adapter.abort).toHaveBeenCalledTimes(1);
    emit("result", {
      isFinal: true,
      results: [{ transcript: "tts echo", confidence: 0.99, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(utterances).toHaveLength(1);

    engine.setMutedForTts(false);
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);
    expect(startCalls).toHaveLength(2);

    await engine.stopContinuous();
  });

  it("applies exponential transient backoff and halts after max consecutive errors", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });

    const errors: string[] = [];
    await engine.startContinuous({
      onUtterance: () => undefined,
      onError: (err) => errors.push(err.message),
    });

    expect(startCalls).toHaveLength(1);
    for (let i = 0; i < MAX_CONSECUTIVE_TRANSIENT_ERRORS - 1; i += 1) {
      emit("error", { error: "busy", message: "Recognizer busy" } as ExpoSpeechRecognitionErrorEvent);
      jest.advanceTimersByTime(TRANSIENT_BACKOFF_MS[i] ?? 4000);
      expect(startCalls).toHaveLength(i + 2);
    }

    emit("error", { error: "busy", message: "Recognizer busy" } as ExpoSpeechRecognitionErrorEvent);
    jest.advanceTimersByTime(10000);
    expect(startCalls).toHaveLength(MAX_CONSECUTIVE_TRANSIENT_ERRORS);
    expect(errors).toEqual(["Recognizer busy"]);
  });

  it("auto-falls back to standard Android STT when requireOfflineSpeech is false", async () => {
    const { adapter, startCalls } = createFakeSpeechAdapter({
      supportsOnDeviceRecognition: () => false,
    });
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
      requireOfflineSpeech: false,
    });
    const fallbacks: Array<{ reason: string; message: string }> = [];

    await engine.startContinuous({
      onUtterance: () => undefined,
      onSttFallback: (reason, message) => fallbacks.push({ reason, message }),
    });

    expect(startCalls[0]).toMatchObject({
      lang: "en-US",
      requiresOnDeviceRecognition: false,
    });
    expect(fallbacks).toEqual([
      { reason: "unsupported", message: STANDARD_STT_FALLBACK_NOTICE },
    ]);
    await engine.stopContinuous();
  });

  it("flips from on-device to standard STT once on runtime language-not-supported and halts if standard also fails", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
      requireOfflineSpeech: false,
    });
    const fallbacks: string[] = [];
    const errors: string[] = [];

    await engine.startContinuous({
      onUtterance: () => undefined,
      onSttFallback: (_r, msg) => fallbacks.push(msg),
      onError: (err) => errors.push(err.message),
    });

    expect(startCalls[0]?.requiresOnDeviceRecognition).toBe(true);
    emit("error", {
      error: "language-not-supported",
      message: "Offline model not installed",
    } as ExpoSpeechRecognitionErrorEvent);
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);

    expect(startCalls).toHaveLength(2);
    expect(startCalls[1]?.requiresOnDeviceRecognition).toBe(false);
    expect(fallbacks).toEqual([STANDARD_STT_FALLBACK_NOTICE]);
    expect(errors).toEqual([]);

    emit("error", {
      error: "language-not-supported",
      message: "Standard recognizer failed",
    } as ExpoSpeechRecognitionErrorEvent);
    jest.advanceTimersByTime(5000);
    expect(startCalls).toHaveLength(2);
    expect(errors).toEqual(["Standard recognizer failed"]);
  });

  it("stops and reports offlinePackMissing on language-not-supported when requireOfflineSpeech is true, or Expo Go", async () => {
    const unavailableEngine = new OfflineSttEngine({
      isNativeAvailable: () => false,
    });
    await expect(
      unavailableEngine.startContinuous({ onUtterance: () => undefined }),
    ).rejects.toThrow(OFFLINE_STT_UNAVAILABLE_MESSAGE);

    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
      requireOfflineSpeech: true,
    });
    const missingNotices: string[] = [];
    const errors: string[] = [];

    await engine.startContinuous({
      onUtterance: () => undefined,
      onOfflinePackMissing: (msg) => missingNotices.push(msg),
      onError: (err) => errors.push(err.message),
    });

    emit("error", {
      error: "language-not-supported",
      message: "Offline model not installed",
    } as ExpoSpeechRecognitionErrorEvent);
    jest.advanceTimersByTime(5000);

    expect(startCalls).toHaveLength(1);
    expect(missingNotices).toEqual([OFFLINE_SPEECH_PACK_MISSING_MESSAGE]);
    expect(errors).toEqual([OFFLINE_SPEECH_PACK_MISSING_MESSAGE]);
  });

  it("keeps one continuous session across segments, ignores nomatch restarts, and tracks speech state", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });

    const utterances: string[] = [];
    const speechStates: boolean[] = [];
    const interims: string[] = [];

    await engine.startContinuous({
      onUtterance: (r) => utterances.push(r.text),
      onSpeechStateChange: (active) => speechStates.push(active),
      onInterimTranscript: (t) => interims.push(t),
    });

    expect(startCalls).toHaveLength(1);
    expect(startCalls[0]?.continuous).toBe(true);

    emit("result", {
      isFinal: false,
      results: [{ transcript: "first sentence", confidence: 0.9, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    emit("result", {
      isFinal: true,
      results: [{ transcript: "first sentence.", confidence: 0.92, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    emit("nomatch", null);
    jest.advanceTimersByTime(500);
    expect(startCalls).toHaveLength(1);

    emit("result", {
      isFinal: false,
      results: [{ transcript: "second sentence", confidence: 0.9, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    emit("result", {
      isFinal: true,
      results: [{ transcript: "second sentence.", confidence: 0.91, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);

    expect(startCalls).toHaveLength(1);
    expect(utterances).toEqual(["first sentence.", "second sentence."]);
    expect(speechStates).toEqual([true, false, true, false]);
    expect(interims).toEqual(["first sentence", "", "", "second sentence", ""]);

    await engine.stopContinuous();
  });

  it("falls back once from continuous to single-shot on audio-capture or client error before first result", async () => {
    for (const errCode of ["audio-capture", "client"] as const) {
      const { adapter, startCalls, emit } = createFakeSpeechAdapter();
      const engine = new OfflineSttEngine({
        speechModule: adapter,
        isNativeAvailable: () => true,
      });

      const errors: string[] = [];
      await engine.startContinuous({
        onUtterance: () => undefined,
        onError: (err) => errors.push(err.message),
      });

      expect(startCalls[0]?.continuous).toBe(true);
      emit("error", { error: errCode, message: "Unsupported continuous" } as ExpoSpeechRecognitionErrorEvent);
      jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);

      expect(startCalls).toHaveLength(2);
      expect(startCalls[1]?.continuous).toBe(false);
      expect(errors).toEqual([]);

      // In single-shot fallback mode, nomatch should restart recognition.
      emit("nomatch", null);
      jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);
      expect(startCalls).toHaveLength(3);
      expect(startCalls[2]?.continuous).toBe(false);

      await engine.stopContinuous();
    }
  });

  it("clears pausedForProcessing on resume and ignores stale end events from pause abort", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });

    await engine.startContinuous({ onUtterance: () => undefined });
    emit("start", null);
    expect(startCalls).toHaveLength(1);

    // Pause while pausedForProcessing is stuck true.
    engine.setPausedForProcessing(true);
    engine.pauseContinuous();
    await engine.resumeContinuous();
    expect(startCalls).toHaveLength(2);

    // Delayed "end" from the abort during pause must not trigger a duplicate restart.
    emit("end", null);
    jest.advanceTimersByTime(500);
    expect(startCalls).toHaveLength(2);

    // After the resumed turn emits "start", a genuine "end" schedules a restart normally.
    emit("start", null);
    emit("end", null);
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);
    expect(startCalls).toHaveLength(3);

    await engine.stopContinuous();
  });

  it("ignores delayed end after error restart and ignores stale aborted errors without clobbering state", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });
    const speechStates: boolean[] = [];
    const interims: string[] = [];

    await engine.startContinuous({
      onUtterance: () => undefined,
      onSpeechStateChange: (active) => speechStates.push(active),
      onInterimTranscript: (text) => interims.push(text),
    });
    expect(startCalls).toHaveLength(1);
    emit("start", null);

    // Emit no-speech error, let restart begin, then deliver delayed "end" from the dead turn.
    emit("error", { error: "no-speech", message: "No speech" } as ExpoSpeechRecognitionErrorEvent);
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);
    expect(startCalls).toHaveLength(2);

    emit("result", {
      isFinal: false,
      results: [{ transcript: "hello world", confidence: 0.9, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(speechStates).toEqual([true]);
    expect(interims[interims.length - 1]).toBe("hello world");

    // Stale "end" from turn 1 must be consumed by pendingEnds without wiping turn 2.
    emit("end", null);
    jest.advanceTimersByTime(500);
    expect(startCalls).toHaveLength(2);
    expect(speechStates).toEqual([true]);
    expect(interims[interims.length - 1]).toBe("hello world");

    // Stale "aborted" must return before mutating recognizing, speechActive, or interim.
    emit("error", { error: "aborted", message: "Aborted" } as ExpoSpeechRecognitionErrorEvent);
    expect(speechStates).toEqual([true]);
    expect(interims[interims.length - 1]).toBe("hello world");

    await engine.stopContinuous();
  });

  it("ignores raw speechstart noise and keeps interim text across speechend until final or settle timeout", async () => {
    const { adapter, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });
    const speechStates: boolean[] = [];
    const interims: string[] = [];

    await engine.startContinuous({
      onUtterance: () => undefined,
      onSpeechStateChange: (active) => speechStates.push(active),
      onInterimTranscript: (text) => interims.push(text),
    });
    emit("start", null);

    // Noise-triggered speechstart/speechend with no interim result must not flicker speech state.
    emit("speechstart", null);
    emit("speechend", null);
    expect(speechStates).toEqual([]);
    expect(interims).toEqual([]);

    // Active interim stays visible across speechend until isFinal clears it.
    emit("result", {
      isFinal: false,
      results: [{ transcript: "run tests", confidence: 0.9, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    emit("speechend", null);
    expect(speechStates).toEqual([true]);
    expect(interims).toEqual(["run tests"]);

    emit("result", {
      isFinal: true,
      results: [{ transcript: "run tests", confidence: 0.92, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    expect(speechStates).toEqual([true, false]);
    expect(interims).toEqual(["run tests", ""]);

    // If speechend fires with interim text and no follow-up event arrives, settle timeout clears it.
    emit("result", {
      isFinal: false,
      results: [{ transcript: "dangling phrase", confidence: 0.85, segments: [] }],
    } as ExpoSpeechRecognitionResultEvent);
    emit("speechend", null);
    jest.advanceTimersByTime(SPEECH_END_SETTLE_TIMEOUT_MS - 1);
    expect(speechStates).toEqual([true, false, true]);
    expect(interims[interims.length - 1]).toBe("dangling phrase");

    jest.advanceTimersByTime(1);
    expect(speechStates).toEqual([true, false, true, false]);
    expect(interims[interims.length - 1]).toBe("");

    await engine.stopContinuous();
  });

  it("falls back from continuous to single-shot with backoff after rapid empty deaths and does not reset on start", async () => {
    const { adapter, startCalls, emit } = createFakeSpeechAdapter();
    const engine = new OfflineSttEngine({
      speechModule: adapter,
      isNativeAvailable: () => true,
    });
    const errors: string[] = [];

    await engine.startContinuous({
      onUtterance: () => undefined,
      onError: (err) => errors.push(err.message),
    });
    expect(MAX_RAPID_EMPTY_CONTINUOUS_SESSIONS).toBe(3);
    expect(startCalls[0]?.continuous).toBe(true);

    // Rapid empty death #1 -> normal restart delay.
    emit("start", null);
    jest.advanceTimersByTime(200);
    emit("end", null);
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS - 1);
    expect(startCalls).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(startCalls).toHaveLength(2);
    expect(startCalls[1]?.continuous).toBe(true);

    // Rapid empty death #2 -> backoff delay (500ms).
    emit("start", null);
    jest.advanceTimersByTime(200);
    emit("end", null);
    jest.advanceTimersByTime(TRANSIENT_BACKOFF_MS[0] - 1);
    expect(startCalls).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(startCalls).toHaveLength(3);
    expect(startCalls[2]?.continuous).toBe(true);

    // Rapid empty death #3 -> falls back to continuous: false immediately with normal delay.
    emit("start", null);
    jest.advanceTimersByTime(200);
    emit("end", null);
    jest.advanceTimersByTime(NORMAL_RESTART_DELAY_MS);
    expect(startCalls).toHaveLength(4);
    expect(startCalls[3]?.continuous).toBe(false);

    // Transient error counter must not reset on "start".
    for (let i = 0; i < MAX_CONSECUTIVE_TRANSIENT_ERRORS - 1; i += 1) {
      emit("start", null);
      emit("error", { error: "busy", message: "Still busy" } as ExpoSpeechRecognitionErrorEvent);
      emit("end", null);
      jest.advanceTimersByTime(TRANSIENT_BACKOFF_MS[i] ?? 4000);
    }
    emit("start", null);
    emit("error", { error: "busy", message: "Still busy" } as ExpoSpeechRecognitionErrorEvent);
    expect(errors).toEqual(["Still busy"]);

    await engine.stopContinuous();
  });
});
