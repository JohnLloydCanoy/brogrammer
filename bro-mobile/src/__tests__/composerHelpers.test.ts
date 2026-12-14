import {
  getMicButtonPresentation,
  getPlansButtonAccessibilityLabel,
  shouldShowCharCounter,
  shouldShowDraftActions,
  shouldShowVoiceStatusRow,
  trySubmitComposerDraft,
} from "../services/composerHelpers";
import { getMicStatusPill } from "../services/voiceSignals";

describe("composerHelpers", () => {
  it("shows Clear (X) and Send whenever draft has non-whitespace text and no task is running", () => {
    expect(shouldShowDraftActions("check git status", false)).toBe(true);
    expect(shouldShowDraftActions("   ", false)).toBe(false);
    expect(shouldShowDraftActions("", false)).toBe(false);
    expect(shouldShowDraftActions("check git status", true)).toBe(false);
  });

  it("shows the character counter only when approaching or exceeding maxChars", () => {
    expect(shouldShowCharCounter(0, 500)).toBe(false);
    expect(shouldShowCharCounter(399, 500)).toBe(false);
    expect(shouldShowCharCounter(400, 500)).toBe(true);
    expect(shouldShowCharCounter(520, 500)).toBe(true);
    expect(shouldShowCharCounter(3199, 4000)).toBe(false);
    expect(shouldShowCharCounter(3200, 4000)).toBe(true);
    expect(shouldShowCharCounter(10, 0)).toBe(false);
  });

  it("shows the live voice status row whenever recorder or flow state is active", () => {
    expect(shouldShowVoiceStatusRow("idle", "normal", false)).toBe(false);
    expect(shouldShowVoiceStatusRow("listening", "normal", false)).toBe(true);
    expect(shouldShowVoiceStatusRow("paused", "normal", false)).toBe(true);
    expect(shouldShowVoiceStatusRow("loading_model", "normal", false)).toBe(true);
    expect(shouldShowVoiceStatusRow("idle", "confirm_send", false)).toBe(true);
    expect(shouldShowVoiceStatusRow("idle", "normal", true)).toBe(true);
  });

  it("formats accessible labels for the icon-only + plans button", () => {
    expect(getPlansButtonAccessibilityLabel(0)).toBe("Open conversation plans");
    expect(getPlansButtonAccessibilityLabel(3)).toBe("Open conversation plans (3)");
  });

  it("clears draft only when onSend returns true and preserves it on failure or validation error", () => {
    const sentMock = jest.fn().mockReturnValue(true);
    expect(
      trySubmitComposerDraft({
        draft: "  refactor auth middleware  ",
        mode: "agent",
        taskRunning: false,
        onSend: sentMock,
      }),
    ).toEqual({
      dispatched: true,
      shouldClearDraft: true,
      error: null,
    });
    expect(sentMock).toHaveBeenCalledWith("refactor auth middleware");

    const disconnectedMock = jest.fn().mockReturnValue(false);
    expect(
      trySubmitComposerDraft({
        draft: "run tests",
        mode: "agent",
        taskRunning: false,
        onSend: disconnectedMock,
      }),
    ).toEqual({
      dispatched: false,
      shouldClearDraft: false,
      error: "Not connected to laptop host. Draft kept.",
    });

    const invalidMock = jest.fn().mockReturnValue(true);
    const invalidOutcome = trySubmitComposerDraft({
      draft: "   ",
      mode: "agent",
      taskRunning: false,
      onSend: invalidMock,
    });
    expect(invalidOutcome.dispatched).toBe(false);
    expect(invalidOutcome.shouldClearDraft).toBe(false);
    expect(invalidOutcome.error).toEqual(expect.any(String));
    expect(invalidMock).not.toHaveBeenCalled();

    const busyOutcome = trySubmitComposerDraft({
      draft: "run tests",
      mode: "agent",
      taskRunning: true,
      onSend: sentMock,
    });
    expect(busyOutcome).toEqual({
      dispatched: false,
      shouldClearDraft: false,
      error: null,
    });
  });

  it("maps calm listening and all voice/recorder states onto mic button presentation", () => {
    const listeningPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(
      getMicButtonPresentation({
        micPill: listeningPill,
        voiceStatus: "listening",
        flowState: "normal",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toEqual({
      iconName: "mic",
      label: "Listening",
      accessibilityLabel: "Pause Mic",
      bgColor: "#022C22",
      ringColor: "#34D399",
      accentColor: "#34D399",
      disabled: false,
    });

    const pausedPill = getMicStatusPill({
      recorderStatus: "paused",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(
      getMicButtonPresentation({
        micPill: pausedPill,
        voiceStatus: "paused",
        flowState: "normal",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "mic-off",
      label: "Paused",
      accessibilityLabel: "Resume Mic",
      disabled: false,
    });

    const confirmSendPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "confirm_send",
      speaking: false,
      remainingSec: 8,
    });
    expect(
      getMicButtonPresentation({
        micPill: confirmSendPill,
        voiceStatus: "listening",
        flowState: "confirm_send",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "checkmark",
      label: "Confirm Send (8s)",
      accessibilityLabel: "Tap to confirm sending draft",
      disabled: false,
    });

    const confirmStopPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "confirm_stop",
      speaking: false,
      remainingSec: 5,
    });
    expect(
      getMicButtonPresentation({
        micPill: confirmStopPill,
        voiceStatus: "listening",
        flowState: "confirm_stop",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "hand-left",
      label: "Confirm Stop (5s)",
      accentColor: "#FB7185",
      disabled: false,
    });

    const speakingPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "normal",
      speaking: true,
      remainingSec: 0,
    });
    expect(
      getMicButtonPresentation({
        micPill: speakingPill,
        voiceStatus: "listening",
        flowState: "normal",
        speaking: true,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "volume-high",
      label: "Speaking",
      accessibilityLabel: "Tap to stop speaking",
      disabled: false,
    });

    const polishingPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "polishing_send",
      speaking: false,
      remainingSec: 0,
      polishing: true,
    });
    expect(
      getMicButtonPresentation({
        micPill: polishingPill,
        voiceStatus: "listening",
        flowState: "polishing_send",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "sparkles",
      label: "Polishing...",
    });

    const editPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "edit_instruction",
      speaking: false,
      remainingSec: 0,
    });
    expect(
      getMicButtonPresentation({
        micPill: editPill,
        voiceStatus: "listening",
        flowState: "edit_instruction",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "create",
      label: "Edit Mode",
    });

    const modelMenuPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "select_model",
      speaking: false,
      remainingSec: 6,
    });
    expect(
      getMicButtonPresentation({
        micPill: modelMenuPill,
        voiceStatus: "listening",
        flowState: "select_model",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "options",
      label: "Pick Model (6s)",
    });

    const loadingPill = getMicStatusPill({
      recorderStatus: "loading_model",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(
      getMicButtonPresentation({
        micPill: loadingPill,
        voiceStatus: "loading_model",
        flowState: "normal",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "hourglass",
      label: "Loading Mic",
      accessibilityLabel: "Loading Mic",
      disabled: true,
    });

    const idlePill = getMicStatusPill({
      recorderStatus: "idle",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(
      getMicButtonPresentation({
        micPill: idlePill,
        voiceStatus: "idle",
        flowState: "normal",
        speaking: false,
        hasToggleHandler: false,
      }),
    ).toMatchObject({
      iconName: "mic-off",
      label: "Mic Off",
      accessibilityLabel: "Start Mic",
      disabled: true,
    });
    expect(
      getMicButtonPresentation({
        micPill: idlePill,
        voiceStatus: "idle",
        flowState: "normal",
        speaking: false,
        hasToggleHandler: true,
      }),
    ).toMatchObject({
      iconName: "mic-off",
      accessibilityLabel: "Start Mic",
      disabled: false,
    });
  });
});
