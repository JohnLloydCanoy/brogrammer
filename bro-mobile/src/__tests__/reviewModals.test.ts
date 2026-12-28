import {
  canRevertEditSummary,
  computeRemainingSeconds,
  fileStatusBadge,
  shouldRenderEditSummary,
} from "../services/ui/reviewHelpers";
import type { EditSummaryMessage, RevertResultMessage } from "../types/protocol";

const SAMPLE_SUMMARY: EditSummaryMessage = {
  type: "edit_summary",
  seq: 4,
  task_id: "t-1",
  conversation_id: "conv-1",
  files: [{ path: "bro-cli/src/bro_cli/server.py", status: "modified" }],
  summary: "Updated auth check",
};

describe("review card and confirm modal helpers", () => {
  it("maps file change statuses to distinct badges", () => {
    expect(fileStatusBadge("added").label).toBe("A");
    expect(fileStatusBadge("modified").label).toBe("M");
    expect(fileStatusBadge("deleted").label).toBe("D");
  });

  it("gates one-tap revert eligibility accurately", () => {
    expect(canRevertEditSummary(SAMPLE_SUMMARY, undefined, false)).toBe(true);
    expect(canRevertEditSummary(SAMPLE_SUMMARY, undefined, true)).toBe(false);
    expect(
      canRevertEditSummary({ ...SAMPLE_SUMMARY, files: [] }, undefined, false),
    ).toBe(false);

    const revertedOk: RevertResultMessage = {
      type: "revert_result",
      seq: 5,
      task_id: "t-1",
      reverted: true,
      message: "Reverted 1 file(s).",
    };
    expect(canRevertEditSummary(SAMPLE_SUMMARY, revertedOk, false)).toBe(false);

    const revertedFail: RevertResultMessage = {
      ...revertedOk,
      reverted: false,
      message: "Transient error",
    };
    expect(canRevertEditSummary(SAMPLE_SUMMARY, revertedFail, false)).toBe(true);
  });

  it("hides empty EditSummaryCard when zero files changed", () => {
    expect(shouldRenderEditSummary(SAMPLE_SUMMARY)).toBe(true);
    expect(shouldRenderEditSummary({ ...SAMPLE_SUMMARY, files: [] })).toBe(false);
    expect(shouldRenderEditSummary(undefined)).toBe(false);
    expect(shouldRenderEditSummary(null)).toBe(false);
  });

  it("clamps confirmation countdown seconds at zero", () => {
    expect(computeRemainingSeconds(60, 0)).toBe(60);
    expect(computeRemainingSeconds(60, 1500)).toBe(59);
    expect(computeRemainingSeconds(60, 60000)).toBe(0);
    expect(computeRemainingSeconds(60, 99999)).toBe(0);
  });
});
