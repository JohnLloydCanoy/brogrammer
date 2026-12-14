import { COLORS } from "../theme";
import type {
  EffortLevel,
  ModelOption,
  OrchestratorConfig,
  UsageBucket,
  UsageResponse,
} from "../types/protocol";
import type { ModelSelectionFlowState, VoiceFlowState } from "./voiceSignals";

export const EFFORT_ORDER: readonly EffortLevel[] = [
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  none: "None",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "XHigh",
  max: "Max",
};

export const EFFORT_SHORT_LABELS: Record<EffortLevel, string> = {
  none: "None",
  low: "Low",
  medium: "Med",
  high: "High",
  xhigh: "XHigh",
  max: "Max",
};

export interface ModelEffortOption {
  id: string;
  displayName: string;
  effort: EffortLevel;
  effortLabel: string;
}

export interface StandardModelFamily {
  kind: "standard";
  familyKey: string;
  familyLabel: string;
  options: ModelEffortOption[];
}

export interface OrchestratorModelFamily {
  kind: "orchestrator";
  familyKey: "orchestrator";
  familyLabel: "Orchestrator";
  defaultModelId: string;
}

export type ModelFamily = StandardModelFamily | OrchestratorModelFamily;

export type ModelSelection =
  | { kind: "default" }
  | {
      kind: "standard";
      familyKey: string;
      familyLabel: string;
      modelId: string;
      effort: EffortLevel;
      displayName: string;
    }
  | {
      kind: "orchestrator";
      modelId: string;
      plannerFamilyKey: string;
      plannerLabel: string;
      plannerEffort: EffortLevel;
      plannerDisplayName: string;
      executorFamilyKey: string;
      executorLabel: string;
      executorEffort: EffortLevel;
      executorDisplayName: string;
    };

export const DEFAULT_MODEL_SELECTION: ModelSelection = { kind: "default" };

const EFFORT_LOOKUP: Record<string, EffortLevel> = {
  none: "none",
  low: "low",
  medium: "medium",
  med: "medium",
  high: "high",
  xhigh: "xhigh",
  extrahigh: "xhigh",
  max: "max",
};

function normalizeEffortToken(raw: string): EffortLevel | null {
  return EFFORT_LOOKUP[raw.toLowerCase().replace(/[^a-z]/g, "")] ?? null;
}

function parseEffortFromOption(opt: ModelOption): {
  familyLabel: string;
  effort: EffortLevel;
} {
  const parenMatch = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(opt.display_name.trim());
  if (parenMatch) {
    const parsedEffort = normalizeEffortToken(parenMatch[2]);
    if (parsedEffort) {
      return { familyLabel: parenMatch[1].trim(), effort: parsedEffort };
    }
  }
  const idMatch = /-([a-z]+)$/i.exec(opt.id.trim());
  if (idMatch) {
    const parsedEffort = normalizeEffortToken(idMatch[1]);
    if (parsedEffort) {
      return { familyLabel: opt.display_name.trim(), effort: parsedEffort };
    }
  }
  return { familyLabel: opt.display_name.trim(), effort: "medium" };
}

function isOrchestratorOption(opt: ModelOption): boolean {
  return (
    opt.id.toLowerCase().includes("orchestrator") ||
    /^orchestrator\b/i.test(opt.display_name.trim())
  );
}

export function groupModelOptions(rawModels: readonly ModelOption[]): ModelFamily[] {
  const familyOrder: string[] = [];
  const standardMap = new Map<string, StandardModelFamily>();
  let orchestratorModelId: string | null = null;
  let orchestratorInsertIndex: number | null = null;

  for (const raw of rawModels) {
    if (isOrchestratorOption(raw)) {
      if (orchestratorInsertIndex === null) {
        orchestratorInsertIndex = familyOrder.length;
        familyOrder.push("orchestrator");
      }
      if (orchestratorModelId === null || raw.id === "gemini-pro-orchestrator") {
        orchestratorModelId = raw.id;
      }
      continue;
    }

    const { familyLabel, effort } = parseEffortFromOption(raw);
    const familyKey = familyLabel.toLowerCase();
    let family = standardMap.get(familyKey);
    if (!family) {
      family = { kind: "standard", familyKey, familyLabel, options: [] };
      standardMap.set(familyKey, family);
      familyOrder.push(familyKey);
    }
    if (!family.options.some((existing) => existing.effort === effort)) {
      family.options.push({
        id: raw.id,
        displayName: raw.display_name,
        effort,
        effortLabel: EFFORT_LABELS[effort],
      });
    }
  }

  const result: ModelFamily[] = [];
  for (const key of familyOrder) {
    if (key === "orchestrator" && orchestratorModelId !== null) {
      result.push({
        kind: "orchestrator",
        familyKey: "orchestrator",
        familyLabel: "Orchestrator",
        defaultModelId: orchestratorModelId,
      });
      continue;
    }
    const std = standardMap.get(key);
    if (std) {
      std.options.sort(
        (a, b) => EFFORT_ORDER.indexOf(a.effort) - EFFORT_ORDER.indexOf(b.effort),
      );
      result.push(std);
    }
  }
  return result;
}

