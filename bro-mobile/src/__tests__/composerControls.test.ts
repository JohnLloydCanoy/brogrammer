import {
  COMPOSER_MIC_CONTROL,
  COMPOSER_RIGHT_ACTIONS,
  COMPOSER_RIGHT_ACTION_BY_ID,
  isComposerSpeakingMode,
  resolvePrimaryComposerControl,
  shouldShowClearControl,
} from "../constants/composerControls";

describe("composerControls constants", () => {
  it("defines clear, send, and stop controls in order", () => {
    expect(COMPOSER_RIGHT_ACTIONS.map((item) => item.id)).toEqual(["clear", "send", "stop"]);
    expect(COMPOSER_RIGHT_ACTION_BY_ID.clear.icon).toBe("close");
    expect(COMPOSER_RIGHT_ACTION_BY_ID.send.icon).toBe("arrow-up");
    expect(COMPOSER_RIGHT_ACTION_BY_ID.stop.icon).toBe("stop");
  });

  it("detects Speaking Mode vs Typing Mode accurately", () => {
    expect(
      isComposerSpeakingMode({
        voiceStatus: "listening",
        voiceFlowState: "normal",
        speaking: false,
      }),
    ).toBe(true);
    expect(
      isComposerSpeakingMode({
        voiceStatus: "paused",
        voiceFlowState: "confirm_send",
        speaking: false,
      }),
    ).toBe(true);
    expect(
      isComposerSpeakingMode({
        voiceStatus: "paused",
        voiceFlowState: "normal",
        speaking: true,
      }),
    ).toBe(true);
    expect(
      isComposerSpeakingMode({
        voiceStatus: "paused",
        voiceFlowState: "normal",
        speaking: false,
      }),
    ).toBe(false);
    expect(
      isComposerSpeakingMode({
        voiceStatus: "idle",
        voiceFlowState: "normal",
        speaking: false,
      }),
    ).toBe(false);
  });

  it("keeps Mic in Speaking Mode even with a draft, shows Send in Typing Mode, and Stop when running", () => {
    const speakingWithDraft = {
      taskRunning: false,
      draft: "dictated prompt",
      voiceStatus: "listening" as const,
      voiceFlowState: "normal" as const,
      speaking: false,
    };
    expect(resolvePrimaryComposerControl(speakingWithDraft)).toBe("mic");
    expect(shouldShowClearControl(speakingWithDraft)).toBe(false);

    const confirmSend = {
      taskRunning: false,
      draft: "dictated prompt",
      voiceStatus: "paused" as const,
      voiceFlowState: "confirm_send" as const,
      speaking: false,
    };
    expect(resolvePrimaryComposerControl(confirmSend)).toBe("mic");
    expect(shouldShowClearControl(confirmSend)).toBe(false);

    const typingEmpty = {
      taskRunning: false,
      draft: "   ",
      voiceStatus: "paused" as const,
      voiceFlowState: "normal" as const,
      speaking: false,
    };
    expect(resolvePrimaryComposerControl(typingEmpty)).toBe("mic");
    expect(shouldShowClearControl(typingEmpty)).toBe(false);

    const typingWithDraft = {
      taskRunning: false,
      draft: "npm test",
      voiceStatus: "paused" as const,
      voiceFlowState: "normal" as const,
      speaking: false,
    };
    expect(resolvePrimaryComposerControl(typingWithDraft)).toBe("send");
    expect(shouldShowClearControl(typingWithDraft)).toBe(true);

    const runningTask = {
      taskRunning: true,
      draft: "npm test",
      voiceStatus: "paused" as const,
      voiceFlowState: "normal" as const,
      speaking: false,
    };
    expect(resolvePrimaryComposerControl(runningTask)).toBe("stop");
    expect(shouldShowClearControl(runningTask)).toBe(false);
  });

  it("defines mic icon size, state icons, and accessibility labels", () => {
    expect(COMPOSER_MIC_CONTROL.id).toBe("mic");
    expect(COMPOSER_MIC_CONTROL.iconSize).toBe(20);
    expect(COMPOSER_MIC_CONTROL.icons.active).toBe("mic");
    expect(COMPOSER_MIC_CONTROL.icons.paused).toBe("mic-off");
    expect(COMPOSER_MIC_CONTROL.accessibilityLabels.confirmSend).toBe(
      "Tap to confirm sending draft",
    );
  });
});
