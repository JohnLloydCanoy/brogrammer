import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { getKeyboardAvoidingConfig, getSafeAreaPadding } from "../../services/layout";
import { COLORS, RADII, SPACING } from "../../theme";
import { Button } from "./Button";

export type ModalSheetVariant = "dialog" | "sheet" | "fullscreen";

export interface ModalSheetProps {
  visible: boolean;
  title?: string;
  titleAccessory?: ReactNode;
  variant?: ModalSheetVariant;
  animationType?: "fade" | "slide";
  headerActions?: ReactNode;
  showCloseButton?: boolean;
  closeLabel?: string;
  closeDisabled?: boolean;
  avoidKeyboard?: boolean;
  maxHeight?: DimensionValue;
  backgroundColor?: string;
  borderColor?: string;
  contentStyle?: StyleProp<ViewStyle>;
  headerStyle?: StyleProp<ViewStyle>;
  onClose?: () => void;
  children: ReactNode;
}

export function ModalSheet({
  visible,
  title,
  titleAccessory,
  variant = "sheet",
  animationType,
  headerActions,
  showCloseButton = false,
  closeLabel = "Close",
  closeDisabled = false,
  avoidKeyboard = false,
  maxHeight,
  backgroundColor,
  borderColor,
  contentStyle,
  headerStyle,
  onClose,
  children,
}: ModalSheetProps) {
  const resolvedAnimation =
    animationType ?? (variant === "dialog" ? "fade" : "slide");
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);

  const headerNode =
    title || titleAccessory || headerActions || showCloseButton ? (
      <View
        style={[
          styles.header,
          variant === "fullscreen"
            ? [styles.fullscreenHeader, { paddingTop: safeArea.paddingTop }]
            : undefined,
          headerStyle,
        ]}
      >
        <View style={styles.titleRow}>
          {title ? (
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {titleAccessory}
        </View>
        <View style={styles.headerActions}>
          {headerActions}
          {showCloseButton && onClose ? (
            <Button
              label={closeLabel}
              variant="ghost"
              size="sm"
              disabled={closeDisabled}
              onPress={onClose}
            />
          ) : null}
        </View>
      </View>
    ) : null;

  let bodyNode: ReactNode;
  if (variant === "fullscreen") {
    bodyNode = (
      <View
        style={[
          styles.fullscreenContainer,
          backgroundColor ? { backgroundColor } : undefined,
          contentStyle,
        ]}
      >
        {headerNode}
        {children}
      </View>
    );
  } else {
    const isSheet = variant === "sheet";
    bodyNode = (
      <View style={[styles.backdrop, isSheet ? styles.backdropSheet : styles.backdropDialog]}>
        <View
          style={[
            isSheet ? styles.sheet : styles.dialog,
            maxHeight !== undefined ? { maxHeight } : undefined,
            backgroundColor ? { backgroundColor } : undefined,
            borderColor ? { borderColor } : undefined,
            contentStyle,
          ]}
        >
          {headerNode}
          {children}
        </View>
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent={variant !== "fullscreen"}
      animationType={resolvedAnimation}
      onRequestClose={onClose}
    >
      {avoidKeyboard ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={keyboardConfig.behavior}
          keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
        >
          {bodyNode}
        </KeyboardAvoidingView>
      ) : (
        bodyNode
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.backdrop,
  },
  backdropDialog: {
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  backdropSheet: {
    justifyContent: "flex-end",
  },
  dialog: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    padding: 16,
    gap: 10,
  },
  fullscreenContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  fullscreenHeader: {
    backgroundColor: COLORS.surface,
    borderBottomColor: COLORS.surfaceAlt,
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  titleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    flexShrink: 1,
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: "700",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
});
