import {
  COMPOSER_PLUS_ACTIONS,
  getVisibleComposerPlusActions,
} from "../constants/composerActions";

describe("composerActions constants", () => {
  it("defines folder and plan options in order", () => {
    expect(COMPOSER_PLUS_ACTIONS.map((item) => item.id)).toEqual(["files", "plans"]);
    expect(COMPOSER_PLUS_ACTIONS.map((item) => item.label)).toEqual([
      "Project Files",
      "Plans",
    ]);
  });

  it("shows Project Files and Plans in agent mode when both handlers exist", () => {
    const options = getVisibleComposerPlusActions("agent", {
      files: true,
      plans: true,
    });
    expect(options.map((item) => item.id)).toEqual(["files", "plans"]);
  });

  it("shows only Project Files in shell mode when both handlers exist", () => {
    const options = getVisibleComposerPlusActions("shell", {
      files: true,
      plans: true,
    });
    expect(options.map((item) => item.id)).toEqual(["files"]);
  });

  it("filters out options whose handlers are unavailable", () => {
    expect(
      getVisibleComposerPlusActions("agent", { files: false, plans: true }).map((i) => i.id),
    ).toEqual(["plans"]);
    expect(
      getVisibleComposerPlusActions("agent", { files: true, plans: false }).map((i) => i.id),
    ).toEqual(["files"]);
    expect(
      getVisibleComposerPlusActions("shell", { files: false, plans: true }),
    ).toEqual([]);
  });
});