export function getEligibleOrchestratorModels(
  families: readonly ModelFamily[],
  role: "planner" | "executor",
): StandardModelFamily[] {
  const standard = families.filter((f): f is StandardModelFamily => f.kind === "standard");
  const preferredPattern = role === "planner" ? /\bneon\b/i : /\bhydrogen\b/i;
  const preferred = standard.filter((f) => preferredPattern.test(f.familyLabel));
  const rest = standard.filter((f) => !preferredPattern.test(f.familyLabel));
  return [...preferred, ...rest];
}

export function pickDefaultEffortOption(
  family: StandardModelFamily,
  preferredEffort?: EffortLevel | null,
): ModelEffortOption {
  if (preferredEffort) {
    const match = family.options.find((opt) => opt.effort === preferredEffort);
    if (match) {
      return match;
    }
  }
  const medium = family.options.find((opt) => opt.effort === "medium");
  if (medium) {
    return medium;
  }
  return family.options[Math.floor((family.options.length - 1) / 2)];
}

export function buildStandardSelection(
  family: StandardModelFamily,
  option: ModelEffortOption,
): ModelSelection {
  return {
    kind: "standard",
    familyKey: family.familyKey,
    familyLabel: family.familyLabel,
    modelId: option.id,
    effort: option.effort,
    displayName: option.displayName,
  };
}

export function buildOrchestratorSelection(
  modelId: string,
  plannerFamily: StandardModelFamily,
  plannerOpt: ModelEffortOption,
  executorFamily: StandardModelFamily,
  executorOpt: ModelEffortOption,
): ModelSelection {
  return {
    kind: "orchestrator",
    modelId,
    plannerFamilyKey: plannerFamily.familyKey,
    plannerLabel: plannerFamily.familyLabel,
    plannerEffort: plannerOpt.effort,
    plannerDisplayName: plannerOpt.displayName,
    executorFamilyKey: executorFamily.familyKey,
    executorLabel: executorFamily.familyLabel,
    executorEffort: executorOpt.effort,
    executorDisplayName: executorOpt.displayName,
  };
}

export function resolveEffortShortcut(
  selection: ModelSelection,
  families: readonly ModelFamily[],
  targetEffort: EffortLevel,
):
  | { ok: true; nextSelection: ModelSelection; spokenCue: string }
  | { ok: false; spokenCue: string } {
  if (selection.kind === "orchestrator") {
    return {
      ok: false,
      spokenCue:
        "Orchestrator uses separate Planner and Executor efforts. Say Change Model to adjust them.",
    };
  }
  if (selection.kind === "default") {
    return {
      ok: false,
      spokenCue: "Select a model first by saying Change Model.",
    };
  }
  const family = families.find(
    (f): f is StandardModelFamily => f.kind === "standard" && f.familyKey === selection.familyKey,
  );
  if (!family || family.options.length === 0) {
    return { ok: false, spokenCue: "Could not find options for the active model." };
  }
  const exact = family.options.find((opt) => opt.effort === targetEffort);
  if (exact) {
    return {
      ok: true,
      nextSelection: buildStandardSelection(family, exact),
      spokenCue: `Switched to ${exact.displayName}.`,
    };
  }
  const targetRank = EFFORT_ORDER.indexOf(targetEffort);
  const highest = family.options[family.options.length - 1];
  const clamped = targetRank > EFFORT_ORDER.indexOf(highest.effort)
    ? highest
    : family.options[0];
  return {
    ok: true,
    nextSelection: buildStandardSelection(family, clamped),
    spokenCue: `${family.familyLabel} maxes out at ${clamped.effortLabel}. Switched to ${clamped.effortLabel}.`,
  };
}

