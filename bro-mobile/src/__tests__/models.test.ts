import {
  DEFAULT_MODEL_SELECTION,
  formatHeaderLabelFromMeta,
  formatHeaderModelEffortLabel,
  formatModelSelectionLabel,
  formatQuotaPill,
  formatQuotaReset,
  getEligibleOrchestratorModels,
  groupModelOptions,
  mergeCachedModelMeta,
  pickDefaultEffortOption,
  selectQuotaBucketForSelection,
  shouldLoadProviderModels,
  shouldShowAccountQuota,
  toCommandModelFields,
} from "../services/session/models";
import type { ModelOption, UsageResponse } from "../types/protocol";

const SAMPLE_MODELS: ModelOption[] = [
  { id: "gemini-4-neon-high", display_name: "Gemini 4 Neon (High)" },
  { id: "gemini-4-neon-xhigh", display_name: "Gemini 4 Neon (XHigh)" },
  { id: "gemini-4-neon-medium", display_name: "Gemini 4 Neon (Medium)" },
  { id: "gemini-4-neon-low", display_name: "Gemini 4 Neon (Low)" },
  { id: "gemini-4-hydrogen-high", display_name: "Gemini 4 Hydrogen (High)" },
  { id: "gemini-4-hydrogen-medium", display_name: "Gemini 4 Hydrogen (Medium)" },
  { id: "gemini-4-hydrogen-low", display_name: "Gemini 4 Hydrogen (Low)" },
  { id: "gemini-pro-orchestrator-neon", display_name: "Orchestrator (Neon)" },
  { id: "gemini-pro-orchestrator", display_name: "Orchestrator (Carbon)" },
  { id: "claude-opus-5-5-low", display_name: "Claude Opus 5.5 (Low)" },
  { id: "claude-opus-5-5-medium", display_name: "Claude Opus 5.5 (Medium)" },
  { id: "claude-opus-5-5-high", display_name: "Claude Opus 5.5 (High)" },
];

const SAMPLE_USAGE: UsageResponse = {
  fetched_at: "2026-12-11T03:00:00Z",
  buckets: [
    {
      group: "Gemini Models",
      five_hour: { remaining_percent: 48, reset_at: "2026-12-11T04:36:37Z" },
      weekly: { remaining_percent: 20, reset_at: "2026-12-13T08:14:22Z" },
    },
    {
      group: "Claude and GPT models",
      five_hour: { remaining_percent: 100, reset_at: null },
      weekly: { remaining_percent: 5, reset_at: "2026-12-17T03:27:23Z" },
    },
  ],
};

