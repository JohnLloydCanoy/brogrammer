import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import {
  buildOrchestratorSelection,
  buildStandardSelection,
  getEligibleOrchestratorModels,
  pickDefaultEffortOption,
  type ModelFamily,
  type ModelSelection,
  type OrchestratorModelFamily,
  type StandardModelFamily,
} from "../../services/session/models";
import { COLORS, RADII } from "../../theme";
import type { EffortLevel } from "../../types/protocol";

const EFFORT_DESCRIPTIONS: Record<EffortLevel, string> = {
  none: "No extra thinking",
  low: "Fast and efficient",
  medium: "Balanced depth",
  high: "Extra thorough",
  xhigh: "Maximum depth",
  max: "Maximum depth",
};

function formatModelDisplayLabel(familyLabel: string): string {
  return familyLabel.replace(/^Gemini\s+/i, "").trim();
}

interface ModelPickerModalProps {
  visible: boolean;
  families: readonly ModelFamily[];
  selection: ModelSelection;
  loading: boolean;
  error: string | null;
  onSelect: (next: ModelSelection) => void;
  onRefresh?: () => void;
  onClose: () => void;
}

export function ModelPickerModal({
  visible,
  families,
  selection,
  loading,
  error,
  onSelect,
  onRefresh,
  onClose,
}: ModelPickerModalProps) {
  const { safeArea } = useBottomInset();
  const standardFamilies = families.filter(
    (f): f is StandardModelFamily => f.kind === "standard",
  );
  const planners = getEligibleOrchestratorModels(families, "planner");
  const executors = getEligibleOrchestratorModels(families, "executor");
  const orchestratorFamily = families.find(
    (f): f is OrchestratorModelFamily => f.kind === "orchestrator",
  );

  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [orchestratorOpen, setOrchestratorOpen] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<ModelSelection>(selection);
  const [plannerKey, setPlannerKey] = useState<string>("");
  const [plannerEffort, setPlannerEffort] = useState<string>("medium");
  const [executorKey, setExecutorKey] = useState<string>("");
  const [executorEffort, setExecutorEffort] = useState<string>("medium");
  const prevVisibleRef = useRef(false);

  useEffect(() => {
    const justOpened = visible && !prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (!visible) {
      return;
    }

    const defaultPlanner =
      (selection.kind === "orchestrator"
        ? planners.find((f) => f.familyKey === selection.plannerFamilyKey)
        : undefined) ?? planners[0];
    const defaultExecutor =
      (selection.kind === "orchestrator"
        ? executors.find((f) => f.familyKey === selection.executorFamilyKey)
        : undefined) ?? executors[0];

    const defaultStandardSelection = standardFamilies[0]
      ? buildStandardSelection(
          standardFamilies[0],
          pickDefaultEffortOption(standardFamilies[0], "medium"),
        )
      : selection;

    if (justOpened) {
      setPendingSelection(
        selection.kind === "default" ? defaultStandardSelection : selection,
      );
      setThinkingOpen(false);
      setOrchestratorOpen(selection.kind === "orchestrator");
      setPlannerKey(defaultPlanner?.familyKey ?? "");
      setPlannerEffort(
        selection.kind === "orchestrator"
          ? selection.plannerEffort
          : defaultPlanner
            ? pickDefaultEffortOption(defaultPlanner, "medium").effort
            : "medium",
      );
      setExecutorKey(defaultExecutor?.familyKey ?? "");
      setExecutorEffort(
        selection.kind === "orchestrator"
          ? selection.executorEffort
          : defaultExecutor
            ? pickDefaultEffortOption(defaultExecutor, "medium").effort
            : "medium",
      );
      return;
    }

    // Backfill concrete model selection if families finished loading while modal stayed open.
    if (pendingSelection.kind === "default" && standardFamilies[0]) {
      setPendingSelection(defaultStandardSelection);
    }
    if (!plannerKey && defaultPlanner) {
      setPlannerKey(defaultPlanner.familyKey);
      setPlannerEffort(pickDefaultEffortOption(defaultPlanner, "medium").effort);
    }
    if (!executorKey && defaultExecutor) {
      setExecutorKey(defaultExecutor.familyKey);
      setExecutorEffort(pickDefaultEffortOption(defaultExecutor, "medium").effort);
    }
  }, [
    visible,
    selection,
    families,
    pendingSelection.kind,
    plannerKey,
    executorKey,
    planners,
    executors,
  ]);

  const activePlanner = planners.find((f) => f.familyKey === plannerKey) ?? planners[0];
  const activeExecutor = executors.find((f) => f.familyKey === executorKey) ?? executors[0];
  const activeStandardFamily =
    (pendingSelection.kind === "standard"
      ? standardFamilies.find((f) => f.familyKey === pendingSelection.familyKey)
      : undefined) ?? standardFamilies[0];

  function updateOrchestratorDraft(
    planner: StandardModelFamily,
    pEffort: string,
    executor: StandardModelFamily,
    eEffort: string,
  ) {
    if (!orchestratorFamily) {
      return;
    }
    const pOpt =
      planner.options.find((o) => o.effort === pEffort) ??
      pickDefaultEffortOption(planner, "medium");
    const eOpt =
      executor.options.find((o) => o.effort === eEffort) ??
      pickDefaultEffortOption(executor, "medium");
    setPendingSelection(
      buildOrchestratorSelection(
        orchestratorFamily.defaultModelId,
        planner,
        pOpt,
        executor,
        eOpt,
      ),
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.dropdownCard, { marginTop: safeArea.paddingTop + 48 }]}
          onPress={() => {}}
        >
            {error ? (
              <View style={styles.errorRow}>
                <Text style={[styles.errorText, styles.rowTextWrap]}>{error}</Text>
                {onRefresh ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading models"
                    onPress={onRefresh}
                    style={styles.retryBtn}
                  >
                    <Text style={styles.retryText}>Retry</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {orchestratorOpen && orchestratorFamily && activePlanner && activeExecutor ? (
              <>
                <Pressable
                  style={({ pressed }) => [
                    styles.sectionHeader,
                    pressed ? styles.menuRowPressed : undefined,
                  ]}
                  onPress={() => setOrchestratorOpen(false)}
                >
                  <Ionicons name="chevron-back" size={16} color={COLORS.textSecondary} />
                  <Text style={[styles.sectionHeaderText, styles.rowTextWrap]}>
                    Orchestrator
                  </Text>
                </Pressable>
                <View style={styles.divider} />
                <View style={styles.orchestratorBody}>
                  <Text style={styles.subHeading}>Planner</Text>
                  <View style={styles.pillRow}>
                    {planners.map((p) => (
                      <Pressable
                        key={`planner-${p.familyKey}`}
                        style={[
                          styles.pill,
                          activePlanner.familyKey === p.familyKey
                            ? styles.pillSelected
                            : undefined,
                        ]}
                        onPress={() => {
                          const nextEffort = pickDefaultEffortOption(p, "medium").effort;
                          setPlannerKey(p.familyKey);
                          setPlannerEffort(nextEffort);
                          updateOrchestratorDraft(p, nextEffort, activeExecutor, executorEffort);
                        }}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            activePlanner.familyKey === p.familyKey
                              ? styles.pillTextSelected
                              : undefined,
                          ]}
                        >
                          {p.familyLabel}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <View style={styles.pillRow}>
                    {activePlanner.options.map((opt) => (
                      <Pressable
                        key={`pe-${opt.id}`}
                        style={[
                          styles.pill,
                          plannerEffort === opt.effort ? styles.pillSelected : undefined,
                        ]}
                        onPress={() => {
                          setPlannerEffort(opt.effort);
                          updateOrchestratorDraft(activePlanner, opt.effort, activeExecutor, executorEffort);
                        }}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            plannerEffort === opt.effort ? styles.pillTextSelected : undefined,
                          ]}
                        >
                          {opt.effortLabel}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <Text style={styles.subHeading}>Executor</Text>
                  <View style={styles.pillRow}>
                    {executors.map((e) => (
                      <Pressable
                        key={`executor-${e.familyKey}`}
                        style={[
                          styles.pill,
                          activeExecutor.familyKey === e.familyKey
                            ? styles.pillSelected
                            : undefined,
                        ]}
                        onPress={() => {
                          const nextEffort = pickDefaultEffortOption(e, "medium").effort;
                          setExecutorKey(e.familyKey);
                          setExecutorEffort(nextEffort);
                          updateOrchestratorDraft(activePlanner, plannerEffort, e, nextEffort);
                        }}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            activeExecutor.familyKey === e.familyKey
                              ? styles.pillTextSelected
                              : undefined,
                          ]}
                        >
                          {e.familyLabel}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <View style={styles.pillRow}>
                    {activeExecutor.options.map((opt) => (
                      <Pressable
                        key={`ee-${opt.id}`}
                        style={[
                          styles.pill,
                          executorEffort === opt.effort ? styles.pillSelected : undefined,
                        ]}
                        onPress={() => {
                          setExecutorEffort(opt.effort);
                          updateOrchestratorDraft(activePlanner, plannerEffort, activeExecutor, opt.effort);
                        }}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            executorEffort === opt.effort ? styles.pillTextSelected : undefined,
                          ]}
                        >
                          {opt.effortLabel}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </>
            ) : (
              <>
            {families.length === 0 && loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={COLORS.accent} />
                <Text style={styles.rowSubtitle}>Fetching live models...</Text>
              </View>
            ) : null}

            {families.length === 0 && !loading && !error ? (
              <View style={styles.loadingRow}>
                <Text style={[styles.rowSubtitle, styles.rowTextWrap]}>
                  No models available.
                </Text>
                {onRefresh ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Reload models"
                    onPress={onRefresh}
                    style={styles.retryBtn}
                  >
                    <Text style={styles.retryText}>Retry</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {standardFamilies.map((family) => {
              const selected =
                pendingSelection.kind === "standard" &&
                pendingSelection.familyKey === family.familyKey;
              return (
                <Pressable
                  key={family.familyKey}
                  style={({ pressed }) => [
                    styles.menuRow,
                    pressed ? styles.menuRowPressed : undefined,
                  ]}
                  onPress={() => {
                    const preferred =
                      pendingSelection.kind === "standard"
                        ? family.options.find((o) => o.effort === pendingSelection.effort)
                        : undefined;
                    const opt = preferred ?? pickDefaultEffortOption(family, "medium");
                    setPendingSelection(buildStandardSelection(family, opt));
                  }}
                >
                  <View style={styles.checkSlot}>
                    {selected ? (
                      <Ionicons name="checkmark" size={18} color={COLORS.textPrimary} />
                    ) : null}
                  </View>
                  <View style={styles.rowTextWrap}>
                    <Text style={styles.rowTitle}>
                      {formatModelDisplayLabel(family.familyLabel)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}

            {orchestratorFamily && activePlanner && activeExecutor ? (
              <Pressable
                style={({ pressed }) => [
                  styles.menuRow,
                  pressed ? styles.menuRowPressed : undefined,
                ]}
                onPress={() => {
                  updateOrchestratorDraft(
                    activePlanner,
                    plannerEffort,
                    activeExecutor,
                    executorEffort,
                  );
                  setOrchestratorOpen(true);
                }}
              >
                <View style={styles.checkSlot}>
                  {pendingSelection.kind === "orchestrator" ? (
                    <Ionicons name="checkmark" size={18} color={COLORS.textPrimary} />
                  ) : null}
                </View>
                <View style={styles.rowTextWrap}>
                  <Text style={styles.rowTitle}>Orchestrator</Text>
                  <Text style={styles.rowSubtitle}>Planner → Executor</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} />
              </Pressable>
            ) : null}

            {activeStandardFamily ? (
              <>
                <View style={styles.divider} />
                <Pressable
                  style={({ pressed }) => [
                    styles.sectionHeader,
                    pressed ? styles.menuRowPressed : undefined,
                  ]}
                  onPress={() => setThinkingOpen((prev) => !prev)}
                >
                  <Text style={styles.sectionHeaderText}>Thinking</Text>
                  <Ionicons
                    name={thinkingOpen ? "chevron-up" : "chevron-down"}
                    size={16}
                    color={COLORS.textSecondary}
                  />
                </Pressable>

                {thinkingOpen
                  ? activeStandardFamily.options.map((opt) => {
                      const selected =
                        pendingSelection.kind === "standard" &&
                        pendingSelection.modelId === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={({ pressed }) => [
                            styles.menuRow,
                            pressed ? styles.menuRowPressed : undefined,
                          ]}
                          onPress={() => {
                            setPendingSelection(
                              buildStandardSelection(activeStandardFamily, opt),
                            );
                          }}
                        >
                          <View style={styles.checkSlot}>
                            {selected ? (
                              <Ionicons name="checkmark" size={18} color={COLORS.textPrimary} />
                            ) : null}
                          </View>
                          <View style={styles.rowTextWrap}>
                            <Text style={styles.rowTitle}>{opt.effortLabel}</Text>
                            <Text style={styles.rowSubtitle}>
                              {EFFORT_DESCRIPTIONS[opt.effort]}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })
                  : null}
              </>
            ) : null}
              </>
            )}

            <View style={styles.divider} />
            <View style={styles.footerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel model selection"
                onPress={onClose}
                style={({ pressed }) => [
                  styles.cancelBtn,
                  pressed ? styles.btnPressed : undefined,
                ]}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Apply model selection"
                disabled={pendingSelection.kind === "default"}
                onPress={() => {
                  onSelect(pendingSelection);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.applyBtn,
                  pendingSelection.kind === "default" ? styles.btnDisabled : undefined,
                  pressed && pendingSelection.kind !== "default" ? styles.btnPressed : undefined,
                ]}
              >
                <Text style={styles.applyBtnText}>Apply</Text>
              </Pressable>
            </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    paddingHorizontal: 16,
  },
  dropdownCard: {
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.md,
    paddingVertical: 6,
    width: "80%",
    maxWidth: 320,
    alignSelf: "center",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  errorText: {
    color: COLORS.dangerSoft,
    fontSize: 12,
  },
  retryBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  retryText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "600",
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 8,
  },
  menuRowPressed: {
    backgroundColor: COLORS.surfaceElevated,
  },
  checkSlot: {
    width: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTextWrap: {
    flex: 1,
    gap: 1,
  },
  rowTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "500",
  },
  rowSubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderSubtle,
    marginVertical: 4,
    marginHorizontal: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  sectionHeaderText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "500",
  },
  orchestratorBody: {
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 8,
  },
  subHeading: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  pill: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pillSelected: {
    backgroundColor: COLORS.surfaceAlt,
  },
  pillText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  pillTextSelected: {
    color: COLORS.accent,
  },
  footerActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 2,
    paddingBottom: 4,
  },
  cancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  cancelBtnText: {
    color: COLORS.textBody,
    fontSize: 12,
    fontWeight: "600",
  },
  applyBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.accent,
  },
  applyBtnText: {
    color: COLORS.textOnAccent,
    fontSize: 12,
    fontWeight: "700",
  },
  btnPressed: {
    opacity: 0.72,
  },
  btnDisabled: {
    opacity: 0.45,
  },
});
