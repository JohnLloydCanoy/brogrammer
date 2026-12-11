import { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "../services/layout";
import {
  getPlanBadgeCount,
  getPlanStatusBadge,
  selectDefaultPlanId,
  togglePlanViewMode,
  type PlanViewMode,
} from "../services/planDrawerHelpers";
import { parsePlanMarkdown } from "../services/planMarkdown";
import type { ConversationPlanRecord } from "../services/sessionState";
import { MarkdownBlocks } from "./MarkdownBlocks";

interface PlanDrawerModalProps {
  visible: boolean;
  plans: readonly ConversationPlanRecord[];
  taskRunning: boolean;
  onStartPlan: () => void;
  onApprovePlan: (plan: ConversationPlanRecord) => boolean;
  onRequestPlanChange: (plan: ConversationPlanRecord, comment: string) => boolean;
  onDisregardPlan: (plan: ConversationPlanRecord) => void;
  onClose: () => void;
}

export function PlanDrawerModal({
  visible,
  plans,
  taskRunning,
  onStartPlan,
  onApprovePlan,
  onRequestPlanChange,
  onDisregardPlan,
  onClose,
}: PlanDrawerModalProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<PlanViewMode>("preview");
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const keyboardVisible = useKeyboardVisible();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);
  const bottomInset = getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);

  useEffect(() => {
    if (!visible) {
      setViewMode("preview");
      setCommentOpen(false);
      setCommentDraft("");
      setActionError(null);
      return;
    }
    setSelectedPlanId((current) => selectDefaultPlanId(plans, current));
  }, [visible, plans]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? plans[plans.length - 1] ?? null,
    [plans, selectedPlanId],
  );
  const parsedBlocks = useMemo(
    () => (selectedPlan ? parsePlanMarkdown(selectedPlan.markdown) : []),
    [selectedPlan],
  );

  const badgeCount = getPlanBadgeCount(plans);
  const orderedPlans = useMemo(
    () =>
      plans
        .map((plan, index) => ({ plan, revisionNumber: index + 1 }))
        .reverse(),
    [plans],
  );

  function handleSelectRevision(planId: string) {
    setSelectedPlanId(planId);
    setViewMode("preview");
    setCommentOpen(false);
    setCommentDraft("");
    setActionError(null);
  }

  function handleApprove() {
    if (!selectedPlan || taskRunning || selectedPlan.status === "approved") {
      return;
    }
    const ok = onApprovePlan(selectedPlan);
    if (!ok) {
      setActionError("Could not send approval. Check connection to laptop host.");
      return;
    }
    setCommentOpen(false);
    setCommentDraft("");
    setActionError(null);
  }

  function handleSubmitRevision() {
    if (!selectedPlan || taskRunning || !commentDraft.trim()) {
      return;
    }
    const ok = onRequestPlanChange(selectedPlan, commentDraft);
    if (!ok) {
      setActionError("Could not send revision. Check connection to laptop host.");
      return;
    }
    setCommentOpen(false);
    setCommentDraft("");
    setActionError(null);
  }

  function handleDisregard() {
    if (!selectedPlan || selectedPlan.status === "disregarded") {
      return;
    }
    onDisregardPlan(selectedPlan);
    setCommentOpen(false);
    setActionError(null);
  }

  const statusMeta = selectedPlan ? getPlanStatusBadge(selectedPlan.status) : null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <View style={[styles.header, { paddingTop: safeArea.paddingTop }]}>
          <View style={styles.headerLeft}>
            <Ionicons name="document-text-outline" size={20} color="#38BDF8" />
            <Text style={styles.headerTitle}>Plans</Text>
            {badgeCount > 0 ? (
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{badgeCount}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.headerRight}>
            {selectedPlan ? (
              <Pressable
                style={styles.viewCapsule}
                accessibilityRole="button"
                accessibilityLabel={
                  viewMode === "preview"
                    ? "Switch to raw Markdown"
                    : "Switch to Markdown preview"
                }
                onPress={() => setViewMode((cur) => togglePlanViewMode(cur))}
              >
                <Text
                  style={[
                    styles.capsuleSegment,
                    viewMode === "preview" ? styles.capsuleSegmentActive : undefined,
                  ]}
                >
                  Preview
                </Text>
                <Text
                  style={[
                    styles.capsuleSegment,
                    viewMode === "raw" ? styles.capsuleSegmentActive : undefined,
                  ]}
                >
                  Raw MD
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close plans drawer"
              onPress={onClose}
            >
              <Text style={styles.closeBtnText}>Close</Text>
            </Pressable>
          </View>
        </View>

        {!selectedPlan ? (
          <View style={styles.emptyWrap}>
            <View style={styles.emptyCard}>
              <Ionicons name="document-text-outline" size={44} color="#64748B" />
              <Text style={styles.emptyTitle}>No plans in this conversation yet</Text>
              <Text style={styles.emptyHint}>
                Plans generated during this chat appear here and are cleared when the session ends.
              </Text>
              <Pressable
                style={styles.startPlanBtn}
                accessibilityRole="button"
                accessibilityLabel="Start a plan"
                onPress={onStartPlan}
              >
                <Text style={styles.startPlanBtnText}>Start a /plan</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            {orderedPlans.length > 1 ? (
              <View style={styles.revisionRowWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.revisionRow}
                >
                  {orderedPlans.map(({ plan, revisionNumber }) => {
                    const active = plan.id === selectedPlan.id;
                    const tabBadge = getPlanStatusBadge(plan.status);
                    return (
                      <Pressable
                        key={plan.id}
                        style={[styles.revisionTab, active ? styles.revisionTabActive : undefined]}
                        onPress={() => handleSelectRevision(plan.id)}
                      >
                        <Text
                          style={[
                            styles.revisionTabText,
                            active ? styles.revisionTabTextActive : undefined,
                          ]}
                        >
                          #{revisionNumber} · {tabBadge.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.metaBar}>
              <Text style={styles.planTitle} numberOfLines={2}>
                {selectedPlan.title}
              </Text>
              {statusMeta ? (
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: statusMeta.bgColor,
                      borderColor: statusMeta.borderColor,
                    },
                  ]}
                >
                  <Text style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                    {statusMeta.label}
                  </Text>
                </View>
              ) : null}
            </View>

            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
              {viewMode === "preview" ? (
                <MarkdownBlocks blocks={parsedBlocks} />
              ) : (
                <View style={styles.rawBox}>
                  <Text selectable style={styles.rawText}>
                    {selectedPlan.markdown}
                  </Text>
                </View>
              )}
            </ScrollView>

            {actionError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{actionError}</Text>
              </View>
            ) : null}

            {commentOpen ? (
              <View style={styles.commentPanel}>
                <TextInput
                  style={styles.commentInput}
                  multiline
                  value={commentDraft}
                  onChangeText={(text) => {
                    setActionError(null);
                    setCommentDraft(text);
                  }}
                  placeholder="Describe what to change in this plan..."
                  placeholderTextColor="#64748B"
                />
                <View style={styles.commentActions}>
                  <Pressable
                    style={styles.commentCancelBtn}
                    onPress={() => {
                      setCommentOpen(false);
                      setCommentDraft("");
                      setActionError(null);
                    }}
                  >
                    <Text style={styles.closeBtnText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.commentSendBtn,
                      taskRunning || !commentDraft.trim() ? styles.disabledBtn : undefined,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Send plan revision"
                    disabled={taskRunning || !commentDraft.trim()}
                    onPress={handleSubmitRevision}
                  >
                    <Text style={styles.actionBtnText}>Send Revision</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View style={[styles.footerActions, { paddingBottom: bottomInset + 10 }]}>
              <Pressable
                style={[
                  styles.approveBtn,
                  taskRunning || selectedPlan.status === "approved"
                    ? styles.disabledBtn
                    : undefined,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Approve plan"
                disabled={taskRunning || selectedPlan.status === "approved"}
                onPress={handleApprove}
              >
                <Text style={styles.actionBtnText}>Approve</Text>
              </Pressable>
              <Pressable
                style={[styles.changeBtn, taskRunning ? styles.disabledBtn : undefined]}
                accessibilityRole="button"
                accessibilityLabel="Request changes to plan"
                disabled={taskRunning}
                onPress={() => {
                  setActionError(null);
                  setCommentOpen((cur) => !cur);
                }}
              >
                <Text style={styles.actionBtnText}>Change</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.disregardBtn,
                  selectedPlan.status === "disregarded" ? styles.disabledBtn : undefined,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Disregard plan"
                disabled={selectedPlan.status === "disregarded"}
                onPress={handleDisregard}
              >
                <Text style={styles.disregardBtnText}>Disregard</Text>
              </Pressable>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#0B0F17",
  },
  header: {
    backgroundColor: "#111827",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    color: "#F8FAFC",
    fontSize: 17,
    fontWeight: "700",
  },
  countPill: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countPillText: {
    color: "#7DD3FC",
    fontSize: 11,
    fontWeight: "700",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  viewCapsule: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0B0F17",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 999,
    padding: 2,
  },
  capsuleSegment: {
    color: "#94A3B8",
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  capsuleSegmentActive: {
    backgroundColor: "#1D4ED8",
    color: "#F8FAFC",
  },
  closeBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  closeBtnText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  emptyCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#111827",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    gap: 12,
  },
  emptyTitle: {
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyHint: {
    color: "#94A3B8",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  startPlanBtn: {
    marginTop: 6,
    backgroundColor: "#0284C7",
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 22,
  },
  startPlanBtnText: {
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "700",
  },
  revisionRowWrap: {
    backgroundColor: "#0F172A",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
  },
  revisionRow: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  revisionTab: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  revisionTabActive: {
    backgroundColor: "#1E3A8A",
    borderColor: "#38BDF8",
  },
  revisionTabText: {
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "600",
  },
  revisionTabTextActive: {
    color: "#F8FAFC",
  },
  metaBar: {
    backgroundColor: "#0F172A",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  planTitle: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "700",
  },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    padding: 16,
    gap: 12,
  },
  rawBox: {
    backgroundColor: "#0F172A",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  rawText: {
    color: "#E2E8F0",
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  errorBanner: {
    marginHorizontal: 14,
    marginBottom: 8,
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 12,
  },
  commentPanel: {
    backgroundColor: "#111827",
    borderTopColor: "#1E293B",
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
  },
  commentInput: {
    backgroundColor: "#0B0F17",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    color: "#F8FAFC",
    fontSize: 13,
    minHeight: 56,
    maxHeight: 120,
    paddingHorizontal: 12,
    paddingVertical: 8,
    textAlignVertical: "top",
  },
  commentActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  commentCancelBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  commentSendBtn: {
    backgroundColor: "#0284C7",
    borderRadius: 6,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  footerActions: {
    backgroundColor: "#111827",
    borderTopColor: "#1E293B",
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  approveBtn: {
    flex: 1,
    backgroundColor: "#059669",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  changeBtn: {
    flex: 1,
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  disregardBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  actionBtnText: {
    color: "#F8FAFC",
    fontSize: 13,
    fontWeight: "700",
  },
  disregardBtnText: {
    color: "#CBD5E1",
    fontSize: 13,
    fontWeight: "600",
  },
  disabledBtn: {
    opacity: 0.45,
  },
});
