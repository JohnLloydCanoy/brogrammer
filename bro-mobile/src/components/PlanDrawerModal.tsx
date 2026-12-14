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
import { Button, COLORS, RADII } from "./ui";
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
            <Ionicons name="document-text-outline" size={20} color={COLORS.accent} />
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
            <Button
              label="Close"
              variant="ghost"
              size="sm"
              accessibilityLabel="Close plans drawer"
              onPress={onClose}
            />
          </View>
        </View>

        {!selectedPlan ? (
          <View style={styles.emptyWrap}>
            <View style={styles.emptyCard}>
              <Ionicons name="document-text-outline" size={44} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No plans in this conversation yet</Text>
              <Text style={styles.emptyHint}>
                Plans generated during this chat appear here and are cleared when the session ends.
              </Text>
              <Button
                label="Start a /plan"
                variant="primary"
                accessibilityLabel="Start a plan"
                onPress={onStartPlan}
                style={styles.startPlanSpacing}
              />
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
                  placeholderTextColor={COLORS.textMuted}
                />
                <View style={styles.commentActions}>
                  <Button
                    label="Cancel"
                    variant="secondary"
                    size="sm"
                    onPress={() => {
                      setCommentOpen(false);
                      setCommentDraft("");
                      setActionError(null);
                    }}
                  />
                  <Button
                    label="Send Revision"
                    variant="primary"
                    size="sm"
                    accessibilityLabel="Send plan revision"
                    disabled={taskRunning || !commentDraft.trim()}
                    onPress={handleSubmitRevision}
                  />
                </View>
              </View>
            ) : null}

            <View style={[styles.footerActions, { paddingBottom: bottomInset + 10 }]}>
              <Button
                label="Approve"
                variant="primary"
                flex
                accessibilityLabel="Approve plan"
                disabled={taskRunning || selectedPlan.status === "approved"}
                onPress={handleApprove}
              />
              <Button
                label="Change"
                variant="secondary"
                flex
                accessibilityLabel="Request changes to plan"
                disabled={taskRunning}
                onPress={() => {
                  setActionError(null);
                  setCommentOpen((cur) => !cur);
                }}
              />
              <Button
                label="Disregard"
                variant="danger"
                flex
                accessibilityLabel="Disregard plan"
                disabled={selectedPlan.status === "disregarded"}
                onPress={handleDisregard}
              />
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
    backgroundColor: COLORS.bg,
  },
  header: {
    backgroundColor: COLORS.surface,
    borderBottomColor: COLORS.surfaceAlt,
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
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: "700",
  },
  countPill: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countPillText: {
    color: COLORS.accent,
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
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.pill,
    padding: 2,
  },
  capsuleSegment: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  capsuleSegmentActive: {
    backgroundColor: COLORS.accent,
    color: COLORS.textOnAccent,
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
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    gap: 12,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyHint: {
    color: COLORS.textMuted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  startPlanSpacing: {
    marginTop: 6,
    borderRadius: RADII.pill,
    paddingHorizontal: 22,
  },
  revisionRowWrap: {
    backgroundColor: COLORS.bg,
    borderBottomColor: COLORS.surfaceAlt,
    borderBottomWidth: 1,
  },
  revisionRow: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  revisionTab: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  revisionTabActive: {
    backgroundColor: COLORS.surfaceAlt,
    borderColor: COLORS.accent,
  },
  revisionTabText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  revisionTabTextActive: {
    color: COLORS.textPrimary,
  },
  metaBar: {
    backgroundColor: COLORS.bg,
    borderBottomColor: COLORS.surfaceAlt,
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
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  statusBadge: {
    borderWidth: 1,
    borderRadius: RADII.pill,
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
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  rawText: {
    color: COLORS.textPrimary,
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
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errorText: {
    color: COLORS.dangerSoft,
    fontSize: 12,
  },
  commentPanel: {
    backgroundColor: COLORS.surface,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
  },
  commentInput: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.sm,
    color: COLORS.textPrimary,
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
  footerActions: {
    backgroundColor: COLORS.surface,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