export function toCommandModelFields(selection: ModelSelection): {
  model?: string;
  effort?: EffortLevel;
  orchestrator?: OrchestratorConfig;
} {
  if (selection.kind === "default") {
    return {};
  }
  if (selection.kind === "standard") {
    return { model: selection.modelId, effort: selection.effort };
  }
  return {
    model: selection.modelId,
    orchestrator: {
      planner: selection.plannerDisplayName,
      executor: selection.executorDisplayName,
    },
  };
}

function shortenFamilyName(label: string): string {
  return label
    .replace(/^Gemini\s+\d+\s+/i, "")
    .replace(/^Claude\s+/i, "")
    .trim();
}

export function formatModelSelectionLabel(selection: ModelSelection): string {
  if (selection.kind === "default") {
    return "Host Default";
  }
  if (selection.kind === "standard") {
    return selection.displayName;
  }
  const planner = `${shortenFamilyName(selection.plannerLabel)} (${EFFORT_SHORT_LABELS[selection.plannerEffort]})`;
  const executor = `${shortenFamilyName(selection.executorLabel)} (${EFFORT_SHORT_LABELS[selection.executorEffort]})`;
  return `Orchestrator: ${planner} -> ${executor}`;
}

export function formatNumberedList(items: readonly string[]): string {
  return items.map((item, idx) => `${idx + 1}. ${item}`).join("\n");
}

export function selectQuotaBucketForSelection(
  selection: ModelSelection,
  usage: UsageResponse | null,
): UsageBucket | null {
  if (!usage || usage.buckets.length === 0) {
    return null;
  }
  const wantsClaudeBucket =
    (selection.kind === "standard" && /claude|gpt/i.test(selection.familyLabel)) ||
    (selection.kind === "orchestrator" && /claude|gpt/i.test(selection.plannerLabel));
  const pattern = wantsClaudeBucket ? /claude|gpt/i : /gemini/i;
  return usage.buckets.find((bucket) => pattern.test(bucket.group)) ?? usage.buckets[0];
}

export function formatQuotaPill(
  bucket: UsageBucket | null,
): { label: string; color: string; bgColor: string } | null {
  if (!bucket) {
    return null;
  }
  const parts: string[] = [];
  const percentages: number[] = [];
  if (bucket.five_hour) {
    parts.push(`5h ${bucket.five_hour.remaining_percent}%`);
    percentages.push(bucket.five_hour.remaining_percent);
  }
  if (bucket.weekly) {
    parts.push(`Wk ${bucket.weekly.remaining_percent}%`);
    percentages.push(bucket.weekly.remaining_percent);
  }
  if (parts.length === 0) {
    return null;
  }
  const lowest = Math.min(...percentages);
  if (lowest < 10) {
    return { label: parts.join(" · "), color: COLORS.dangerLight, bgColor: COLORS.dangerBg };
  }
  if (lowest < 25) {
    return { label: parts.join(" · "), color: COLORS.warningBright, bgColor: COLORS.warningBg };
  }
  return { label: parts.join(" · "), color: COLORS.success, bgColor: COLORS.successBgDeep };
}

