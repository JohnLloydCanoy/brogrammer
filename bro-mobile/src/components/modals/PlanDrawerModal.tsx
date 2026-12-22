import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  ActionMenu,
  Button,
  CopyButton,
  InputPill,
  ModalSheet,
  SideDrawer,
  type ActionMenuAnchor,
  type ActionMenuItem,
} from "../ui";
import { COLORS, COMMON_UI, RADII } from "../../theme";
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import {
  getPlanStatusBadge,
  selectDefaultPlanId,
  togglePlanViewMode,
  type PlanViewMode,
} from "../../services/ui/planDrawerHelpers";
import { COMPOSER_MIC_CONTROL } from "../../constants/composerControls";
import { getMicButtonPresentation } from "../../services/ui/composerHelpers";
import type { RecorderStatus } from "../../services/voice/voiceLifecycle";
import type { MicStatusPill, VoiceFlowState } from "../../services/voice/voiceSignals";
import { insertFileMentionsIntoDraft } from "../../services/session/fileTree";
import { parsePlanMarkdown } from "../../services/session/planMarkdown";
import type { ConversationPlanRecord } from "../../services/session/sessionState";
import { MarkdownBlocks } from "../chat/MarkdownBlocks";

interface PlanDrawerModalProps {
  visible: boolean;
  plans: readonly ConversationPlanRecord[];
  initialPlanId?: string | null;
  projectFiles?: readonly string[];
  taskRunning: boolean;
  micPill?: MicStatusPill;
  voiceStatus?: RecorderStatus;
  voiceFlowState?: VoiceFlowState;
  speaking?: boolean;
  onToggleMic?: () => void;
  onStartPlan: () => void;
  onApprovePlan: (plan: ConversationPlanRecord) => boolean;
  onRequestPlanChange: (plan: ConversationPlanRecord, comment: string) => boolean;
  onDisregardPlan: (plan: ConversationPlanRecord) => void;
  onClose: () => void;
}

