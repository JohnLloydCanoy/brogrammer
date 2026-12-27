import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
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
import type { EffortLevel } from "../../types/protocol";
import { SettingsMonoButton } from "../settings/SettingsPixelControls";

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
  uiTheme?: UiThemeId;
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
  uiTheme = DEFAULT_UI_THEME,
  onSelect,
  onRefresh,
  onClose,
}: ModelPickerModalProps) {
  const palette = resolveHomeTheme(uiTheme);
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

  const showOrchestratorView =
    orchestratorOpen && Boolean(orchestratorFamily && activePlanner && activeExecutor);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: palette.scrim }]}
        onPress={onClose}
      >
        <Pressable
          style={[
            styles.dropdownCard,
            {
              marginTop: safeArea.paddingTop + 48,
              backgroundColor: palette.elevated,
              borderColor: palette.borderAccent,
            },
          ]}
          onPress={() => {}}
        >
          {showOrchestratorView ? (
            <Pressable
              style={({ pressed }) => [
                styles.topBar,
                {
                  backgroundColor: pressed ? palette.highlight : palette.well,
                  borderBottomColor: palette.borderSubtle,
                },
              ]}
              onPress={() => setOrchestratorOpen(false)}
            >
              <View style={styles.backTitleRow}>
                <Ionicons name="chevron-back" size={16} color={palette.textSecondary} />
                <Text style={[styles.backTitleText, { color: palette.textPrimary }]}>
                  ORCHESTRATOR
                </Text>
              </View>
            </Pressable>
          ) : (
            <View
              style={[
                styles.topBar,
                {
                  backgroundColor: palette.well,
                  borderBottomColor: palette.borderSubtle,
                },
              ]}
            >
              <Text style={[styles.eyebrowText, { color: palette.textMuted }]}>
                SELECT MODEL
              </Text>
              {onRefresh ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh models"
                  hitSlop={8}
                  onPress={onRefresh}
                  style={({ pressed }) => [
                    styles.refreshIconBtn,
                    pressed ? { opacity: 0.65 } : undefined,
                  ]}
                >
                  <Ionicons name="refresh" size={15} color={palette.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          )}

          {error ? (
            <View
              style={[
                styles.errorBanner,
                {
                  borderColor: palette.dangerBorder,
                  backgroundColor: palette.dangerMuted,
                },
              ]}
            >
              <Text style={[styles.errorText, { color: palette.dangerText }]}>{error}</Text>
              {onRefresh ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading models"
                  onPress={onRefresh}
                  style={({ pressed }) => [
                    styles.retryBtn,
                    {
                      borderColor: palette.dangerBorder,
                      backgroundColor: pressed ? palette.danger : "transparent",
                    },
                  ]}
                >
                  <Text style={[styles.retryText, { color: palette.dangerText }]}>
                    RETRY
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <ScrollView style={styles.bodyScroll} keyboardShouldPersistTaps="handled">
            {showOrchestratorView && activePlanner && activeExecutor ? (
              <View style={styles.orchestratorBody}>
                <Text style={[styles.subHeading, { color: palette.textMuted }]}>
                  PLANNER
                </Text>
                <View style={styles.chipRow}>
                  {planners.map((p) => {
                    const selected = activePlanner.familyKey === p.familyKey;
                    return (
                      <Pressable
                        key={`planner-${p.familyKey}`}
                        style={[
                          styles.chip,
                          selected
                            ? {
                                backgroundColor: palette.accent,
                                borderColor: palette.accent,
                              }
                            : {
                                backgroundColor: palette.well,
                                borderColor: palette.borderDefault,
                              },
                        ]}
                        onPress={() => {
                          const nextEffort = pickDefaultEffortOption(p, "medium").effort;
                          setPlannerKey(p.familyKey);
                          setPlannerEffort(nextEffort);
                          updateOrchestratorDraft(
                            p,
                            nextEffort,
                            activeExecutor,
                            executorEffort,
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color: selected ? palette.onAccent : palette.textSecondary,
                              fontFamily: selected
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                            },
                          ]}
                        >
                          {p.familyLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.chipRow}>
                  {activePlanner.options.map((opt) => {
                    const selected = plannerEffort === opt.effort;
                    return (
                      <Pressable
                        key={`pe-${opt.id}`}
                        style={[
                          styles.chip,
                          selected
                            ? {
                                backgroundColor: palette.accent,
                                borderColor: palette.accent,
                              }
                            : {
                                backgroundColor: palette.well,
                                borderColor: palette.borderDefault,
                              },
                        ]}
                        onPress={() => {
                          setPlannerEffort(opt.effort);
                          updateOrchestratorDraft(
                            activePlanner,
                            opt.effort,
                            activeExecutor,
                            executorEffort,
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color: selected ? palette.onAccent : palette.textSecondary,
                              fontFamily: selected
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                            },
                          ]}
                        >
                          {opt.effortLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text
                  style={[
                    styles.subHeading,
                    styles.subHeadingSpaced,
                    { color: palette.textMuted },
                  ]}
                >
                  EXECUTOR
                </Text>
                <View style={styles.chipRow}>
                  {executors.map((e) => {
                    const selected = activeExecutor.familyKey === e.familyKey;
                    return (
                      <Pressable
                        key={`executor-${e.familyKey}`}
                        style={[
                          styles.chip,
                          selected
                            ? {
                                backgroundColor: palette.accent,
                                borderColor: palette.accent,
                              }
                            : {
                                backgroundColor: palette.well,
                                borderColor: palette.borderDefault,
                              },
                        ]}
                        onPress={() => {
                          const nextEffort = pickDefaultEffortOption(e, "medium").effort;
                          setExecutorKey(e.familyKey);
                          setExecutorEffort(nextEffort);
                          updateOrchestratorDraft(
                            activePlanner,
                            plannerEffort,
                            e,
                            nextEffort,
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color: selected ? palette.onAccent : palette.textSecondary,
                              fontFamily: selected
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                            },
                          ]}
                        >
                          {e.familyLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.chipRow}>
                  {activeExecutor.options.map((opt) => {
                    const selected = executorEffort === opt.effort;
                    return (
                      <Pressable
                        key={`ee-${opt.id}`}
                        style={[
                          styles.chip,
                          selected
                            ? {
                                backgroundColor: palette.accent,
                                borderColor: palette.accent,
                              }
                            : {
                                backgroundColor: palette.well,
                                borderColor: palette.borderDefault,
                              },
                        ]}
                        onPress={() => {
                          setExecutorEffort(opt.effort);
                          updateOrchestratorDraft(
                            activePlanner,
                            plannerEffort,
                            activeExecutor,
                            opt.effort,
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            {
                              color: selected ? palette.onAccent : palette.textSecondary,
                              fontFamily: selected
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                            },
                          ]}
                        >
                          {opt.effortLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : (
              <>
                {families.length === 0 && loading ? (
                  <View style={styles.stateRow}>
                    <ActivityIndicator size="small" color={palette.accent} />
                    <Text style={[styles.stateText, { color: palette.textMuted }]}>
                      Fetching live models...
                    </Text>
                  </View>
                ) : null}

                {families.length === 0 && !loading && !error ? (
                  <View style={styles.stateRow}>
                    <Text
                      style={[
                        styles.stateText,
                        styles.rowTextWrap,
                        { color: palette.textMuted },
                      ]}
                    >
                      No models available.
                    </Text>
                    {onRefresh ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Reload models"
                        onPress={onRefresh}
                        style={({ pressed }) => [
                          styles.retryBtn,
                          {
                            borderColor: palette.borderDefault,
                            backgroundColor: pressed ? palette.highlight : palette.well,
                          },
                        ]}
                      >
                        <Text style={[styles.retryText, { color: palette.textPrimary }]}>
                          RETRY
                        </Text>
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
                        {
                          backgroundColor: pressed
                            ? palette.highlight
                            : selected
                              ? palette.card
                              : "transparent",
                        },
                      ]}
                      onPress={() => {
                        const preferred =
                          pendingSelection.kind === "standard"
                            ? family.options.find(
                                (o) => o.effort === pendingSelection.effort,
                              )
                            : undefined;
                        const opt = preferred ?? pickDefaultEffortOption(family, "medium");
                        setPendingSelection(buildStandardSelection(family, opt));
                      }}
                    >
                      <View style={styles.checkSlot}>
                        {selected ? (
                          <Ionicons name="checkmark" size={16} color={palette.accent} />
                        ) : null}
                      </View>
                      <View style={styles.rowTextWrap}>
                        <Text
                          style={[
                            styles.rowTitle,
                            {
                              color: selected ? palette.accentText : palette.textPrimary,
                            },
                          ]}
                        >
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
                      {
                        backgroundColor: pressed
                          ? palette.highlight
                          : pendingSelection.kind === "orchestrator"
                            ? palette.card
                            : "transparent",
                      },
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
                        <Ionicons name="checkmark" size={16} color={palette.accent} />
                      ) : null}
                    </View>
                    <View style={styles.rowTextWrap}>
                      <Text
                        style={[
                          styles.rowTitle,
                          {
                            color:
                              pendingSelection.kind === "orchestrator"
                                ? palette.accentText
                                : palette.textPrimary,
                          },
                        ]}
                      >
                        Orchestrator
                      </Text>
                      <Text style={[styles.rowSubtitle, { color: palette.textMuted }]}>
                        Planner → Executor
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={palette.textSecondary}
                    />
                  </Pressable>
                ) : null}

                {activeStandardFamily ? (
                  <>
                    <Pressable
                      style={({ pressed }) => [
                        styles.sectionHeader,
                        {
                          backgroundColor: pressed ? palette.highlight : palette.well,
                          borderTopColor: palette.borderSubtle,
                          borderBottomColor: palette.borderSubtle,
                          borderBottomWidth: thinkingOpen ? 1 : 0,
                        },
                      ]}
                      onPress={() => setThinkingOpen((prev) => !prev)}
                    >
                      <Text
                        style={[
                          styles.sectionHeaderText,
                          { color: palette.textSecondary },
                        ]}
                      >
                        THINKING
                      </Text>
                      <Ionicons
                        name={thinkingOpen ? "chevron-up" : "chevron-down"}
                        size={16}
                        color={palette.textMuted}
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
                                {
                                  backgroundColor: pressed
                                    ? palette.highlight
                                    : selected
                                      ? palette.card
                                      : "transparent",
                                },
                              ]}
                              onPress={() => {
                                setPendingSelection(
                                  buildStandardSelection(activeStandardFamily, opt),
                                );
                              }}
                            >
                              <View style={styles.checkSlot}>
                                {selected ? (
                                  <Ionicons
                                    name="checkmark"
                                    size={16}
                                    color={palette.accent}
                                  />
                                ) : null}
                              </View>
                              <View style={styles.rowTextWrap}>
                                <Text
                                  style={[
                                    styles.rowTitle,
                                    {
                                      color: selected
                                        ? palette.accentText
                                        : palette.textPrimary,
                                    },
                                  ]}
                                >
                                  {opt.effortLabel}
                                </Text>
                                <Text
                                  style={[
                                    styles.rowSubtitle,
                                    { color: palette.textMuted },
                                  ]}
                                >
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
          </ScrollView>

          <View
            style={[
              styles.footerActions,
              {
                borderTopColor: palette.borderSubtle,
                backgroundColor: palette.well,
              },
            ]}
          >
            <SettingsMonoButton
              label="Cancel"
              variant="secondary"
              size="sm"
              flex={1}
              onPress={onClose}
              palette={palette}
            />
            <SettingsMonoButton
              label="Apply"
              variant="primary"
              size="sm"
              flex={1.2}
              disabled={pendingSelection.kind === "default"}
              onPress={() => {
                onSelect(pendingSelection);
                onClose();
              }}
              palette={palette}
            />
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
    width: "88%",
    maxWidth: 340,
    alignSelf: "center",
    borderWidth: 1,
    borderRadius: 4,
    overflow: "hidden",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  eyebrowText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  backTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  backTitleText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  refreshIconBtn: {
    padding: 2,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 12,
    marginTop: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 4,
  },
  errorText: {
    flex: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  retryBtn: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  retryText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
  },
  bodyScroll: {
    maxHeight: 380,
  },
  stateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  stateText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  checkSlot: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTextWrap: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
  },
  rowSubtitle: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 11,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  sectionHeaderText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  orchestratorBody: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  subHeading: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  subHeadingSpaced: {
    marginTop: 4,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 11,
  },
  footerActions: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
});
