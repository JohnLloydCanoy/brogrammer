import type {
  EditSummaryMessage,
  FileChangeStatus,
  RevertResultMessage,
} from "../types/protocol";

export interface StatusBadge {
  label: "M" | "A" | "D";
  color: string;
}

export function fileStatusBadge(status: FileChangeStatus): StatusBadge {
  if (status === "added") {
    return { label: "A", color: "#34D399" };
  }
  if (status === "deleted") {
    return { label: "D", color: "#FB7185" };
  }
  return { label: "M", color: "#FBBF24" };
}

export function shouldRenderEditSummary(
  summary?: EditSummaryMessage | null,
): boolean {
  return Boolean(summary && summary.files.length > 0);
}

export function canRevertEditSummary(
  summary: EditSummaryMessage,
  revertResult: RevertResultMessage | undefined,
  reverting: boolean,
): boolean {
  if (summary.files.length === 0 || reverting) {
    return false;
  }
  if (revertResult?.reverted) {
    return false;
  }
  return true;
}

export function computeRemainingSeconds(
  expiresInSec: number,
  elapsedMs: number,
): number {
  const remaining = Math.ceil(expiresInSec - elapsedMs / 1000);
  return Math.max(0, remaining);
}
