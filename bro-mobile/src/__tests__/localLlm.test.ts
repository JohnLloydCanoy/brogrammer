jest.mock("react-native", () => ({
  NativeModules: {},
  TurboModuleRegistry: { get: jest.fn(() => null) },
}));

import { getLocalModelById } from "../constants/localModels";
import { buildVoiceLiveStateSnapshot } from "../constants/voiceAgentRules";
import {
  DEFAULT_LLM_KV_CACHE_TYPE,
  DEFAULT_LLM_N_BATCH,
  DEFAULT_LLM_N_CTX,
  DEFAULT_LLM_N_GPU_LAYERS,
  DEFAULT_LLM_N_THREADS,
  LLM_BACKGROUND_UNLOAD_GRACE_MS,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  LocalLlmEngine,
  createLlmBackgroundUnloadScheduler,
  isNativeLlmAvailable,
  type LlamaInitParams,
  type LlamaLikeContext,
} from "../services/speech/localLlm";

describe("localLlm", () => {
  const defaultModel = getLocalModelById("lfm2.5-1.2b");
  const qwenModel = getLocalModelById("qwen2.5-1.5b");

  it("detects RNLlama availability across TurboModules, NativeModules, and Expo Go", () => {
    expect(
      isNativeLlmAvailable({
        nativeModules: {},
        turboModuleRegistry: { get: () => null },
      }),
    ).toBe(false);
    expect(
      isNativeLlmAvailable({
        nativeModules: { RNLlama: {} },
        turboModuleRegistry: { get: () => null },
      }),
    ).toBe(true);
    expect(
      isNativeLlmAvailable({
        nativeModules: {},
        turboModuleRegistry: { get: (name) => (name === "RNLlama" ? {} : null) },
      }),
    ).toBe(true);
  });

  it("fails explicitly in Expo Go when native module is unavailable", async () => {
    const engine = new LocalLlmEngine({
      isNativeAvailable: () => false,
    });
    expect(engine.getStatus()).toBe("unloaded");
    await expect(
      engine.ensureLoaded(defaultModel, "file:///documents/local-llm/model.gguf"),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(engine.getStatus()).toBe("error");
  });

  it("lazy-loads with q8_0 KV cache, deduplicates concurrent loads, and unloads cleanly", async () => {
    const initCalls: LlamaInitParams[] = [];
    const release = jest.fn(async () => undefined);
    const completion = jest.fn(async () => ({
      text: '{"actions":[{"type":"no_op"}]}',
    }));
    const ctx: LlamaLikeContext = { completion, release };

    const initLlama = jest.fn(async (params: LlamaInitParams) => {
      initCalls.push(params);
      return ctx;
    });

    const engine = new LocalLlmEngine({
      isNativeAvailable: () => true,
      initLlama,
    });

    await Promise.all([
      engine.ensureLoaded(defaultModel, "file:///lfm.gguf"),
      engine.ensureLoaded(defaultModel, "file:///lfm.gguf"),
    ]);

    expect(initCalls).toHaveLength(1);
    expect(initCalls[0]).toEqual({
      model: "file:///lfm.gguf",
      n_ctx: DEFAULT_LLM_N_CTX,
      n_threads: DEFAULT_LLM_N_THREADS,
      n_batch: DEFAULT_LLM_N_BATCH,
      cache_type_k: DEFAULT_LLM_KV_CACHE_TYPE,
      cache_type_v: DEFAULT_LLM_KV_CACHE_TYPE,
      n_gpu_layers: DEFAULT_LLM_N_GPU_LAYERS,
      use_mlock: false,
    });
    expect(engine.getStatus()).toBe("ready");
    expect(engine.getLoadedModelId()).toBe(defaultModel.id);

    // Switching models unloads the previous context first.
    await engine.ensureLoaded(qwenModel, "file:///qwen.gguf");
    expect(release).toHaveBeenCalledTimes(1);
    expect(engine.getLoadedModelId()).toBe(qwenModel.id);

    await engine.unload();
    expect(release).toHaveBeenCalledTimes(2);
    expect(engine.getStatus()).toBe("unloaded");
    expect(engine.getLoadedModelId()).toBeNull();
  });

  it("runs GBNF-constrained action and confirmation inference and validates outputs", async () => {
    const completion = jest
      .fn()
      .mockResolvedValueOnce({
        text: '{"actions":[{"type":"open_modal","modal":"files"}]}',
      })
      .mockResolvedValueOnce({
        text: '{"decision":"approve"}',
      })
      .mockResolvedValueOnce({
        text: "invalid json",
      });

    const engine = new LocalLlmEngine({
      isNativeAvailable: () => true,
      initLlama: async () => ({
        completion,
        release: async () => undefined,
      }),
    });

    await engine.ensureLoaded(defaultModel, "file:///lfm.gguf");

    const snapshot = buildVoiceLiveStateSnapshot({
      mode: "agent",
      agentMode: "safe",
      draft: "",
      activeModal: "none",
      speakerMuted: false,
      taskRunning: false,
      awaitingConfirm: "none",
      contextFiles: ["bro-mobile/App.tsx"],
      transcript: "open files",
    });

    const actionsRes = await engine.inferActions(snapshot, "open files");
    expect(actionsRes).toEqual({
      ok: true,
      actions: [{ type: "open_modal", modal: "files" }],
    });
    expect(completion.mock.calls[0][0].grammar).toContain("open-modal");
    expect(completion.mock.calls[0][0].prompt).toContain("<|startoftext|><|im_start|>system");

    const confirmRes = await engine.inferConfirmation("send_message", "run tests", "go ahead");
    expect(confirmRes).toEqual({ ok: true, decision: "approve" });
    expect(completion.mock.calls[1][0].grammar).toContain('"approve"');

    const badRes = await engine.inferActions(snapshot, "broken");
    expect(badRes.ok).toBe(false);
  });

  it("runs inferLiveVoice with dynamic bounded n_predict and parses send/no_op responses", async () => {
    const completion = jest
      .fn()
      .mockResolvedValueOnce({
        text: '{"intent":"send","output":"Fix ChatScreen.tsx overlap."}',
      })
      .mockResolvedValueOnce({
        text: '{"intent":"no_op","output":""}',
      });

    const engine = new LocalLlmEngine({
      isNativeAvailable: () => true,
      initLlama: async () => ({
        completion,
        release: async () => undefined,
      }),
    });

    await engine.ensureLoaded(defaultModel, "file:///lfm.gguf");

    const shortRes = await engine.inferLiveVoice({
      input: "fix chat screen overlap",
      draft: "",
      provider: "agy",
      contextFiles: ["bro-mobile/src/screens/ChatScreen.tsx"],
    });
    expect(shortRes).toEqual({
      ok: true,
      result: { intent: "send", output: "Fix ChatScreen.tsx overlap." },
    });
    expect(completion.mock.calls[0][0].n_predict).toBe(24);
    expect(completion.mock.calls[0][0].temperature).toBe(0);

    const longInput = "a".repeat(500);
    const noiseRes = await engine.inferLiveVoice({
      input: longInput,
      draft: "",
      provider: "shell",
    });
    expect(noiseRes).toEqual({
      ok: true,
      result: { intent: "no_op", output: "" },
    });
    expect(completion.mock.calls[1][0].n_predict).toBe(112);
    expect(completion.mock.calls[1][0].temperature).toBe(0);
  });

  it("runs grammar-free plain-text polishLiveTranscript and forwards cancelActive to stopCompletion", async () => {
    const stopCompletion = jest.fn(async () => undefined);
    const completion = jest
      .fn()
      .mockResolvedValueOnce({
        text: "In short explanation, what is the project all about?",
      })
      .mockResolvedValueOnce({
        text: "NOOP",
      });

    const engine = new LocalLlmEngine({
      isNativeAvailable: () => true,
      initLlama: async () => ({
        completion,
        stopCompletion,
        release: async () => undefined,
      }),
    });

    await engine.ensureLoaded(defaultModel, "file:///lfm.gguf");

    const polished = await engine.polishLiveTranscript({
      input: "Insured explanation and easy to understand. Is the projects old about?",
      draft: "",
      provider: "agy",
    });
    expect(polished).toEqual({
      ok: true,
      result: {
        intent: "send",
        output: "In short explanation, what is the project all about?",
      },
    });
    expect(completion.mock.calls[0][0].grammar).toBeUndefined();
    expect(completion.mock.calls[0][0].temperature).toBe(0);
    expect(completion.mock.calls[0][0].stop).toContain("\n");

    const noise = await engine.polishLiveTranscript({
      input: "cough tv noise",
      draft: "",
      provider: "agy",
    });
    expect(noise).toEqual({
      ok: true,
      result: { intent: "no_op", output: "" },
    });

    await engine.cancelActive();
    expect(stopCompletion).toHaveBeenCalledTimes(1);
  });

  it("streams accumulated onToken chunks during polishLiveTranscript and keeps 1-arg completion when omitted", async () => {
    const completion = jest.fn(
      async (
        _params: { prompt: string },
        cb?: (data: { token: string }) => void,
      ) => {
        cb?.({ token: "Fix " });
        cb?.({ token: "" });
        cb?.({ token: "the bug." });
        return { text: "Fix the bug." };
      },
    );

    const engine = new LocalLlmEngine({
      isNativeAvailable: () => true,
      initLlama: async () => ({
        completion,
        release: async () => undefined,
      }),
    });

    await engine.ensureLoaded(defaultModel, "file:///lfm.gguf");

    const streamed: string[] = [];
    const res = await engine.polishLiveTranscript(
      { input: "fix bug", draft: "", provider: "agy" },
      { onToken: (acc) => streamed.push(acc) },
    );
    expect(res).toEqual({
      ok: true,
      result: { intent: "send", output: "Fix the bug." },
    });
    expect(streamed).toEqual(["Fix ", "Fix the bug."]);
    expect(completion.mock.calls[0]).toHaveLength(2);

    await engine.polishLiveTranscript({
      input: "fix bug",
      draft: "",
      provider: "agy",
    });
    expect(completion.mock.calls[1]).toHaveLength(1);
  });

  it("tracks isBusy accurately across pending, resolved, and rejected completions", async () => {
    let resolveFirst: ((v: { text: string }) => void) | undefined;
    let rejectSecond: ((err: Error) => void) | undefined;
    const completion = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ text: string }>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<{ text: string }>((_resolve, reject) => {
            rejectSecond = reject;
          }),
      );

    const engine = new LocalLlmEngine({
      isNativeAvailable: () => true,
      initLlama: async () => ({
        completion,
        release: async () => undefined,
      }),
    });

    expect(engine.isBusy()).toBe(false);
    await engine.ensureLoaded(defaultModel, "file:///lfm.gguf");
    expect(engine.isBusy()).toBe(false);

    const firstPromise = engine.polishLiveTranscript({
      input: "fix bug",
      draft: "",
      provider: "agy",
    });
    expect(engine.isBusy()).toBe(true);
    await Promise.resolve();
    expect(resolveFirst).toBeDefined();
    resolveFirst?.({ text: "Fix the bug." });
    await firstPromise;
    expect(engine.isBusy()).toBe(false);

    const secondPromise = engine.complete({
      systemPrompt: "sys",
      userMessage: "usr",
    });
    expect(engine.isBusy()).toBe(true);
    await Promise.resolve();
    expect(rejectSecond).toBeDefined();
    rejectSecond?.(new Error("boom"));
    await expect(secondPromise).rejects.toThrow("boom");
    expect(engine.isBusy()).toBe(false);
  });

  it("defers background LLM unload by 60s, ignores inactive, and cancels on return to active", () => {
    expect(LLM_BACKGROUND_UNLOAD_GRACE_MS).toBe(60_000);
    jest.useFakeTimers();
    try {
      const onUnload = jest.fn();
      const scheduler = createLlmBackgroundUnloadScheduler(onUnload);

      // `inactive` (overlays, notification shade, permission sheets) never unloads.
      scheduler.handleAppStateChange("inactive");
      expect(scheduler.isPending()).toBe(false);
      jest.advanceTimersByTime(LLM_BACKGROUND_UNLOAD_GRACE_MS + 1_000);
      expect(onUnload).not.toHaveBeenCalled();

      // Returning to `active` within the grace period cancels the unload.
      scheduler.handleAppStateChange("background");
      expect(scheduler.isPending()).toBe(true);
      jest.advanceTimersByTime(LLM_BACKGROUND_UNLOAD_GRACE_MS - 1_000);
      scheduler.handleAppStateChange("active");
      expect(scheduler.isPending()).toBe(false);
      jest.advanceTimersByTime(LLM_BACKGROUND_UNLOAD_GRACE_MS);
      expect(onUnload).not.toHaveBeenCalled();

      // Staying in `background` for the full grace period unloads exactly once.
      scheduler.handleAppStateChange("background");
      scheduler.handleAppStateChange("background");
      jest.advanceTimersByTime(LLM_BACKGROUND_UNLOAD_GRACE_MS);
      expect(onUnload).toHaveBeenCalledTimes(1);

      // Explicit cancel/dispose stops pending unload.
      scheduler.handleAppStateChange("background");
      scheduler.cancel();
      expect(scheduler.isPending()).toBe(false);
      scheduler.handleAppStateChange("background");
      scheduler.dispose();
      jest.advanceTimersByTime(LLM_BACKGROUND_UNLOAD_GRACE_MS);
      expect(onUnload).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
