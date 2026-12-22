import {
  COMPOSER_PLUS_ACTIONS,
  getVisibleComposerPlusActions,
} from "../constants/composerActions";

describe("composerActions constants", () => {
  it("defines folder, plan, image, and file options in order", () => {
    expect(COMPOSER_PLUS_ACTIONS.map((item) => item.id)).toEqual([
      "files",
      "plans",
      "image",
      "file",
    ]);
    expect(COMPOSER_PLUS_ACTIONS.map((item) => item.label)).toEqual([
      "Project Files",
      "Plans",
      "Image",
      "File",
    ]);
  });

  it("shows all options in agent mode when handlers exist", () => {
    const options = getVisibleComposerPlusActions("agent", {
      files: true,
      plans: true,
      image: true,
      file: true,
    });
    expect(options.map((item) => item.id)).toEqual(["files", "plans", "image", "file"]);
  });

  it("shows only Project Files in shell mode when all handlers exist", () => {
    const options = getVisibleComposerPlusActions("shell", {
      files: true,
      plans: true,
      image: true,
      file: true,
    });
    expect(options.map((item) => item.id)).toEqual(["files"]);
  });

  it("filters out options whose handlers are unavailable", () => {
    expect(
      getVisibleComposerPlusActions("agent", {
        files: false,
        plans: true,
        image: false,
        file: false,
      }).map((i) => i.id),
    ).toEqual(["plans"]);
    expect(
      getVisibleComposerPlusActions("agent", {
        files: true,
        plans: false,
        image: true,
        file: true,
      }).map((i) => i.id),
    ).toEqual(["files", "image", "file"]);
    expect(
      getVisibleComposerPlusActions("shell", {
        files: false,
        plans: true,
        image: true,
        file: true,
      }),
    ).toEqual([]);
  });
});