describe("model grouping, Orchestrator voice flow, and quota helpers", () => {
  it("groups standard families sorted lowest->highest and collapses Orchestrator into one entry", () => {
    const families = groupModelOptions(SAMPLE_MODELS);
    expect(families.map((f) => f.familyLabel)).toEqual([
      "Gemini 4 Neon",
      "Gemini 4 Hydrogen",
      "Orchestrator",
      "Claude Opus 5.5",
    ]);

    const neon = families[0];
    expect(neon.kind).toBe("standard");
    if (neon.kind === "standard") {
      expect(neon.options.map((o) => o.effort)).toEqual(["low", "medium", "high", "xhigh"]);
    }

    const orch = families[2];
    expect(orch).toEqual({
      kind: "orchestrator",
      familyKey: "orchestrator",
      familyLabel: "Orchestrator",
      defaultModelId: "gemini-pro-orchestrator",
    });

    const planners = getEligibleOrchestratorModels(families, "planner");
    expect(planners[0].familyLabel).toBe("Gemini 4 Neon");
    const executors = getEligibleOrchestratorModels(families, "executor");
    expect(executors[0].familyLabel).toBe("Gemini 4 Hydrogen");
  });

  it("formats model selection labels and command payload fields", () => {
    expect(formatModelSelectionLabel(DEFAULT_MODEL_SELECTION)).toBe("Host Default");
    expect(toCommandModelFields(DEFAULT_MODEL_SELECTION)).toEqual({});
    expect(
      toCommandModelFields({
        kind: "orchestrator",
        modelId: "gemini-pro-orchestrator",
        plannerFamilyKey: "gemini 4 neon",
        plannerLabel: "Gemini 4 Neon",
        plannerEffort: "medium",
        plannerDisplayName: "Gemini 4 Neon (Medium)",
        executorFamilyKey: "gemini 4 hydrogen",
        executorLabel: "Gemini 4 Hydrogen",
        executorEffort: "medium",
        executorDisplayName: "Gemini 4 Hydrogen (Medium)",
      }),
    ).toEqual({
      model: "gemini-pro-orchestrator",
      orchestrator: {
        planner: "Gemini 4 Neon (Medium)",
        executor: "Gemini 4 Hydrogen (Medium)",
      },
    });
  });

  it("tracks active model family quota bucket, pill color thresholds, and 100% Full reset", () => {
    const geminiBucket = selectQuotaBucketForSelection(DEFAULT_MODEL_SELECTION, SAMPLE_USAGE);
    expect(geminiBucket?.group).toBe("Gemini Models");
    expect(formatQuotaPill(geminiBucket)).toEqual({
      label: "5h 48% · Wk 20%",
      color: "#FBBF24",
      bgColor: "#451A03",
    });

    const claudeBucket = selectQuotaBucketForSelection(
      {
        kind: "standard",
        familyKey: "claude opus 5.5",
        familyLabel: "Claude Opus 5.5",
        modelId: "claude-opus-5-5-high",
        effort: "high",
        displayName: "Claude Opus 5.5 (High)",
      },
      SAMPLE_USAGE,
    );
    expect(claudeBucket?.group).toBe("Claude and GPT models");
    expect(formatQuotaPill(claudeBucket)).toEqual({
      label: "5h 100% · Wk 5%",
      color: "#FB7185",
      bgColor: "#3F1D2B",
    });
    expect(formatQuotaReset(null, 100)).toBe("Full");
    expect(pickDefaultEffortOption(getEligibleOrchestratorModels(groupModelOptions(SAMPLE_MODELS), "planner")[0], "xhigh").effort).toBe("xhigh");
  });

  it("groups Claude and Codex @effort models and formats compact header model+effort labels", () => {
    const providerModels: ModelOption[] = [
      { id: "claude-opus@low", display_name: "Claude Opus (Low)" },
      { id: "claude-opus@high", display_name: "Claude Opus (High)" },
      { id: "gpt-5.1-codex-max@medium", display_name: "GPT-5.1 Codex Max (Medium)" },
      { id: "gpt-5.1-codex-max@high", display_name: "GPT-5.1 Codex Max (High)" },
    ];
    const families = groupModelOptions(providerModels);
    expect(families.map((f) => f.familyLabel)).toEqual(["Claude Opus", "GPT-5.1 Codex Max"]);
    expect(families[0].kind === "standard" ? families[0].options.map((o) => o.effort) : []).toEqual([
      "low",
      "high",
    ]);
    expect(families[1].kind === "standard" ? families[1].options.map((o) => o.effort) : []).toEqual([
      "medium",
      "high",
    ]);

    expect(formatHeaderModelEffortLabel(DEFAULT_MODEL_SELECTION)).toBe("Neon · Med");
    expect(
      formatHeaderModelEffortLabel(DEFAULT_MODEL_SELECTION, {
        provider: "claude",
        providerModels,
      }),
    ).toBe("Opus · Low");
    expect(
      formatHeaderModelEffortLabel(DEFAULT_MODEL_SELECTION, { provider: "codex" }),
    ).toBe("Codex · Med");
    expect(
      formatHeaderModelEffortLabel({
        kind: "standard",
        familyKey: "gemini 4 neon",
        familyLabel: "Gemini 4 Neon",
        modelId: "gemini-4-neon-high",
        effort: "high",
        displayName: "Gemini 4 Neon (High)",
      }),
    ).toBe("Neon · High");
    expect(
      formatHeaderModelEffortLabel({
        kind: "standard",
        familyKey: "claude opus",
        familyLabel: "Claude Opus",
        modelId: "claude-opus@medium",
        effort: "medium",
        displayName: "Claude Opus (Medium)",
      }),
    ).toBe("Opus · Med");
    expect(
      formatHeaderModelEffortLabel({
        kind: "standard",
        familyKey: "gpt-5.4",
        familyLabel: "GPT-5.4",
        modelId: "gpt-5.4@high",
        effort: "high",
        displayName: "GPT-5.4 (High)",
      }),
    ).toBe("GPT-5.4 · High");
    expect(
      formatHeaderModelEffortLabel({
        kind: "orchestrator",
        modelId: "gemini-pro-orchestrator",
        plannerFamilyKey: "gemini 4 neon",
        plannerLabel: "Gemini 4 Neon",
        plannerEffort: "high",
        plannerDisplayName: "Gemini 4 Neon (High)",
        executorFamilyKey: "gemini 4 hydrogen",
        executorLabel: "Gemini 4 Hydrogen",
        executorEffort: "medium",
        executorDisplayName: "Gemini 4 Hydrogen (Medium)",
      }),
    ).toBe("Orch · Neon (High)/Hydrogen (Med)");
  });

  it("auto-syncs header label from live ChatMeta and falls back when absent", () => {
    expect(
      formatHeaderLabelFromMeta(
        {
          provider: "agy",
          is_alternate_buffer: false,
          model: "Gemini Hydrogen",
          effort: "medium",
          mode: "auto",
          notice: "Model set to Gemini Hydrogen (Medium)",
        },
        DEFAULT_MODEL_SELECTION,
      ),
    ).toBe("Hydrogen · Med");
    expect(
      formatHeaderLabelFromMeta(
        {
          provider: "claude",
          is_alternate_buffer: false,
          model: "Claude Opus",
          effort: "high",
        },
        DEFAULT_MODEL_SELECTION,
      ),
    ).toBe("Opus · High");
    expect(
      formatHeaderLabelFromMeta(
        { provider: "agy", is_alternate_buffer: false },
        {
          kind: "standard",
          familyKey: "gemini 4 neon",
          familyLabel: "Gemini 4 Neon",
          modelId: "gemini-4-neon-high",
          effort: "high",
          displayName: "Gemini 4 Neon (High)",
        },
      ),
    ).toBe("Neon · High");
    expect(
      formatHeaderLabelFromMeta(null, DEFAULT_MODEL_SELECTION, {
        provider: "agy",
      }),
    ).toBe("Neon · Med");
    expect(
      formatHeaderLabelFromMeta(null, DEFAULT_MODEL_SELECTION, {
        provider: "claude",
      }),
    ).toBe("Sonnet · Med");
    expect(
      formatHeaderLabelFromMeta(null, DEFAULT_MODEL_SELECTION, {
        provider: "codex",
      }),
    ).toBe("Codex · Med");
    expect(
      formatHeaderLabelFromMeta(null, DEFAULT_MODEL_SELECTION, {
        provider: "agy",
        lastKnownMeta: { model: "Gemini Helium", effort: "low" },
      }),
    ).toBe("Helium · Low");
    expect(
      formatHeaderLabelFromMeta(
        { provider: "agy", is_alternate_buffer: false, model: "Gemini Helium" },
        DEFAULT_MODEL_SELECTION,
        {
          provider: "agy",
          lastKnownMeta: { model: "Gemini Helium", effort: "high" },
        },
      ),
    ).toBe("Helium · High");
    expect(
      formatHeaderLabelFromMeta(
        null,
        DEFAULT_MODEL_SELECTION,
        {
          provider: "agy",
          providerModels: SAMPLE_MODELS,
        },
      ),
    ).toBe("Neon · Med");

    const preserved = mergeCachedModelMeta(
      { model: "Gemini Helium", effort: "high" },
      { model: "Gemini Helium", effort: null },
    );
    expect(preserved).toEqual({ model: "Gemini Helium", effort: "high" });
    expect(
      mergeCachedModelMeta(preserved, { model: "Gemini Neon", effort: "low" }),
    ).toEqual({ model: "Gemini Neon", effort: "low" });
  });

  it("shows AGY quota only when an agy tab exists or prior usage buckets are present", () => {
    expect(
      shouldShowAccountQuota({
        activeProvider: "claude",
        tabs: [{ provider: "claude" }, { provider: "shell" }],
        usage: null,
      }),
    ).toBe(false);
    expect(
      shouldShowAccountQuota({
        activeProvider: "codex",
        tabs: [{ provider: "codex" }],
        usage: { fetched_at: "2026-12-26T00:00:00Z", buckets: [] },
      }),
    ).toBe(false);
    expect(
      shouldShowAccountQuota({
        activeProvider: "agy",
        tabs: [{ provider: "agy" }],
        usage: null,
      }),
    ).toBe(true);
    expect(
      shouldShowAccountQuota({
        activeProvider: "shell",
        tabs: [{ provider: "shell" }, { provider: "agy" }],
        usage: null,
      }),
    ).toBe(true);
    expect(
      shouldShowAccountQuota({
        activeProvider: "claude",
        tabs: [{ provider: "claude" }],
        usage: SAMPLE_USAGE,
      }),
    ).toBe(true);
  });

  it("gates provider model fetches on connection, emptiness, loading, and retry mode", () => {
    const base = {
      connected: true,
      provider: "agy" as const,
      cachedModels: undefined as readonly ModelOption[] | undefined,
      loading: false,
      error: null as string | null,
    };

    expect(shouldLoadProviderModels({ ...base, connected: false })).toBe(false);
    expect(shouldLoadProviderModels({ ...base, provider: "shell" })).toBe(false);
    expect(shouldLoadProviderModels({ ...base, loading: true })).toBe(false);
    expect(shouldLoadProviderModels({ ...base, cachedModels: SAMPLE_MODELS })).toBe(false);

    expect(shouldLoadProviderModels({ ...base, cachedModels: undefined })).toBe(true);
    expect(shouldLoadProviderModels({ ...base, cachedModels: [] })).toBe(true);
    expect(shouldLoadProviderModels({ ...base, provider: "claude", cachedModels: [] })).toBe(true);
    expect(shouldLoadProviderModels({ ...base, provider: "codex", cachedModels: undefined })).toBe(true);

    expect(shouldLoadProviderModels({ ...base, error: "timeout" })).toBe(false);
    expect(
      shouldLoadProviderModels({ ...base, error: "timeout", allowRetryOnError: false }),
    ).toBe(false);
    expect(
      shouldLoadProviderModels({ ...base, error: "timeout", allowRetryOnError: true }),
    ).toBe(true);
  });
});
