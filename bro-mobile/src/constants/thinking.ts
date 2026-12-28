import type { ComponentProps } from "react";
import type { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { COLORS } from "../theme";

export type ThinkingShapeId = "claude" | "gemini" | "chatgpt";

export type ThinkingShapeConfig =
  | {
      id: ThinkingShapeId;
      label: string;
      iconFamily: "material-community";
      iconName: ComponentProps<typeof MaterialCommunityIcons>["name"];
      color: string;
      size: number;
      description: string;
    }
  | {
      id: ThinkingShapeId;
      label: string;
      iconFamily: "ionicons";
      iconName: ComponentProps<typeof Ionicons>["name"];
      color: string;
      size: number;
      description: string;
    };

export const THINKING_PULSE_MIN_OPACITY = 0.35;
export const THINKING_PULSE_MAX_OPACITY = 1;
export const THINKING_PULSE_DURATION_MS = 700;
export const THINKING_BOUNCE_OFFSET_PX = 4;
export const THINKING_BOUNCE_DURATION_MS = 380;
export const THINKING_BOUNCE_STAGGER_MS = 140;
export const THINKING_TICK_INTERVAL_MS = 1000;

export const THINKING_SHAPES: Record<ThinkingShapeId, ThinkingShapeConfig> = {
  claude: {
    id: "claude",
    label: "Claude",
    iconFamily: "material-community",
    iconName: "asterisk",
    color: "#D97757",
    size: 16,
    description: "Warm starburst spinner",
  },
  gemini: {
    id: "gemini",
    label: "Gemini",
    iconFamily: "material-community",
    iconName: "star-four-points",
    color: COLORS.info,
    size: 11,
    description: "Three bouncing four-point sparkles",
  },
  chatgpt: {
    id: "chatgpt",
    label: "ChatGPT",
    iconFamily: "ionicons",
    iconName: "ellipse",
    color: COLORS.successStrong,
    size: 12,
    description: "Pulsing solid dot",
  },
};

export const THINKING_SHAPE_LIST: readonly ThinkingShapeConfig[] = [
  THINKING_SHAPES.claude,
  THINKING_SHAPES.gemini,
  THINKING_SHAPES.chatgpt,
];

export const DEFAULT_THINKING_SHAPE: ThinkingShapeId = "gemini";

/** Resolve a thinking indicator shape config, falling back to the default shape. */
export function getThinkingShape(id: ThinkingShapeId = DEFAULT_THINKING_SHAPE): ThinkingShapeConfig {
  return THINKING_SHAPES[id] ?? THINKING_SHAPES[DEFAULT_THINKING_SHAPE];
}
