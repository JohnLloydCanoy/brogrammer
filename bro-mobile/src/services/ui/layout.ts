export interface KeyboardAvoidingConfig {
  behavior: "padding" | "height" | "position";
  keyboardVerticalOffset: number;
}

export interface SafeAreaPadding {
  paddingTop: number;
  paddingBottom: number;
}

export function getKeyboardAvoidingConfig(_platform: string): KeyboardAvoidingConfig {
  // React Native 0.88 KeyboardAvoidingView with "padding" adds exact IME clearance on
  // Android edge-to-edge without double-padding when adjustResize shrinks the window.
  return {
    behavior: "padding",
    keyboardVerticalOffset: 0,
  };
}

export function getSafeAreaPadding(
  platform: string,
  statusBarHeight?: number | null,
): SafeAreaPadding {
  if (platform === "android") {
    const topBase =
      typeof statusBarHeight === "number" && statusBarHeight > 0 ? statusBarHeight : 36;
    return {
      paddingTop: topBase + 10,
      paddingBottom: 16,
    };
  }
  if (platform === "ios") {
    return {
      paddingTop: 52,
      paddingBottom: 20,
    };
  }
  return {
    paddingTop: 24,
    paddingBottom: 16,
  };
}

export function getKeyboardAwareBottomPadding(
  baseBottom: number,
  keyboardVisible: boolean,
): number {
  return keyboardVisible ? 0 : Math.max(0, baseBottom);
}

export interface LivePromptBoxLayout {
  boxMaxHeight: number;
  scrollMaxHeight: number;
}

export function getLivePromptBoxLayout(expanded: boolean): LivePromptBoxLayout {
  return expanded
    ? { boxMaxHeight: 280, scrollMaxHeight: 264 }
    : { boxMaxHeight: 112, scrollMaxHeight: 96 };
}
