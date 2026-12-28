import { useEffect, useRef, useState, type ComponentProps, type ComponentRef } from "react";
import { Modal, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";

export type ActionMenuIconName = ComponentProps<typeof Ionicons>["name"];

export interface ActionMenuAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ActionMenuPlacement = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: ActionMenuIconName;
  badgeCount?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}

export interface ActionMenuProps {
  visible: boolean;
  items: readonly ActionMenuItem[];
  anchor?: ActionMenuAnchor | null;
  placement?: ActionMenuPlacement;
  minWidth?: number;
  uiTheme?: UiThemeId;
  onClose: () => void;
}

const MENU_GAP = 4;
const EDGE_MARGIN = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Reusable floating action menu anchored to a trigger rect inside a transparent modal. */
export function ActionMenu({
  visible,
  items,
  anchor = null,
  placement = "top-left",
  minWidth = 224,
  uiTheme = DEFAULT_UI_THEME,
  onClose,
}: ActionMenuProps) {
  const palette = resolveHomeTheme(uiTheme);
  const rootRef = useRef<ComponentRef<typeof View> | null>(null);
  const [containerFrame, setContainerFrame] = useState<ActionMenuAnchor | null>(null);

  useEffect(() => {
    if (!visible) {
      setContainerFrame(null);
    }
  }, [visible]);

  function measureRoot() {
    rootRef.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        setContainerFrame({ x, y, width, height });
      }
    });
  }

  const isTop = placement.startsWith("top");
  const isLeft = placement.endsWith("left");

  let positionStyle: ViewStyle;
  if (anchor && containerFrame) {
    const relX = anchor.x - containerFrame.x;
    const relY = anchor.y - containerFrame.y;
    const maxOffset = Math.max(EDGE_MARGIN, containerFrame.width - minWidth - EDGE_MARGIN);

    positionStyle = {
      ...(isLeft
        ? { left: clamp(relX, EDGE_MARGIN, maxOffset) }
        : { right: clamp(containerFrame.width - (relX + anchor.width), EDGE_MARGIN, maxOffset) }),
      ...(isTop
        ? { bottom: Math.max(EDGE_MARGIN, containerFrame.height - relY + MENU_GAP) }
        : { top: Math.max(EDGE_MARGIN, relY + anchor.height + MENU_GAP) }),
    };
  } else {
    positionStyle = {
      ...(isLeft ? { left: EDGE_MARGIN } : { right: EDGE_MARGIN }),
      ...(isTop ? { bottom: 72 } : { top: 84 }),
      ...(anchor ? { opacity: 0 } : null),
    };
  }

  return (
    <Modal
      visible={visible && items.length > 0}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View ref={rootRef} collapsable={false} style={styles.root} onLayout={measureRoot}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Close actions menu"
          onPress={onClose}
        />
        <View
          style={[
            styles.menuCard,
            {
              minWidth,
              backgroundColor: palette.elevated,
              borderColor: palette.borderAccent,
            },
            positionStyle,
          ]}
        >
          {items.map((item) => {
            const disabled = Boolean(item.disabled);
            return (
              <Pressable
                key={item.id}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={item.accessibilityLabel ?? item.label}
                accessibilityState={{ disabled }}
                style={({ pressed }) => [
                  styles.itemRow,
                  pressed && !disabled ? { backgroundColor: palette.card } : undefined,
                  disabled ? styles.itemDisabled : undefined,
                ]}
                onPress={() => {
                  onClose();
                  item.onPress();
                }}
              >
                {item.icon ? (
                  <Ionicons name={item.icon} size={17} color={palette.textPrimary} />
                ) : null}
                <Text
                  style={[styles.itemLabel, { color: palette.textPrimary }]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
                {item.badgeCount !== undefined && item.badgeCount > 0 ? (
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.borderDefault,
                      },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: palette.accentText }]}>
                      {item.badgeCount}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  menuCard: {
    position: "absolute",
    borderWidth: 1,
    borderRadius: 4,
    padding: 6,
    gap: 4,
    elevation: 10,
    shadowColor: "#000",
    shadowOpacity: 0.6,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
  },
  itemRow: {
    minHeight: 42,
    borderRadius: 3,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
  },
  itemDisabled: {
    opacity: 0.45,
  },
  itemLabel: {
    flex: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
  },
  badge: {
    borderWidth: 1,
    borderRadius: 2,
    paddingVertical: 2,
    paddingHorizontal: 7,
  },
  badgeText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
});
