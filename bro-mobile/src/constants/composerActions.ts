import type { CommandMode } from "../types/protocol";

export type ComposerPlusActionId = "files" | "plans" | "image" | "file";

export type ComposerActionIconName =
  | "folder-open-outline"
  | "document-text-outline"
  | "image-outline"
  | "document-outline";

export interface ComposerPlusActionOption {
  id: ComposerPlusActionId;
  label: string;
  icon: ComposerActionIconName;
  modes: readonly CommandMode[];
}

export const COMPOSER_PLUS_ACTIONS: readonly ComposerPlusActionOption[] = [
  {
    id: "files",
    label: "Project Files",
    icon: "folder-open-outline",
    modes: ["agent", "shell"],
  },
  {
    id: "plans",
    label: "Plans",
    icon: "document-text-outline",
    modes: ["agent"],
  },
  {
    id: "image",
    label: "Image",
    icon: "image-outline",
    modes: ["agent"],
  },
  {
    id: "file",
    label: "File",
    icon: "document-outline",
    modes: ["agent"],
  },
];

/** Return the `+` action menu options enabled for the current mode and handlers. */
export function getVisibleComposerPlusActions(
  mode: CommandMode,
  availability: Record<ComposerPlusActionId, boolean>,
): readonly ComposerPlusActionOption[] {
  return COMPOSER_PLUS_ACTIONS.filter(
    (item) => item.modes.includes(mode) && availability[item.id],
  );
}
