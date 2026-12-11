import {
  DEFAULT_MODEL_SELECTION,
  formatModelSelectionLabel,
  formatQuotaPill,
  formatQuotaReset,
  getEligibleOrchestratorModels,
  groupModelOptions,
  pickDefaultEffortOption,
  resolveEffortShortcut,
  selectQuotaBucketForSelection,
  startVoiceModelMenu,
  stepVoiceModelMenu,
  toCommandModelFields,
} from "../services/models";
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

  it("handles Effort shortcuts cleanly, clamping XHigh to High on Claude Opus", () => {
    const families = groupModelOptions(SAMPLE_MODELS);
    const opus = families[3];
    if (opus.kind !== "standard") {
      throw new Error("expected standard family");
    }
    const baseSelection = {
      kind: "standard" as const,
      familyKey: opus.familyKey,
      familyLabel: opus.familyLabel,
      modelId: opus.options[0].id,
      effort: opus.options[0].effort,
      displayName: opus.options[0].displayName,
    };

    const clamped = resolveEffortShortcut(baseSelection, families, "xhigh");
    expect(clamped.ok).toBe(true);
    if (clamped.ok) {
      expect(clamped.nextSelection.kind === "standard" && clamped.nextSelection.effort).toBe("high");
      expect(clamped.spokenCue).toContain("maxes out at High");
    }

    const onDefault = resolveEffortShortcut(DEFAULT_MODEL_SELECTION, families, "high");
    expect(onDefault.ok).toBe(false);
    expect(onDefault.spokenCue).toContain("Change Model");
  });

  it("walks standard and 4-step Orchestrator voice menus with 10s defaults and WS payloads", () => {
    const families = groupModelOptions(SAMPLE_MODELS);
    const menu = startVoiceModelMenu(families);
    expect(menu.nextFlowState).toBe("select_model");
    expect(menu.feedBody).toContain("1. Host Default");
    expect(menu.feedBody).toContain("2. Gemini 4 Neon");
    expect(menu.feedBody).toContain("4. Orchestrator");

    // Picking index 3 -> Orchestrator enters planner model step with Neon as #1.
    const orchPlanner = stepVoiceModelMenu(
      menu.context!,
      DEFAULT_MODEL_SELECTION,
      "select_model",
      3,
    );
    expect(orchPlanner.nextFlowState).toBe("select_planner_model");
    expect(orchPlanner.feedBody).toContain("1. Gemini 4 Neon");

    // 10s timeout on planner defaults to Neon (#1) -> planner effort step.
    const plannerTimeout = stepVoiceModelMenu(
      orchPlanner.context!,
      DEFAULT_MODEL_SELECTION,
      "select_planner_model",
      null,
    );
    expect(plannerTimeout.nextFlowState).toBe("select_planner_effort");

    // 10s timeout on planner effort defaults to Medium -> executor model with Hydrogen as #1.
    const execModelStep = stepVoiceModelMenu(
      plannerTimeout.context!,
      DEFAULT_MODEL_SELECTION,
      "select_planner_effort",
      null,
    );
    expect(execModelStep.nextFlowState).toBe("select_executor_model");
    expect(execModelStep.feedBody).toContain("1. Gemini 4 Hydrogen");

    // Pick Hydrogen (#1 -> index 0) -> pick XHigh or timeout to Medium -> applies Orchestrator!
    const execEffortStep = stepVoiceModelMenu(
      execModelStep.context!,
      DEFAULT_MODEL_SELECTION,
      "select_executor_model",
      0,
    );
    expect(execEffortStep.nextFlowState).toBe("select_executor_effort");

    const done = stepVoiceModelMenu(
      execEffortStep.context!,
      DEFAULT_MODEL_SELECTION,
      "select_executor_effort",
      null,
    );
    expect(done.nextFlowState).toBe("normal");
    expect(done.appliedSelection).toBeDefined();
    expect(formatModelSelectionLabel(done.appliedSelection!)).toBe(
      "Orchestrator: Neon (Med) -> Hydrogen (Med)",
    );
    expect(toCommandModelFields(done.appliedSelection!)).toEqual({
      model: "gemini-pro-orchestrator",
      orchestrator: {
        planner: "Gemini 4 Neon (Medium)",
        executor: "Gemini 4 Hydrogen (Medium)",
      },
    });
    expect(toCommandModelFields(DEFAULT_MODEL_SELECTION)).toEqual({});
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
});
