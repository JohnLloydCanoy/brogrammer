import { HOME_THEMES } from "../constants/homeThemes";
import {
  PLAN_APPROVE_PROMPT,
  buildPlanRevisionPrompt,
  formatPlanRevisionTag,
  getPlanBadgeCount,
  getPlanStatusBadge,
  getPlanViewToggleLabel,
  getThemedPlanStatusBadge,
  selectDefaultPlanId,
  togglePlanViewMode,
} from "../services/ui/planDrawerHelpers";
import type { ConversationPlanRecord } from "../services/session/sessionState";

const SAMPLE_PLANS: ConversationPlanRecord[] = [
  {
    id: "plan-1",
    taskId: "task-1",
    conversationId: "conv-1",
    title: "Initial Auth Plan",
    markdown: "# Initial Auth Plan\n- Step 1",
    createdAt: "2026-12-11T10:00:00Z",
    status: "changes_requested",
  },
  {
    id: "plan-2",
    taskId: "task-2",
    conversationId: "conv-1",
    title: "Revised Auth Plan",
    markdown: "# Revised Auth Plan\n- Step 1\n- Step 2",
    createdAt: "2026-12-11T10:05:00Z",
    status: "pending",
  },
];

describe("planDrawerHelpers", () => {
  it("toggles cleanly between Preview and Raw MD on every call", () => {
    expect(togglePlanViewMode("preview")).toBe("raw");
    expect(togglePlanViewMode("raw")).toBe("preview");
    expect(getPlanViewToggleLabel("preview")).toBe("Preview");
    expect(getPlanViewToggleLabel("raw")).toBe("Raw MD");
  });

  it("provides distinct badge labels and colors for every plan status", () => {
    const statuses = ["pending", "approved", "changes_requested", "disregarded"] as const;
    const labels = statuses.map((status) => getPlanStatusBadge(status).label);
    const colors = statuses.map((status) => getPlanStatusBadge(status).color);
    expect(labels).toEqual(["Pending", "Approved", "Changes Requested", "Disregarded"]);
    expect(new Set(colors).size).toBe(4);
  });

  it("formats plan approval and /plan revision prompts cleanly", () => {
    expect(PLAN_APPROVE_PROMPT).toBe("Plan approved. Please implement it.");
    expect(buildPlanRevisionPrompt("Revised Auth Plan", "  Add rate limits  ")).toBe(
      '/plan Revise "Revised Auth Plan": Add rate limits',
    );
    expect(buildPlanRevisionPrompt("   ", "Keep it simple")).toBe(
      "/plan Revise the plan: Keep it simple",
    );
    expect(buildPlanRevisionPrompt("Any", "   ")).toBeNull();
  });

  it("defaults to newest plan when no valid selection exists and preserves valid selections", () => {
    expect(selectDefaultPlanId([], null)).toBeNull();
    expect(selectDefaultPlanId(SAMPLE_PLANS, null)).toBe("plan-2");
    expect(selectDefaultPlanId(SAMPLE_PLANS, "missing-id")).toBe("plan-2");
    expect(selectDefaultPlanId(SAMPLE_PLANS, "plan-1")).toBe("plan-1");
  });

  it("counts active conversation plans accurately for badge display", () => {
    expect(getPlanBadgeCount([])).toBe(0);
    expect(getPlanBadgeCount(SAMPLE_PLANS)).toBe(2);
  });

  it("formats revision tags with LATEST marker on the final plan", () => {
    expect(formatPlanRevisionTag(1, 3)).toBe("#1");
    expect(formatPlanRevisionTag(3, 3)).toBe("#3 · LATEST");
  });

  it.each([HOME_THEMES.inkGrid, HOME_THEMES.kongGrid])(
    "resolves themed status badge colors for theme '$id'",
    (palette) => {
      expect(getThemedPlanStatusBadge("pending", palette)).toEqual({
        label: "Pending",
        color: palette.warning,
        bgColor: palette.warningMuted,
        borderColor: palette.warning,
      });
      expect(getThemedPlanStatusBadge("approved", palette)).toEqual({
        label: "Approved",
        color: palette.success,
        bgColor: palette.successMuted,
        borderColor: palette.success,
      });
      expect(getThemedPlanStatusBadge("changes_requested", palette)).toEqual({
        label: "Changes Requested",
        color: palette.infoText,
        bgColor: palette.infoMuted,
        borderColor: palette.info,
      });
      expect(getThemedPlanStatusBadge("disregarded", palette)).toEqual({
        label: "Disregarded",
        color: palette.textMuted,
        bgColor: palette.elevated,
        borderColor: palette.borderDefault,
      });
    },
  );
});