export function PlanDrawerModal({
  visible,
  plans,
  initialPlanId = null,
  projectFiles,
  taskRunning,
  micPill,
  voiceStatus = "idle",
  voiceFlowState = "normal",
  speaking = false,
  onToggleMic,
  onStartPlan,
  onApprovePlan,
  onRequestPlanChange,
  onDisregardPlan,
  onClose,
}: PlanDrawerModalProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [planListOpen, setPlanListOpen] = useState(false);
  const [viewMode, setViewMode] = useState<PlanViewMode>("preview");
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [plusAnchor, setPlusAnchor] = useState<ActionMenuAnchor | null>(null);
  const commentPillRef = useRef<ComponentRef<typeof View> | null>(null);

  const { bottomInset } = useBottomInset();

  useEffect(() => {
    if (!visible) {
      setPlanListOpen(false);
      setPlusMenuOpen(false);
      setViewMode("preview");
      setCommentOpen(false);
      setCommentDraft("");
      setActionError(null);
      return;
    }
    if (initialPlanId && plans.some((plan) => plan.id === initialPlanId)) {
      setSelectedPlanId(initialPlanId);
      return;
    }
    setSelectedPlanId((current) => selectDefaultPlanId(plans, current));
  }, [visible, plans, initialPlanId]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? plans[plans.length - 1] ?? null,
    [plans, selectedPlanId],
  );
  const parsedBlocks = useMemo(
    () => (selectedPlan ? parsePlanMarkdown(selectedPlan.markdown) : []),
    [selectedPlan],
  );

  const pendingCount = useMemo(
    () => plans.filter((plan) => plan.status === "pending").length,
    [plans],
  );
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

  const commentPlusItems: ActionMenuItem[] = [
    { id: "image", label: "Image", icon: "image-outline", onPress: () => {} },
    { id: "file", label: "File", icon: "document-outline", onPress: () => {} },
  ];

  function handleToggleCommentPlusMenu() {
    if (plusMenuOpen) {
      setPlusMenuOpen(false);
      return;
    }
    if (commentPillRef.current) {
      commentPillRef.current.measureInWindow((x, y, width, height) => {
        setPlusAnchor({ x, y, width, height });
        setPlusMenuOpen(true);
      });
      return;
    }
    setPlusAnchor(null);
    setPlusMenuOpen(true);
  }

  const micView = micPill
    ? getMicButtonPresentation({
        micPill,
        voiceStatus,
        flowState: voiceFlowState,
        speaking,
        hasToggleHandler: Boolean(onToggleMic),
      })
    : null;

  const statusMeta = selectedPlan ? getPlanStatusBadge(selectedPlan.status) : null;

  return (
    <ModalSheet
      visible={visible}
      variant="fullscreen"
      avoidKeyboard
      title="Plans"
      headerStyle={styles.headerNoBorder}
      titleAccessory={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            pendingCount > 0 ? `Open plans list (${pendingCount} pending)` : "Open plans list"
          }
          hitSlop={6}
          onPress={() => setPlanListOpen(true)}
          style={({ pressed }) => [styles.titleExtras, pressed ? styles.pressed : undefined]}
        >
          <Ionicons name="document-text-outline" size={20} color={COLORS.accent} />
          {pendingCount > 0 ? (
            <View style={styles.pendingIconBadge}>
              <Text style={styles.pendingIconBadgeText}>{pendingCount}</Text>
            </View>
          ) : null}
        </Pressable>
      }
      headerActions={
        selectedPlan ? (
          <>
            {statusMeta ? (
              <Text style={[styles.statusText, { color: statusMeta.color }]}>
                {statusMeta.label}
              </Text>
            ) : null}
            <CopyButton
              text={selectedPlan.markdown}
              showLabel={false}
              iconSize={16}
              accessibilityLabel="Copy plan"
              style={styles.modeIconBtn}
            />
            <Pressable
              style={styles.modeIconBtn}
              accessibilityRole="button"
              accessibilityLabel={
                viewMode === "preview"
                  ? "Switch to raw Markdown"
                  : "Switch to Markdown preview"
              }
              hitSlop={6}
              onPress={() => setViewMode((cur) => togglePlanViewMode(cur))}
            >
              <Ionicons
                name={viewMode === "preview" ? "code-slash-outline" : "play-outline"}
                size={18}
                color={COLORS.textPrimary}
              />
            </Pressable>
          </>
        ) : null
      }
      showCloseButton
      onClose={onClose}
    >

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
            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
              {viewMode === "preview" ? (
                <MarkdownBlocks
                  blocks={parsedBlocks}
                  projectFiles={projectFiles}
                  onMentionFile={(filePath) => {
                    setActionError(null);
                    setCommentOpen(true);
                    setCommentDraft((prev) =>
                      insertFileMentionsIntoDraft(prev, [filePath], "mention", "@"),
                    );
                  }}
                />
              ) : (
                <View style={styles.rawBox}>
                  <Text selectable style={styles.rawText}>
                    {selectedPlan.markdown}
                  </Text>
                </View>
              )}
            </ScrollView>

            {actionError ? (
              <View style={[COMMON_UI.errorBanner, styles.errorSpacing]}>
                <Text style={COMMON_UI.errorText}>{actionError}</Text>
              </View>
            ) : null}

            {commentOpen ? (
              <View style={[styles.commentPanel, { paddingBottom: bottomInset + 10 }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close revision input"
                  hitSlop={6}
                  onPress={() => {
                    setPlusMenuOpen(false);
                    setCommentOpen(false);
                    setCommentDraft("");
                    setActionError(null);
                  }}
                  style={styles.commentBackBtn}
                >
                  <Ionicons name="chevron-back" size={20} color={COLORS.textMuted} />
                </Pressable>
                <InputPill
                  containerRef={commentPillRef}
                  style={styles.commentPill}
                  value={commentDraft}
                  onChangeText={(text) => {
                    setActionError(null);
                    setCommentDraft(text);
                  }}
                  placeholder="Describe what to change in this plan..."
                  showClear={commentDraft.length > 0}
                  onClear={() => {
                    setCommentDraft("");
                    setActionError(null);
                  }}
                  leftSlot={
                    <Pressable
                      style={styles.commentPlusBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Open composer actions"
                      accessibilityState={{ expanded: plusMenuOpen }}
                      onPress={handleToggleCommentPlusMenu}
                    >
                      <Ionicons name="add" size={24} color={COLORS.textPrimary} />
                    </Pressable>
                  }
                  sendDisabled={taskRunning}
                  sendAccessibilityLabel="Send plan revision"
                  onSend={handleSubmitRevision}
                  rightSlot={
                    commentDraft.trim().length > 0 || !micView ? undefined : (
                      <Pressable
                        style={[
                          styles.micCircleBtn,
                          micView.disabled ? styles.micBtnDisabled : undefined,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={micView.accessibilityLabel}
                        disabled={micView.disabled}
                        onPress={onToggleMic}
                      >
                        <Ionicons
                          name={micView.iconName}
                          size={COMPOSER_MIC_CONTROL.iconSize}
                          color={COLORS.textOnAccent}
                        />
                      </Pressable>
                    )
                  }
                />
                <ActionMenu
                  visible={plusMenuOpen}
                  items={commentPlusItems}
                  anchor={plusAnchor}
                  placement="top-left"
                  onClose={() => setPlusMenuOpen(false)}
                />
              </View>
            ) : (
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
                  icon="chatbubble-ellipses-outline"
                  variant="secondary"
                  accessibilityLabel="Request changes to plan"
                  disabled={taskRunning}
                  onPress={() => {
                    setActionError(null);
                    setCommentOpen(true);
                  }}
                />
                <Button
                  icon="trash-outline"
                  variant="danger"
                  accessibilityLabel="Disregard plan"
                  disabled={selectedPlan.status === "disregarded"}
                  onPress={handleDisregard}
                />
              </View>
            )}
          </>
        )}

      <SideDrawer
        visible={planListOpen}
        title="Plans"
        useModal={false}
        onClose={() => setPlanListOpen(false)}
      >
        <ScrollView style={styles.drawerList} contentContainerStyle={styles.drawerListContent}>
          {orderedPlans.length === 0 ? (
            <View style={styles.drawerEmpty}>
              <Text style={styles.drawerEmptyText}>No plans in this conversation yet.</Text>
              <Button
                label="Start a /plan"
                variant="primary"
                size="sm"
                onPress={() => {
                  setPlanListOpen(false);
                  onStartPlan();
                }}
              />
            </View>
          ) : (
            orderedPlans.map(({ plan, revisionNumber }) => {
              const active = plan.id === selectedPlan?.id;
              const tabBadge = getPlanStatusBadge(plan.status);
              return (
                <Pressable
                  key={plan.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Plan ${revisionNumber}: ${plan.title}`}
                  onPress={() => {
                    handleSelectRevision(plan.id);
                    setPlanListOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.drawerPlanRow,
                    active ? styles.drawerPlanRowActive : undefined,
                    pressed ? styles.pressed : undefined,
                  ]}
                >
                  <Text
                    style={[
                      styles.drawerPlanTitle,
                      active ? styles.drawerPlanTitleActive : undefined,
                    ]}
                    numberOfLines={1}
                  >
                    {plan.title}
                  </Text>
                  <View style={styles.drawerPlanMetaRow}>
                    <Text style={styles.drawerPlanMeta}>#{revisionNumber}</Text>
                    <Text style={[styles.drawerPlanMeta, { color: tabBadge.color }]}>
                      {tabBadge.label}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </SideDrawer>
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  titleExtras: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
    paddingRight: 2,
  },
  pendingIconBadge: {
    position: "absolute",
    top: -5,
    right: -6,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: COLORS.warning,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingIconBadgeText: {
    color: COLORS.textPrimary,
    fontSize: 9,
    fontWeight: "700",
    lineHeight: 11,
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
  pressed: {
    opacity: 0.72,
  },
  drawerList: {
    flex: 1,
  },
  drawerListContent: {
    gap: 4,
    paddingBottom: 8,
  },
  drawerEmpty: {
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 12,
    alignItems: "flex-start",
  },
  drawerEmptyText: {
    color: COLORS.textSubtle,
    fontSize: 13,
  },
  drawerPlanRow: {
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 2,
  },
  drawerPlanRowActive: {
    backgroundColor: COLORS.surface,
  },
  drawerPlanTitle: {
    color: COLORS.textBody,
    fontSize: 14,
    fontWeight: "500",
  },
  drawerPlanTitleActive: {
    color: COLORS.textPrimary,
    fontWeight: "600",
  },
  drawerPlanMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  drawerPlanMeta: {
    color: COLORS.textSubtle,
    fontSize: 11,
    fontWeight: "600",
  },
  statusText: {
    fontSize: 12,
    fontWeight: "700",
    marginRight: 4,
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
    borderRadius: 10,
    padding: 12,
  },
  rawText: {
    color: COLORS.textPrimary,
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  errorSpacing: {
    marginHorizontal: 14,
    marginBottom: 8,
  },
  commentPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  commentPill: {
    flex: 1,
  },
  commentPlusBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  commentBackBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  micCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  micBtnDisabled: {
    opacity: 0.45,
  },
  footerActions: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerNoBorder: {
    borderBottomWidth: 0,
  },
  modeIconBtn: {
    width: 32,
    height: 30,
    borderRadius: 6,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },
});
