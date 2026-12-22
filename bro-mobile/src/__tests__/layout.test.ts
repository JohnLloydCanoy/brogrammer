import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "../services/ui/layout";

describe("keyboard-aware and safe-area layout helpers", () => {
  it("returns padding behavior for Android and iOS KeyboardAvoidingView", () => {
    expect(getKeyboardAvoidingConfig("android")).toEqual({
      behavior: "padding",
      keyboardVerticalOffset: 0,
    });
    expect(getKeyboardAvoidingConfig("ios")).toEqual({
      behavior: "padding",
      keyboardVerticalOffset: 0,
    });
  });

  it("computes safe-area padding across Android, iOS, and fallback platforms", () => {
    expect(getSafeAreaPadding("android", 28)).toEqual({
      paddingTop: 38,
      paddingBottom: 16,
    });
    expect(getSafeAreaPadding("android")).toEqual({
      paddingTop: 46,
      paddingBottom: 16,
    });
    expect(getSafeAreaPadding("ios")).toEqual({
      paddingTop: 52,
      paddingBottom: 20,
    });
    expect(getSafeAreaPadding("web")).toEqual({
      paddingTop: 24,
      paddingBottom: 16,
    });
  });

  it("collapses bottom inset padding while keyboard is visible", () => {
    expect(getKeyboardAwareBottomPadding(16, false)).toBe(16);
    expect(getKeyboardAwareBottomPadding(16, true)).toBe(0);
    expect(getKeyboardAwareBottomPadding(-4, false)).toBe(0);
  });
});
