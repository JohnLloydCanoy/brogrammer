import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Octicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import { PixelGridBackground } from "../home/PixelGridBackground";
import { SettingsGorillaMark } from "../settings/SettingsPixelControls";

export interface SideDrawerProps {
  visible: boolean;
  title: string;
  disabled?: boolean;
  useModal?: boolean;
  uiTheme?: UiThemeId;
  showBrandMark?: boolean;
  uppercaseTitle?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

/** Reusable animated left slide-in/slide-out drawer shell (supports modal or inline overlay). */
export function SideDrawer({
  visible,
  title,
  disabled = false,
  useModal = true,
  uiTheme = DEFAULT_UI_THEME,
  showBrandMark = true,
  uppercaseTitle = false,
  onClose,
  children,
  footer,
}: SideDrawerProps) {
  const palette = resolveHomeTheme(uiTheme);
  const { bottomInset, safeArea } = useBottomInset();
  const { width: windowWidth } = useWindowDimensions();
  const drawerWidth = Math.min(windowWidth * 0.8, 300);

  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(progress, {
      toValue: 0,
      duration: 200,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setMounted(false);
      }
    });
  }, [visible, progress]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-drawerWidth, 0],
  });

  const overlayNode = (
    <>
      <Animated.View
        style={[
          styles.backdrop,
          { backgroundColor: palette.scrim, opacity: progress },
        ]}
      >
        <Pressable
          style={styles.backdropPress}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title.toLowerCase()} drawer`}
          disabled={disabled}
          onPress={onClose}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.drawer,
          {
            width: drawerWidth,
            backgroundColor: palette.canvas,
            borderRightColor: palette.borderDefault,
            transform: [{ translateX }],
          },
        ]}
      >
        <PixelGridBackground lineColor={palette.heroGrid} />

        <View
          style={[
            styles.headerRow,
            {
              paddingTop: safeArea.paddingTop + 6,
              borderBottomColor: palette.borderSubtle,
            },
          ]}
        >
          <View style={styles.brandGroup}>
            {showBrandMark ? (
              <SettingsGorillaMark color={palette.gorillaFill} width={20} height={22} />
            ) : null}
            <Text
              style={[
                uppercaseTitle ? styles.titleMono : styles.titleSans,
                { color: palette.textPrimary },
              ]}
              numberOfLines={1}
            >
              {uppercaseTitle ? title.toUpperCase() : title}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close sidebar"
            hitSlop={6}
            disabled={disabled}
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeBtn,
              {
                borderColor: pressed && !disabled ? palette.borderDefault : palette.borderSubtle,
                backgroundColor: pressed && !disabled ? palette.card : "transparent",
                opacity: disabled ? 0.42 : 1,
              },
            ]}
          >
            <Octicons
              name="sidebar-collapse"
              size={18}
              color={palette.textSecondary}
            />
          </Pressable>
        </View>

        <View
          style={[
            styles.body,
            !footer ? { paddingBottom: bottomInset + 12 } : undefined,
          ]}
        >
          {children}
        </View>

        {footer}
      </Animated.View>
    </>
  );

  if (!useModal) {
    if (!mounted) {
      return null;
    }
    return (
      <View style={styles.inlineOverlay} pointerEvents="box-none">
        {overlayNode}
      </View>
    );
  }

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={() => {
        if (!disabled) {
          onClose();
        }
      }}
    >
      <View style={styles.root}>{overlayNode}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  inlineOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    elevation: 16,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backdropPress: {
    flex: 1,
  },
  drawer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    borderRightWidth: 1,
    overflow: "hidden",
  },
  headerRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  brandGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  titleMono: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 15,
    letterSpacing: 0.9,
  },
  titleSans: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  body: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
  },
});
