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
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import { COLORS } from "../../theme";

export interface SideDrawerProps {
  visible: boolean;
  title: string;
  disabled?: boolean;
  useModal?: boolean;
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
  onClose,
  children,
  footer,
}: SideDrawerProps) {
  const { bottomInset, safeArea } = useBottomInset();
  const { width: windowWidth } = useWindowDimensions();
  const drawerWidth = Math.min(windowWidth * 0.8, 320);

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
      <Animated.View style={[styles.backdrop, { opacity: progress }]}>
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
            transform: [{ translateX }],
            paddingTop: safeArea.paddingTop + 10,
            paddingBottom: bottomInset + 12,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close sidebar"
            hitSlop={6}
            disabled={disabled}
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeBtn,
              pressed && !disabled ? styles.pressed : undefined,
              disabled ? styles.disabled : undefined,
            ]}
          >
            <Octicons name="sidebar-collapse" size={20} color={COLORS.textMuted} />
          </Pressable>
        </View>

        <View style={styles.body}>{children}</View>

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
    backgroundColor: COLORS.backdrop,
  },
  backdropPress: {
    flex: 1,
  },
  drawer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: COLORS.surfaceDark,
    paddingHorizontal: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    paddingBottom: 12,
  },
  title: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "700",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    flex: 1,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.45,
  },
});
