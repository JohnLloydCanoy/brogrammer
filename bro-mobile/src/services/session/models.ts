import { COLORS } from "../../theme";
import type {
  ChatMeta,
  EffortLevel,
  ModelOption,
  OrchestratorConfig,
  TerminalProvider,
  TerminalTabInfo,
  UsageBucket,
  UsageResponse,
} from "../../types/protocol";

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

export interface CachedModelMeta {
  model: string;
  effort?: string | null;
}

export const PROVIDER_DEFAULT_HEADER_LABELS: Record<Exclude<TerminalProvider, "shell">, string> = {
  agy: "Neon · Med",
  claude: "Sonnet · Med",
  codex: "Codex · Med",
};

function compactModelName(rawModel: string): string {
  return (
    rawModel
      .replace(/^Gemini\s+(?:\d+(?:\.\d+)*\s+)?/i, "")
      .replace(/^Claude\s+/i, "")
      .trim() || rawModel
  );
}

function formatEffortShort(rawEffort: string | null | undefined): string | null {
  const trimmed = rawEffort?.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = normalizeEffortToken(trimmed);
  if (normalized) {
    return EFFORT_SHORT_LABELS[normalized];
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function mergeCachedModelMeta(
  prev: CachedModelMeta | null | undefined,
  nextMeta: Pick<ChatMeta, "model" | "effort"> | null | undefined,
): CachedModelMeta | null {
  const model = nextMeta?.model?.trim();
  if (!model) {
    return prev ?? null;
  }
  const nextEffort = nextMeta?.effort?.trim() || null;
  if (
    !nextEffort &&
    prev?.effort?.trim() &&
    compactModelName(prev.model).toLowerCase() === compactModelName(model).toLowerCase()
  ) {
    return { model, effort: prev.effort.trim() };
  }
  return { model, effort: nextEffort };
}

function resolveDefaultHeaderLabel(
  provider?: TerminalProvider,
  providerModels?: readonly ModelOption[],
): string {
  if (providerModels && providerModels.length > 0) {
    const firstStandard = groupModelOptions(providerModels).find(
      (family): family is StandardModelFamily => family.kind === "standard",
    );
    if (firstStandard && firstStandard.options.length > 0) {
      const defaultOpt = pickDefaultEffortOption(firstStandard);
      return `${compactModelName(firstStandard.familyLabel)} · ${EFFORT_SHORT_LABELS[defaultOpt.effort]}`;
    }
  }
  if (provider && provider !== "shell") {
    return PROVIDER_DEFAULT_HEADER_LABELS[provider];
  }
  return PROVIDER_DEFAULT_HEADER_LABELS.agy;
}

function resolveEffortFallback(
  compactModel: string,
  fallbackSelection: ModelSelection,
  lastKnownMeta?: CachedModelMeta | null,
  providerModels?: readonly ModelOption[],
): string {
  if (
    lastKnownMeta?.effort &&
    compactModelName(lastKnownMeta.model).toLowerCase() === compactModel.toLowerCase()
  ) {
    const cachedShort = formatEffortShort(lastKnownMeta.effort);
    if (cachedShort) {
      return cachedShort;
    }
  }
  if (fallbackSelection.kind === "standard") {
    return EFFORT_SHORT_LABELS[fallbackSelection.effort];
  }
  if (providerModels && providerModels.length > 0) {
    const match = groupModelOptions(providerModels).find(
      (family): family is StandardModelFamily =>
        family.kind === "standard" &&
        compactModelName(family.familyLabel).toLowerCase() === compactModel.toLowerCase(),
    );
    if (match && match.options.length > 0) {
      return EFFORT_SHORT_LABELS[pickDefaultEffortOption(match).effort];
    }
  }
  return "Med";
}

export function formatHeaderModelEffortLabel(
  selection: ModelSelection,
  options?: {
    provider?: TerminalProvider;
    providerModels?: readonly ModelOption[];
  },
): string {
  if (selection.kind === "default") {
    return resolveDefaultHeaderLabel(options?.provider, options?.providerModels);
  }
  if (selection.kind === "standard") {
    const modelName = compactModelName(selection.familyLabel);
    return `${modelName} · ${EFFORT_SHORT_LABELS[selection.effort]}`;
  }
  const planner = `${shortenFamilyName(selection.plannerLabel)} (${EFFORT_SHORT_LABELS[selection.plannerEffort]})`;
  const executor = `${shortenFamilyName(selection.executorLabel)} (${EFFORT_SHORT_LABELS[selection.executorEffort]})`;
  return `Orch · ${planner}/${executor}`;
}

export function formatHeaderLabelFromMeta(
  meta: ChatMeta | null | undefined,
  fallbackSelection: ModelSelection,
  options?: {
    provider?: TerminalProvider;
    lastKnownMeta?: CachedModelMeta | null;
    providerModels?: readonly ModelOption[];
  },
): string {
  const effectiveProvider = options?.provider ?? meta?.provider;
  const rawModel = meta?.model?.trim();
  if (rawModel) {
    if (/^orchestrator\b/i.test(rawModel) && fallbackSelection.kind === "orchestrator") {
      return formatHeaderModelEffortLabel(fallbackSelection, {
        provider: effectiveProvider,
        providerModels: options?.providerModels,
      });
    }
    const compact = compactModelName(rawModel);
    const effort =
      formatEffortShort(meta?.effort) ??
      resolveEffortFallback(compact, fallbackSelection, options?.lastKnownMeta, options?.providerModels);
    return `${compact} · ${effort}`;
  }

  const cachedModel = options?.lastKnownMeta?.model?.trim();
  if (cachedModel) {
    const compact = compactModelName(cachedModel);
    const effort =
      formatEffortShort(options?.lastKnownMeta?.effort) ??
      resolveEffortFallback(compact, fallbackSelection, options?.lastKnownMeta, options?.providerModels);
    return `${compact} · ${effort}`;
  }

  return formatHeaderModelEffortLabel(fallbackSelection, {
    provider: effectiveProvider,
    providerModels: options?.providerModels,
  });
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

export function shouldShowAccountQuota(params: {
  activeProvider: TerminalProvider;
  tabs: readonly Pick<TerminalTabInfo, "provider">[];
  usage: UsageResponse | null;
}): boolean {
  return (
    params.activeProvider === "agy" ||
    params.tabs.some((tab) => tab.provider === "agy") ||
    Boolean(params.usage && params.usage.buckets.length > 0)
  );
}

export function shouldLoadProviderModels(params: {
  connected: boolean;
  provider: TerminalProvider;
  cachedModels: readonly ModelOption[] | undefined;
  loading: boolean;
  error: string | null;
  allowRetryOnError?: boolean;
}): boolean {
  if (!params.connected || params.provider === "shell" || params.loading) {
    return false;
  }
  if (params.cachedModels && params.cachedModels.length > 0) {
    return false;
  }
  if (!params.allowRetryOnError && Boolean(params.error)) {
    return false;
  }
  return true;
}
