import type { HomeThemePalette } from "../../constants/homeThemes";
import { COLORS } from "../../theme";
import type { ConversationPlanRecord, PlanStatus } from "../session/sessionState";

export type PlanViewMode = "preview" | "raw";

export const PLAN_APPROVE_PROMPT = "Plan approved. Please implement it.";

export interface PlanStatusBadgeMeta {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
}

const PLAN_STATUS_BADGES: Record<PlanStatus, PlanStatusBadgeMeta> = {
  pending: {
    label: "Pending",
    color: COLORS.warningBright,
    bgColor: COLORS.warningBg,
    borderColor: COLORS.warningStrong,
  },
  approved: {
    label: "Approved",
    color: COLORS.success,
    bgColor: COLORS.successBgDeep,
    borderColor: COLORS.successBorder,
  },
  changes_requested: {
    label: "Changes Requested",
    color: COLORS.info,
    bgColor: COLORS.infoBg,
    borderColor: COLORS.infoBorderAlt,
  },
  disregarded: {
    label: "Disregarded",
    color: COLORS.textMuted,
    bgColor: COLORS.surfaceElevated,
    borderColor: COLORS.borderMuted,
  },
};

/** Alternate cleanly between formatted Markdown preview and raw Markdown text. */
export function togglePlanViewMode(current: PlanViewMode): PlanViewMode {
  return current === "preview" ? "raw" : "preview";
}

/** Return the active mode label shown inside the viewer toggle capsule. */
export function getPlanViewToggleLabel(mode: PlanViewMode): string {
  return mode === "preview" ? "Preview" : "Raw MD";
}

/** Return display label and colors for a stored conversation plan status. */
export function getPlanStatusBadge(status: PlanStatus): PlanStatusBadgeMeta {
  return PLAN_STATUS_BADGES[status];
}

/** Return theme-aligned display label, foreground, background, and border colors for a plan status. */
export function getThemedPlanStatusBadge(
  status: PlanStatus,
  palette: HomeThemePalette,
): PlanStatusBadgeMeta {
  switch (status) {
    case "pending":
      return {
        label: "Pending",
        color: palette.warning,
        bgColor: palette.warningMuted,
        borderColor: palette.warning,
      };
    case "approved":
      return {
        label: "Approved",
        color: palette.success,
        bgColor: palette.successMuted,
        borderColor: palette.success,
      };
    case "changes_requested":
      return {
        label: "Changes Requested",
        color: palette.infoText,
        bgColor: palette.infoMuted,
        borderColor: palette.info,
      };
    case "disregarded":
      return {
        label: "Disregarded",
        color: palette.textMuted,
        bgColor: palette.elevated,
        borderColor: palette.borderDefault,
      };
  }
}

/** Format a revision badge such as "#3 · LATEST" or "#2". */
export function formatPlanRevisionTag(revisionNumber: number, totalPlans: number): string {
  return revisionNumber === totalPlans ? `#${revisionNumber} · LATEST` : `#${revisionNumber}`;
}

/** Format user revision feedback into a /plan revision prompt, or null when empty. */
export function buildPlanRevisionPrompt(planTitle: string, comment: string): string | null {
  const cleanComment = comment.trim();
  if (!cleanComment) {
    return null;
  }
  const cleanTitle = planTitle.trim();
  return cleanTitle
    ? `/plan Revise "${cleanTitle}": ${cleanComment}`
    : `/plan Revise the plan: ${cleanComment}`;
}

/** Keep a valid selection or default to the newest plan in the conversation. */
export function selectDefaultPlanId(
  plans: readonly ConversationPlanRecord[],
  currentSelectedId: string | null,
): string | null {
  if (plans.length === 0) {
    return null;
  }
  if (currentSelectedId && plans.some((plan) => plan.id === currentSelectedId)) {
    return currentSelectedId;
  }
  return plans[plans.length - 1].id;
}

/** Return the count shown on the bottom-bar circular Plans badge. */
export function getPlanBadgeCount(plans: readonly ConversationPlanRecord[]): number {
  return plans.length;
}
