import { COLORS } from "../theme";

export type ComposerRightActionId = "clear" | "send" | "stop";

export type ComposerRightActionIconName = "close" | "arrow-up" | "stop";

export type ComposerRightActionVariant = "icon" | "send" | "cancel";

export interface ComposerRightActionConfig {
  id: ComposerRightActionId;
  label: string;
  icon: ComposerRightActionIconName;
  iconSize: number;
  iconColor: string;
  accessibilityLabel: string;
  variant: ComposerRightActionVariant;
  visibleWhen: "draft" | "running";
}

export const COMPOSER_RIGHT_ACTIONS: readonly ComposerRightActionConfig[] = [
  {
    id: "clear",
    label: "Clear",
    icon: "close",
    iconSize: 18,
    iconColor: COLORS.textSecondary,
    accessibilityLabel: "Clear draft",
    variant: "icon",
    visibleWhen: "draft",
  },
  {
    id: "send",
    label: "Send",
    icon: "arrow-up",
    iconSize: 18,
    iconColor: COLORS.textOnAccent,
    accessibilityLabel: "Send prompt",
    variant: "send",
    visibleWhen: "draft",
  },
  {
    id: "stop",
    label: "Stop",
    icon: "stop",
    iconSize: 16,
    iconColor: COLORS.textPrimary,
    accessibilityLabel: "Cancel running task",
    variant: "cancel",
    visibleWhen: "running",
  },
];

/** Return the right-side composer action buttons visible for the current state. */
export function getVisibleComposerRightActions(state: {
  showDraftActions: boolean;
  taskRunning: boolean;
}): readonly ComposerRightActionConfig[] {
  return COMPOSER_RIGHT_ACTIONS.filter(
    (item) =>
      (item.visibleWhen === "draft" && state.showDraftActions) ||
      (item.visibleWhen === "running" && state.taskRunning),
  );
}

export type MicIconName =
  | "mic"
  | "mic-off"
  | "volume-high"
  | "sparkles"
  | "checkmark"
  | "hand-left"
  | "create"
  | "hourglass"
  | "options";

export const COMPOSER_MIC_CONTROL = {
  id: "mic",
  iconSize: 20,
  icons: {
    speaking: "volume-high",
    paused: "mic-off",
    polishing: "sparkles",
    confirmSend: "checkmark",
    confirmStop: "hand-left",
    modelSelection: "options",
    editInstruction: "create",
    loadingModel: "hourglass",
    active: "mic",
    idle: "mic-off",
  },
  accessibilityLabels: {
    speaking: "Tap to stop speaking",
    confirmSend: "Tap to confirm sending draft",
    loadingModel: "Loading Mic",
    paused: "Resume Mic",
    active: "Pause Mic",
    idle: "Start Mic",
  },
} as const;