export function formatQuotaReset(
  resetAt?: string | null,
  remainingPercent?: number,
): string {
  if (!resetAt) {
    return remainingPercent === 100 ? "Full" : "No reset timer";
  }
  const parsed = new Date(resetAt);
  if (Number.isNaN(parsed.getTime())) {
    return resetAt;
  }
  return `Resets ${parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

export interface VoiceModelMenuContext {
  families: ModelFamily[];
  planners: StandardModelFamily[];
  executors: StandardModelFamily[];
  selectedFamily?: StandardModelFamily;
  orchestratorModelId?: string;
  plannerFamily?: StandardModelFamily;
  plannerOption?: ModelEffortOption;
  executorFamily?: StandardModelFamily;
  maxChoiceCount: number;
}

export interface VoiceMenuStepOutput {
  context: VoiceModelMenuContext | null;
  nextFlowState: VoiceFlowState;
  feedTitle?: string;
  feedBody?: string;
  spokenCue: string;
  appliedSelection?: ModelSelection;
}

function buildEffortListBody(options: readonly ModelEffortOption[]): string {
  return formatNumberedList(options.map((opt) => opt.effortLabel));
}

export function startVoiceModelMenu(families: readonly ModelFamily[]): VoiceMenuStepOutput {
  const familyList = [...families];
  const labels = ["Host Default", ...familyList.map((f) => f.familyLabel)];
  return {
    context: {
      families: familyList,
      planners: getEligibleOrchestratorModels(familyList, "planner"),
      executors: getEligibleOrchestratorModels(familyList, "executor"),
      maxChoiceCount: labels.length,
    },
    nextFlowState: "select_model",
    feedTitle: "Change Model — Pick a number",
    feedBody: formatNumberedList(labels),
    spokenCue: "Pick a model number, or say Cancel.",
  };
}

function stepEffortChoice(
  ctx: VoiceModelMenuContext,
  currentSelection: ModelSelection,
  choiceIndex: number | null,
): VoiceMenuStepOutput {
  const family = ctx.selectedFamily;
  if (!family || family.options.length === 0) {
    return { context: null, nextFlowState: "normal", spokenCue: "Could not select effort." };
  }
  const preferredEffort =
    currentSelection.kind === "standard" ? currentSelection.effort : null;
  const opt =
    choiceIndex !== null
      ? (family.options[choiceIndex] ?? pickDefaultEffortOption(family, preferredEffort))
      : pickDefaultEffortOption(family, preferredEffort);
  return {
    context: null,
    nextFlowState: "normal",
    spokenCue: `Switched to ${opt.displayName}.`,
    appliedSelection: buildStandardSelection(family, opt),
  };
}

function stepPlannerModelChoice(
  ctx: VoiceModelMenuContext,
  choiceIndex: number | null,
): VoiceMenuStepOutput {
  const plannerFamily =
    choiceIndex !== null ? (ctx.planners[choiceIndex] ?? ctx.planners[0]) : ctx.planners[0];
  if (!plannerFamily) {
    return { context: null, nextFlowState: "normal", spokenCue: "No planner models found." };
  }
  if (plannerFamily.options.length === 1) {
    const soloOpt = plannerFamily.options[0];
    return {
      context: {
        ...ctx,
        plannerFamily,
        plannerOption: soloOpt,
        maxChoiceCount: ctx.executors.length,
      },
      nextFlowState: "select_executor_model",
      feedTitle: `Executor Model — Planner: ${soloOpt.displayName}`,
      feedBody: formatNumberedList(ctx.executors.map((f) => f.familyLabel)),
      spokenCue: "Pick executor model. Default is Hydrogen.",
    };
  }
  return {
    context: {
      ...ctx,
      plannerFamily,
      maxChoiceCount: plannerFamily.options.length,
    },
    nextFlowState: "select_planner_effort",
    feedTitle: `Planner Effort — ${plannerFamily.familyLabel}`,
    feedBody: buildEffortListBody(plannerFamily.options),
    spokenCue: "Pick planner effort. Default is Medium.",
  };
}

function stepExecutorModelChoice(
  ctx: VoiceModelMenuContext,
  choiceIndex: number | null,
): VoiceMenuStepOutput {
  const executorFamily =
    choiceIndex !== null
      ? (ctx.executors[choiceIndex] ?? ctx.executors[0])
      : ctx.executors[0];
  if (!executorFamily || !ctx.plannerFamily || !ctx.plannerOption) {
    return { context: null, nextFlowState: "normal", spokenCue: "No executor models found." };
  }
  if (executorFamily.options.length === 1) {
    const soloOpt = executorFamily.options[0];
    const orchId = ctx.orchestratorModelId ?? "gemini-pro-orchestrator";
    return {
      context: null,
      nextFlowState: "normal",
      spokenCue: `Switched to Orchestrator, ${ctx.plannerOption.displayName} planner and ${soloOpt.displayName} executor.`,
      appliedSelection: buildOrchestratorSelection(
        orchId,
        ctx.plannerFamily,
        ctx.plannerOption,
        executorFamily,
        soloOpt,
      ),
    };
  }
  return {
    context: {
      ...ctx,
      executorFamily,
      maxChoiceCount: executorFamily.options.length,
    },
    nextFlowState: "select_executor_effort",
    feedTitle: `Executor Effort — ${executorFamily.familyLabel}`,
    feedBody: buildEffortListBody(executorFamily.options),
    spokenCue: "Pick executor effort. Default is Medium.",
  };
}

function stepModelChoice(
  ctx: VoiceModelMenuContext,
  choiceIndex: number | null,
): VoiceMenuStepOutput {
  if (choiceIndex === 0) {
    return {
      context: null,
      nextFlowState: "normal",
      spokenCue: "Switched to Host Default.",
      appliedSelection: DEFAULT_MODEL_SELECTION,
    };
  }
  const chosen = choiceIndex !== null ? ctx.families[choiceIndex - 1] : undefined;
  if (!chosen) {
    return { context: null, nextFlowState: "normal", spokenCue: "Selection cancelled." };
  }
  if (chosen.kind === "orchestrator") {
    return {
      context: {
        ...ctx,
        orchestratorModelId: chosen.defaultModelId,
        maxChoiceCount: ctx.planners.length,
      },
      nextFlowState: "select_planner_model",
      feedTitle: "Orchestrator Planner — Pick a number",
      feedBody: formatNumberedList(ctx.planners.map((f) => f.familyLabel)),
      spokenCue: "Pick planner model. Default is Neon.",
    };
  }
  if (chosen.options.length === 1) {
    const opt = chosen.options[0];
    return {
      context: null,
      nextFlowState: "normal",
      spokenCue: `Switched to ${opt.displayName}.`,
      appliedSelection: buildStandardSelection(chosen, opt),
    };
  }
  return {
    context: { ...ctx, selectedFamily: chosen, maxChoiceCount: chosen.options.length },
    nextFlowState: "select_effort",
    feedTitle: `Effort — ${chosen.familyLabel}`,
    feedBody: buildEffortListBody(chosen.options),
    spokenCue: `Pick effort for ${chosen.familyLabel}, 1 lowest.`,
  };
}

export function stepVoiceModelMenu(
  ctx: VoiceModelMenuContext,
  currentSelection: ModelSelection,
  step: ModelSelectionFlowState,
  choiceIndex: number | null,
): VoiceMenuStepOutput {
  if (step === "select_model") {
    return stepModelChoice(ctx, choiceIndex);
  }

  if (step === "select_effort") {
    return stepEffortChoice(ctx, currentSelection, choiceIndex);
  }
  if (step === "select_planner_model") {
    return stepPlannerModelChoice(ctx, choiceIndex);
  }
  if (step === "select_planner_effort") {
    const pf = ctx.plannerFamily;
    if (!pf) {
      return { context: null, nextFlowState: "normal", spokenCue: "Could not set planner." };
    }
    const pOpt =
      choiceIndex !== null
        ? (pf.options[choiceIndex] ?? pickDefaultEffortOption(pf, "medium"))
        : pickDefaultEffortOption(pf, "medium");
    return {
      context: { ...ctx, plannerOption: pOpt, maxChoiceCount: ctx.executors.length },
      nextFlowState: "select_executor_model",
      feedTitle: `Executor Model — Planner: ${pOpt.displayName}`,
      feedBody: formatNumberedList(ctx.executors.map((f) => f.familyLabel)),
      spokenCue: "Pick executor model. Default is Hydrogen.",
    };
  }
  if (step === "select_executor_model") {
    return stepExecutorModelChoice(ctx, choiceIndex);
  }
  const ef = ctx.executorFamily;
  const pf = ctx.plannerFamily;
  const pOpt = ctx.plannerOption;
  if (!ef || !pf || !pOpt) {
    return { context: null, nextFlowState: "normal", spokenCue: "Could not set executor." };
  }
  const eOpt =
    choiceIndex !== null
      ? (ef.options[choiceIndex] ?? pickDefaultEffortOption(ef, "medium"))
      : pickDefaultEffortOption(ef, "medium");
  const orchId = ctx.orchestratorModelId ?? "gemini-pro-orchestrator";
  return {
    context: null,
    nextFlowState: "normal",
    spokenCue: `Switched to Orchestrator, ${pOpt.displayName} planner and ${eOpt.displayName} executor.`,
    appliedSelection: buildOrchestratorSelection(orchId, pf, pOpt, ef, eOpt),
  };
}
