import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  buildOrchestratorSelection,
  buildStandardSelection,
  getEligibleOrchestratorModels,
  pickDefaultEffortOption,
  type ModelFamily,
  type ModelSelection,
  type OrchestratorModelFamily,
} from "../services/models";

interface ModelPickerModalProps {
  visible: boolean;
  families: readonly ModelFamily[];
  selection: ModelSelection;
  loading: boolean;
  error: string | null;
  onSelect: (next: ModelSelection) => void;
  onRefresh: () => void;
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
  const planners = getEligibleOrchestratorModels(families, "planner");
  const executors = getEligibleOrchestratorModels(families, "executor");
  const orchestratorFamily = families.find(
    (f): f is OrchestratorModelFamily => f.kind === "orchestrator",
  );

  const [plannerKey, setPlannerKey] = useState<string>("");
  const [plannerEffort, setPlannerEffort] = useState<string>("medium");
  const [executorKey, setExecutorKey] = useState<string>("");
  const [executorEffort, setExecutorEffort] = useState<string>("medium");

  useEffect(() => {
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
  }, [visible, selection, families]);

  const activePlanner = planners.find((f) => f.familyKey === plannerKey) ?? planners[0];
  const activeExecutor = executors.find((f) => f.familyKey === executorKey) ?? executors[0];

  function handleApplyOrchestrator() {
    if (!orchestratorFamily || !activePlanner || !activeExecutor) {
      return;
    }
    const pOpt =
      activePlanner.options.find((o) => o.effort === plannerEffort) ??
      pickDefaultEffortOption(activePlanner, "medium");
    const eOpt =
      activeExecutor.options.find((o) => o.effort === executorEffort) ??
      pickDefaultEffortOption(activeExecutor, "medium");
    onSelect(
      buildOrchestratorSelection(
        orchestratorFamily.defaultModelId,
        activePlanner,
        pOpt,
        activeExecutor,
        eOpt,
      ),
    );
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Select Model & Effort</Text>
            <View style={styles.headerActions}>
              <Pressable onPress={onRefresh} style={styles.refreshBtn} disabled={loading}>
                <Text style={styles.refreshText}>{loading ? "Loading..." : "Refresh"}</Text>
              </Pressable>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            <Pressable
              style={[
                styles.card,
                selection.kind === "default" ? styles.cardSelected : undefined,
              ]}
              onPress={() => {
                onSelect({ kind: "default" });
                onClose();
              }}
            >
              <Text style={styles.cardTitle}>Host Default</Text>
              <Text style={styles.cardSub}>Use your laptop&apos;s saved agy model & effort</Text>
            </Pressable>

            {families.length === 0 && loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#38BDF8" />
                <Text style={styles.cardSub}>Fetching live agy models...</Text>
              </View>
            ) : null}

            {families.map((family) => {
              if (family.kind === "standard") {
                return (
                  <View key={family.familyKey} style={styles.card}>
                    <Text style={styles.cardTitle}>{family.familyLabel}</Text>
                    <View style={styles.pillRow}>
                      {family.options.map((opt) => {
                        const selected =
                          selection.kind === "standard" && selection.modelId === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            style={[styles.pill, selected ? styles.pillSelected : undefined]}
                            onPress={() => {
                              onSelect(buildStandardSelection(family, opt));
                              onClose();
                            }}
                          >
                            <Text
                              style={[
                                styles.pillText,
                                selected ? styles.pillTextSelected : undefined,
                              ]}
                            >
                              {opt.effortLabel}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              }
              return null;
            })}

            {orchestratorFamily && activePlanner && activeExecutor ? (
              <View
                style={[
                  styles.card,
                  selection.kind === "orchestrator" ? styles.cardSelected : undefined,
                ]}
              >
                <Text style={styles.cardTitle}>Orchestrator (Planner → Executor)</Text>
                <Text style={styles.subHeading}>Planner Model</Text>
                <View style={styles.pillRow}>
                  {planners.map((p) => (
                    <Pressable
                      key={`planner-${p.familyKey}`}
                      style={[
                        styles.pill,
                        activePlanner.familyKey === p.familyKey ? styles.pillSelected : undefined,
                      ]}
                      onPress={() => {
                        setPlannerKey(p.familyKey);
                        setPlannerEffort(pickDefaultEffortOption(p, "medium").effort);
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

                <Text style={styles.subHeading}>Planner Effort</Text>
                <View style={styles.pillRow}>
                  {activePlanner.options.map((opt) => (
                    <Pressable
                      key={`pe-${opt.id}`}
                      style={[
                        styles.pill,
                        plannerEffort === opt.effort ? styles.pillSelected : undefined,
                      ]}
                      onPress={() => setPlannerEffort(opt.effort)}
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

                <Text style={styles.subHeading}>Executor Model</Text>
                <View style={styles.pillRow}>
                  {executors.map((e) => (
                    <Pressable
                      key={`executor-${e.familyKey}`}
                      style={[
                        styles.pill,
                        activeExecutor.familyKey === e.familyKey ? styles.pillSelected : undefined,
                      ]}
                      onPress={() => {
                        setExecutorKey(e.familyKey);
                        setExecutorEffort(pickDefaultEffortOption(e, "medium").effort);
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

                <Text style={styles.subHeading}>Executor Effort</Text>
                <View style={styles.pillRow}>
                  {activeExecutor.options.map((opt) => (
                    <Pressable
                      key={`ee-${opt.id}`}
                      style={[
                        styles.pill,
                        executorEffort === opt.effort ? styles.pillSelected : undefined,
                      ]}
                      onPress={() => setExecutorEffort(opt.effort)}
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

                <Pressable style={styles.applyBtn} onPress={handleApplyOrchestrator}>
                  <Text style={styles.applyText}>Use Orchestrator</Text>
                </Pressable>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#111827",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    maxHeight: "82%",
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: "#F8FAFC",
    fontSize: 17,
    fontWeight: "700",
  },
  headerActions: {
    flexDirection: "row",
    gap: 12,
  },
  refreshBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  refreshText: {
    color: "#38BDF8",
    fontSize: 13,
    fontWeight: "600",
  },
  closeBtn: {
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  closeText: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  list: {
    gap: 8,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
  },
  card: {
    backgroundColor: "#1E293B",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#334155",
    padding: 12,
    marginBottom: 8,
    gap: 8,
  },
  cardSelected: {
    borderColor: "#38BDF8",
  },
  cardTitle: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "600",
  },
  cardSub: {
    color: "#94A3B8",
    fontSize: 12,
  },
  subHeading: {
    color: "#94A3B8",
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
    backgroundColor: "#0F172A",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pillSelected: {
    backgroundColor: "#082F49",
    borderColor: "#38BDF8",
  },
  pillText: {
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "600",
  },
  pillTextSelected: {
    color: "#38BDF8",
  },
  applyBtn: {
    marginTop: 4,
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: "center",
  },
  applyText: {
    color: "#F8FAFC",
    fontSize: 13,
    fontWeight: "700",
  },
});
