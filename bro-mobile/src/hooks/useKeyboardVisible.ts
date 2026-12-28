import { useEffect, useState } from "react";
import { Keyboard, Platform, StatusBar } from "react-native";
import {
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
  type SafeAreaPadding,
} from "../services/ui/layout";

export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, () => setVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return visible;
}

export interface BottomInsetMetrics {
  bottomInset: number;
  safeArea: SafeAreaPadding;
  keyboardVisible: boolean;
}

/** Return safe-area metrics and keyboard-aware bottom padding for screens and modals. */
export function useBottomInset(): BottomInsetMetrics {
  const keyboardVisible = useKeyboardVisible();
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);
  const bottomInset = getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);
  return { bottomInset, safeArea, keyboardVisible };
}
