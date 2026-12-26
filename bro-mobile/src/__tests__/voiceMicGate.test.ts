import { OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE } from "../constants/voiceAgentRules";
import {
  EXPO_GO_STT_NOTICE,
  LIVE_VOICE_NO_LLM_HINT,
  MODEL_DOWNLOADING_NOTICE,
  OFFLINE_PACK_MISSING_NOTICE,
  getLiveCancelAccessibilityLabel,
  resolveAutoListenDecision,
  resolveComposerBanner,
  resolveLiveCancelAction,
  resolveLiveRightButtonMode,
  resolveMicTapDecision,
  type LiveCancelInput,
  type MicTapInput,
} from "../services/voice/voiceMicGate";
import type { TerminalChatState } from "../types/protocol";

function makeTapInput(overrides: Partial<MicTapInput> = {}): MicTapInput {
  return {
    flowState: "normal",
    recorderStatus: "idle",
    isListening: false,
    nativeSttAvailable: true,
    nativeLlmAvailable: true,
    offlinePackMissing: false,
    activeModelId: "lfm2.5-1.2b",
    downloadInProgress: false,
    ...overrides,
  };
}

function makeCancelInput(overrides: Partial<LiveCancelInput> = {}): LiveCancelInput {
  return {
    draft: "",
    interimTranscript: "",
    isRestructuring: false,
    activeTaskId: null,
    activeProvider: "agy",
    activeChatState: null,
    ...overrides,
  };
}

function makeChatState(overrides: Partial<TerminalChatState> = {}): TerminalChatState {
  return {
    tab_id: "tab-1",
    meta: {
      provider: "agy",
      is_alternate_buffer: false,
    },
    turns: [],
    ...overrides,
  };
}

