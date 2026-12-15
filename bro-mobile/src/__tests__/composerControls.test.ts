import {
  COMPOSER_MIC_CONTROL,
  COMPOSER_RIGHT_ACTIONS,
  getVisibleComposerRightActions,
} from "../constants/composerControls";

describe("composerControls constants", () => {
  it("defines clear, send, and stop controls in order", () => {
    expect(COMPOSER_RIGHT_ACTIONS.map((item) => item.id)).toEqual(["clear", "send", "stop"]);
    expect(COMPOSER_RIGHT_ACTIONS.map((item) => item.icon)).toEqual([
      "close",
      "arrow-up",
      "stop",
    ]);
    expect(COMPOSER_RIGHT_ACTIONS.map((item) => item.accessibilityLabel)).toEqual([
      "Clear draft",
      "Send prompt",
      "Cancel running task",
    ]);
  });

  it("filters visible right-side actions by draft and running state", () => {
    expect(
      getVisibleComposerRightActions({ showDraftActions: false, taskRunning: false }),
    ).toEqual([]);
    expect(
      getVisibleComposerRightActions({ showDraftActions: true, taskRunning: false }).map(
        (item) => item.id,
      ),
    ).toEqual(["clear", "send"]);
    expect(
      getVisibleComposerRightActions({ showDraftActions: false, taskRunning: true }).map(
        (item) => item.id,
      ),
    ).toEqual(["stop"]);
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
