import type { ConversationPlanRecord, PlanStatus } from "./sessionState";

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
    color: "#FBBF24",
    bgColor: "#451A03",
    borderColor: "#B45309",
  },
  approved: {
    label: "Approved",
    color: "#34D399",
    bgColor: "#022C22",
    borderColor: "#047857",
  },
  changes_requested: {
    label: "Changes Requested",
    color: "#38BDF8",
    bgColor: "#082F49",
    borderColor: "#0369A1",
  },
  disregarded: {
    label: "Disregarded",
    color: "#94A3B8",
    bgColor: "#1E293B",
    borderColor: "#475569",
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