describe("voiceMicGate", () => {
  it("handles instant 0ms physical tap controls before any model/native checks", () => {
    expect(
      resolveMicTapDecision(
        makeTapInput({
          flowState: "confirm_send",
          nativeSttAvailable: false,
          activeModelId: null,
        }),
      ),
    ).toEqual({ action: "confirm_send" });

    expect(
      resolveMicTapDecision(
        makeTapInput({ flowState: "confirm_end_session" }),
      ),
    ).toEqual({ action: "confirm_end_session" });

    expect(
      resolveMicTapDecision(
        makeTapInput({ isListening: true, recorderStatus: "listening" }),
      ),
    ).toEqual({ action: "pause" });
  });

  it("surfaces Expo Go STT notice and starts non-blockingly when no local LLM is ready", () => {
    expect(
      resolveMicTapDecision(
        makeTapInput({ nativeSttAvailable: false, activeModelId: null }),
      ),
    ).toEqual({
      action: "notice",
      tone: "error",
      message: EXPO_GO_STT_NOTICE,
    });

    expect(
      resolveMicTapDecision(
        makeTapInput({ nativeLlmAvailable: false, activeModelId: null }),
      ),
    ).toEqual({
      action: "start",
      notice: LIVE_VOICE_NO_LLM_HINT,
    });
  });

  it("guides missing offline speech pack, active downloads, and fallback LLM hint", () => {
    expect(
      resolveMicTapDecision(makeTapInput({ offlinePackMissing: true })),
    ).toEqual({
      action: "prompt_offline_pack",
      tone: "warning",
      message: OFFLINE_PACK_MISSING_NOTICE,
    });

    expect(
      resolveMicTapDecision(
        makeTapInput({ downloadInProgress: true, activeModelId: null }),
      ),
    ).toEqual({
      action: "notice",
      tone: "info",
      message: MODEL_DOWNLOADING_NOTICE,
    });

    expect(
      resolveMicTapDecision(makeTapInput({ activeModelId: null })),
    ).toEqual({
      action: "start",
      notice: LIVE_VOICE_NO_LLM_HINT,
    });

    expect(
      resolveMicTapDecision(
        makeTapInput({ activeModelId: null, recorderStatus: "paused" }),
      ),
    ).toEqual({
      action: "resume",
      notice: LIVE_VOICE_NO_LLM_HINT,
    });

    expect(
      resolveMicTapDecision(makeTapInput({ recorderStatus: "paused" })),
    ).toEqual({ action: "resume" });

    expect(resolveMicTapDecision(makeTapInput())).toEqual({ action: "start" });
  });

  it("resolves composer banner priority and stays silent when idle", () => {
    expect(
      resolveComposerBanner({
        validationError: null,
        voiceError: null,
        modelLoadError: null,
        offlinePackMissing: false,
        voiceNotice: null,
        flowState: "normal",
      }),
    ).toBeNull();

    expect(
      resolveComposerBanner({
        validationError: "Prompt too long",
        terminalError: "Model switch failed",
        voiceError: "Mic error",
        modelLoadError: "Load failed",
        offlinePackMissing: true,
        voiceNotice: "Draft updated",
        flowState: "confirm_send",
      }),
    ).toEqual({ tone: "error", message: "Prompt too long" });

    expect(
      resolveComposerBanner({
        validationError: null,
        terminalError: "Model switch failed",
        voiceError: "Mic error",
        modelLoadError: "Load failed",
        offlinePackMissing: true,
        voiceNotice: "Draft updated",
        flowState: "normal",
      }),
    ).toEqual({
      tone: "error",
      message: "Model switch failed",
      actionLabel: "Dismiss",
      actionKind: "dismiss_terminal_error",
    });

    expect(
      resolveComposerBanner({
        validationError: null,
        voiceError: "Mic error",
        modelLoadError: "Load failed",
        offlinePackMissing: true,
        offlinePackReason: "pack_missing",
        offlinePackStatus: "Offline model download has been scheduled.",
        voiceNotice: "Draft updated",
        flowState: "normal",
      }),
    ).toEqual({
      tone: "warning",
      message: "Offline model download has been scheduled.",
      actionLabel: "Install Offline Speech Pack",
      actionKind: "install_offline_pack",
    });

    expect(
      resolveComposerBanner({
        validationError: null,
        voiceError: null,
        modelLoadError: null,
        offlinePackMissing: true,
        offlinePackReason: "unsupported",
        voiceNotice: null,
        flowState: "normal",
      }),
    ).toEqual({
      tone: "warning",
      message: OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE,
      actionLabel: "Open Settings",
      actionKind: "open_settings",
    });

    expect(
      resolveComposerBanner({
        validationError: null,
        voiceError: null,
        modelLoadError: "Failed to load GGUF",
        offlinePackMissing: false,
        voiceNotice: null,
        flowState: "normal",
      }),
    ).toEqual({
      tone: "error",
      message: "Failed to load GGUF",
      actionLabel: "Resources Settings",
      actionKind: "open_settings",
    });

    expect(
      resolveComposerBanner({
        validationError: null,
        voiceError: null,
        modelLoadError: null,
        offlinePackMissing: false,
        voiceNotice: "Confirm send?",
        flowState: "confirm_send",
      }),
    ).toEqual({
      tone: "warning",
      message: "Confirm send?",
      actionLabel: "Cancel",
      actionKind: "cancel_confirm",
    });

    expect(
      resolveComposerBanner({
        validationError: null,
        voiceError: null,
        modelLoadError: null,
        offlinePackMissing: false,
        voiceNotice: "Draft updated",
        flowState: "normal",
      }),
    ).toEqual({
      tone: "info",
      message: "Draft updated",
    });
  });

  it("resolves Auto-Listen startup with or without a downloaded local LLM", () => {
    expect(
      resolveAutoListenDecision({
        nativeSttAvailable: true,
        nativeLlmAvailable: true,
        offlinePackMissing: false,
        activeModelId: "lfm2.5-1.2b",
        downloadInProgress: false,
      }),
    ).toEqual({ action: "start", warmLlm: true });

    expect(
      resolveAutoListenDecision({
        nativeSttAvailable: true,
        nativeLlmAvailable: true,
        offlinePackMissing: false,
        activeModelId: null,
        downloadInProgress: false,
      }),
    ).toEqual({
      action: "start",
      warmLlm: false,
      notice: LIVE_VOICE_NO_LLM_HINT,
    });

    expect(
      resolveAutoListenDecision({
        nativeSttAvailable: true,
        nativeLlmAvailable: false,
        offlinePackMissing: false,
        activeModelId: null,
        downloadInProgress: false,
      }),
    ).toEqual({
      action: "start",
      warmLlm: false,
      notice: LIVE_VOICE_NO_LLM_HINT,
    });

    expect(
      resolveAutoListenDecision({
        nativeSttAvailable: false,
        nativeLlmAvailable: true,
        offlinePackMissing: false,
        activeModelId: "lfm2.5-1.2b",
        downloadInProgress: false,
      }),
    ).toEqual({
      action: "notice",
      tone: "error",
      message: EXPO_GO_STT_NOTICE,
    });

    expect(
      resolveAutoListenDecision({
        nativeSttAvailable: true,
        nativeLlmAvailable: true,
        offlinePackMissing: true,
        activeModelId: "lfm2.5-1.2b",
        downloadInProgress: false,
      }),
    ).toEqual({
      action: "notice",
      tone: "warning",
      message: OFFLINE_PACK_MISSING_NOTICE,
    });

    expect(
      resolveAutoListenDecision({
        nativeSttAvailable: true,
        nativeLlmAvailable: true,
        offlinePackMissing: false,
        activeModelId: null,
        downloadInProgress: true,
      }),
    ).toEqual({
      action: "notice",
      tone: "info",
      message: MODEL_DOWNLOADING_NOTICE,
    });
  });

  it("resolves live X cancel action across draft, active command, and idle states", () => {
    const loadingState = makeChatState({
      turns: [{ id: "t1", input: "explain", output: { kind: "loading", activity: "Thinking" } }],
    });

    // Draft / interim / restructuring always clear draft first even when a command is running.
    expect(
      resolveLiveCancelAction(
        makeCancelInput({ draft: "hello", activeTaskId: "task-1", activeChatState: loadingState }),
      ),
    ).toBe("clear_draft");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({ interimTranscript: "run", activeChatState: loadingState }),
      ),
    ).toBe("clear_draft");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({ isRestructuring: true, activeChatState: loadingState }),
      ),
    ).toBe("clear_draft");

    // Whitespace-only draft/interim must not trigger clear_draft.
    expect(
      resolveLiveCancelAction(makeCancelInput({ draft: "   ", interimTranscript: "\t" })),
    ).toBe("end_live");

    // Empty prompt box with active task, loading latest turn, or shell alternate buffer cancels command.
    expect(resolveLiveCancelAction(makeCancelInput({ activeTaskId: "task-1" }))).toBe(
      "cancel_command",
    );
    expect(resolveLiveCancelAction(makeCancelInput({ activeChatState: loadingState }))).toBe(
      "cancel_command",
    );
    expect(
      resolveLiveCancelAction(
        makeCancelInput({
          activeProvider: "shell",
          activeChatState: makeChatState({
            meta: { provider: "shell", is_alternate_buffer: true },
          }),
        }),
      ),
    ).toBe("cancel_command");

    // Empty prompt box while idle ends live session without sending Ctrl+C.
    expect(resolveLiveCancelAction(makeCancelInput({ activeChatState: null }))).toBe("end_live");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({
          activeChatState: makeChatState({
            turns: [{ id: "t0", input: "agy", output: { kind: "startup", text: "ready" } }],
          }),
        }),
      ),
    ).toBe("end_live");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({
          activeChatState: makeChatState({
            turns: [
              { id: "t1", input: "hi", output: { kind: "output", format: "markdown", text: "Done." } },
            ],
          }),
        }),
      ),
    ).toBe("end_live");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({
          activeProvider: "agy",
          activeChatState: makeChatState({
            meta: { provider: "agy", is_alternate_buffer: true },
          }),
        }),
      ),
    ).toBe("end_live");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({
          activeChatState: makeChatState({
            active_interaction: {
              kind: "choice",
              title: "Pick one",
              options: [{ label: "A", sequences: ["\r"] }],
            },
          }),
        }),
      ),
    ).toBe("end_live");
    expect(
      resolveLiveCancelAction(
        makeCancelInput({
          activeProvider: "shell",
          activeChatState: makeChatState({
            meta: { provider: "shell", is_alternate_buffer: false },
          }),
        }),
      ),
    ).toBe("end_live");

    expect(getLiveCancelAccessibilityLabel("clear_draft")).toBe("Clear voice draft");
    expect(getLiveCancelAccessibilityLabel("cancel_command")).toBe("Cancel active command");
    expect(getLiveCancelAccessibilityLabel("end_live")).toBe("End live voice session");
  });

  it("switches the live right button between Send and Cancel based on send mode and draft", () => {
    expect(
      resolveLiveRightButtonMode({ sendMode: "auto", draft: "hello", interimTranscript: "world" }),
    ).toBe("cancel");
    expect(
      resolveLiveRightButtonMode({ sendMode: "safe", draft: "", interimTranscript: "" }),
    ).toBe("cancel");
    expect(
      resolveLiveRightButtonMode({ sendMode: "safe", draft: "   ", interimTranscript: "\t" }),
    ).toBe("cancel");
    expect(
      resolveLiveRightButtonMode({ sendMode: "safe", draft: "run tests", interimTranscript: "" }),
    ).toBe("send");
    expect(
      resolveLiveRightButtonMode({ sendMode: "safe", draft: "", interimTranscript: "open file" }),
    ).toBe("send");
  });
});
