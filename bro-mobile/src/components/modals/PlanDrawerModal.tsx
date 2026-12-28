import { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { getMicButtonPresentation } from "../../services/ui/composerHelpers";
import { getKeyboardAvoidingConfig } from "../../services/ui/layout";
import {
  formatPlanRevisionTag,
  getPlanViewToggleLabel,
  getThemedPlanStatusBadge,
  selectDefaultPlanId,
  togglePlanViewMode,
  type PlanViewMode,
} from "../../services/ui/planDrawerHelpers";
import type { RecorderStatus } from "../../services/voice/voiceLifecycle";
import type { MicStatusPill, VoiceFlowState } from "../../services/voice/voiceSignals";
import { insertFileMentionsIntoDraft } from "../../services/session/fileTree";
import { parsePlanMarkdown } from "../../services/session/planMarkdown";
import type { ConversationPlanRecord } from "../../services/session/sessionState";
import { MarkdownBlocks } from "../chat/MarkdownBlocks";
import { PixelGridBackground } from "../home/PixelGridBackground";
import {
  SettingsDockHorizon,
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../settings/SettingsPixelControls";
import { CopyButton, SideDrawer } from "../ui";

interface PlanDrawerModalProps {
  visible: boolean;
  plans: readonly ConversationPlanRecord[];
  initialPlanId?: string | null;
  projectFiles?: readonly string[];
  taskRunning: boolean;
  uiTheme?: UiThemeId;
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
  uiTheme = DEFAULT_UI_THEME,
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
  const palette = resolveHomeTheme(uiTheme);
  const { bottomInset, safeArea } = useBottomInset();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [planListOpen, setPlanListOpen] = useState(false);
  const [viewMode, setViewMode] = useState<PlanViewMode>("preview");
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentFocused, setCommentFocused] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setPlanListOpen(false);
      setViewMode("preview");
      setCommentOpen(false);
      setCommentDraft("");
      setCommentFocused(false);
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
  const selectedRevisionNumber = selectedPlan
    ? plans.findIndex((plan) => plan.id === selectedPlan.id) + 1
    : 0;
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
    setCommentFocused(false);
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

  const micView = micPill
    ? getMicButtonPresentation({
        micPill,
        voiceStatus,
        flowState: voiceFlowState,
        speaking,
        hasToggleHandler: Boolean(onToggleMic),
      })
    : null;

  const statusMeta = selectedPlan
    ? getThemedPlanStatusBadge(selectedPlan.status, palette)
    : null;
  const showMicButton = commentDraft.trim().length === 0 && Boolean(micView);
  const canSendRevision = !taskRunning && commentDraft.trim().length > 0;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.root, { backgroundColor: palette.canvas }]}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <PixelGridBackground lineColor={palette.heroGrid} />

        <View
          style={[
            styles.header,
            {
              paddingTop: safeArea.paddingTop + 6,
              borderBottomColor: palette.borderSubtle,
            },
          ]}
        >
          <View style={styles.headerBrand}>
            <SettingsGorillaMark color={palette.gorillaFill} width={20} height={22} />
            <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>Plans</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                pendingCount > 0 ? `Open plans list (${pendingCount} pending)` : "Open plans list"
              }
              hitSlop={6}
              onPress={() => setPlanListOpen(true)}
              style={({ pressed }) => [
                styles.plansTrigger,
                {
                  backgroundColor: pressed ? palette.card : palette.well,
                  borderColor: pressed ? palette.borderStrong : palette.borderDefault,
                },
              ]}
            >
              <Ionicons name="document-text-outline" size={16} color={palette.accentText} />
              {pendingCount > 0 ? (
                <View style={[styles.pendingBadge, { backgroundColor: palette.warning }]}>
                  <Text style={styles.pendingBadgeText}>{pendingCount}</Text>
                </View>
              ) : null}
            </Pressable>
          </View>

          <View style={styles.headerActions}>
            {selectedPlan ? (
              <>
                <CopyButton
                  text={selectedPlan.markdown}
                  showLabel={false}
                  iconSize={16}
                  uiTheme={uiTheme}
                  accessibilityLabel="Copy plan"
                  style={[
                    styles.hdrBtn,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.borderSubtle,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    viewMode === "preview"
                      ? "Switch to raw Markdown"
                      : "Switch to Markdown preview"
                  }
                  hitSlop={6}
                  onPress={() => setViewMode((cur) => togglePlanViewMode(cur))}
                  style={({ pressed }) => [
                    styles.hdrBtn,
                    {
                      backgroundColor:
                        viewMode === "raw" || pressed ? palette.card : palette.well,
                      borderColor:
                        viewMode === "raw"
                          ? palette.borderAccent
                          : pressed
                            ? palette.borderDefault
                            : palette.borderSubtle,
                    },
                  ]}
                >
                  <Ionicons
                    name={viewMode === "preview" ? "code-slash-outline" : "play-outline"}
                    size={16}
                    color={viewMode === "raw" ? palette.accentText : palette.textPrimary}
                  />
                </Pressable>
              </>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close plans modal"
              hitSlop={6}
              onPress={onClose}
              style={({ pressed }) => [
                styles.hdrBtn,
                {
                  backgroundColor: pressed ? palette.card : palette.well,
                  borderColor: pressed ? palette.borderDefault : palette.borderSubtle,
                },
              ]}
            >
              <Ionicons name="close" size={18} color={palette.textPrimary} />
            </Pressable>
          </View>
        </View>

        {selectedPlan && statusMeta ? (
          <View
            style={[
              styles.metaStrip,
              {
                backgroundColor: palette.well,
                borderBottomColor: palette.borderSubtle,
              },
            ]}
          >
            <View style={styles.metaLeft}>
              <Text style={[styles.revPill, { color: palette.textSecondary }]}>
                {formatPlanRevisionTag(selectedRevisionNumber, plans.length)}
              </Text>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: statusMeta.bgColor,
                    borderColor: statusMeta.borderColor,
                  },
                ]}
              >
                <View style={[styles.statusPixel, { backgroundColor: statusMeta.color }]} />
                <Text style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                  {statusMeta.label.toUpperCase()}
                </Text>
              </View>
            </View>
            <Text style={[styles.modeTag, { color: palette.textMuted }]}>
              {getPlanViewToggleLabel(viewMode).toUpperCase()}
            </Text>
          </View>
        ) : null}

        {!selectedPlan ? (
          <View style={styles.emptyWrap}>
            <Ionicons name="document-text-outline" size={40} color={palette.textMuted} />
            <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
              No plans in this conversation yet
            </Text>
            <Text style={[styles.emptyHint, { color: palette.textMuted }]}>
              Plans generated during this chat appear here and are cleared when the session ends.
            </Text>
            <View style={styles.startPlanWrap}>
              <SettingsMonoButton
                label="Start a /plan"
                variant="primary"
                size="md"
                fullWidth
                onPress={onStartPlan}
                palette={palette}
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
                  uiTheme={uiTheme}
                  onMentionFile={(filePath) => {
                    setActionError(null);
                    setCommentOpen(true);
                    setCommentDraft((prev) =>
                      insertFileMentionsIntoDraft(prev, [filePath], "mention", "@"),
                    );
                  }}
                />
              ) : (
                <View
                  style={[
                    styles.rawBox,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.borderDefault,
                    },
                  ]}
                >
                  <Text selectable style={[styles.rawText, { color: palette.textPrimary }]}>
                    {selectedPlan.markdown}
                  </Text>
                </View>
              )}
            </ScrollView>

            {actionError ? (
              <View
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: palette.dangerMuted,
                    borderColor: palette.dangerBorder,
                  },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={16} color={palette.dangerText} />
                <Text style={[styles.errorText, { color: palette.dangerText }]}>
                  {actionError}
                </Text>
              </View>
            ) : null}

            <View style={styles.dockFooter}>
              <SettingsDockHorizon palette={palette} />
              <View
                style={[
                  styles.footerBar,
                  {
                    backgroundColor: palette.chatDockBg,
                    borderTopColor: palette.borderSubtle,
                    paddingBottom: Math.max(14, bottomInset + 10),
                  },
                ]}
              >
                {commentOpen ? (
                  <View style={styles.commentPanel}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close revision input"
                      hitSlop={6}
                      onPress={() => {
                        setCommentOpen(false);
                        setCommentDraft("");
                        setCommentFocused(false);
                        setActionError(null);
                      }}
                      style={({ pressed }) => [
                        styles.commentBackBtn,
                        {
                          backgroundColor: pressed ? palette.card : palette.well,
                          borderColor: palette.borderSubtle,
                        },
                      ]}
                    >
                      <Ionicons name="chevron-back" size={18} color={palette.textSecondary} />
                    </Pressable>

                    <View
                      style={[
                        styles.commentPill,
                        {
                          backgroundColor: commentFocused ? palette.card : palette.well,
                          borderColor: commentFocused
                            ? palette.borderAccent
                            : palette.borderDefault,
                        },
                      ]}
                    >
                      <TextInput
                        style={[styles.commentInput, { color: palette.textPrimary }]}
                        value={commentDraft}
                        onChangeText={(text) => {
                          setActionError(null);
                          setCommentDraft(text);
                        }}
                        placeholder="Describe what to change in this plan..."
                        placeholderTextColor={palette.textMuted}
                        multiline
                        autoCapitalize="none"
                        autoCorrect
                        onFocus={() => setCommentFocused(true)}
                        onBlur={() => setCommentFocused(false)}
                        accessibilityLabel="Plan revision comment"
                      />
                      {commentDraft.length > 0 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Clear revision comment"
                          hitSlop={6}
                          onPress={() => {
                            setCommentDraft("");
                            setActionError(null);
                          }}
                          style={({ pressed }) => [
                            styles.commentClearBtn,
                            pressed ? { backgroundColor: palette.elevated } : undefined,
                          ]}
                        >
                          <Ionicons name="close" size={14} color={palette.textMuted} />
                        </Pressable>
                      ) : null}

                      {showMicButton && micView ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={micView.accessibilityLabel}
                          disabled={micView.disabled}
                          onPress={onToggleMic}
                          style={({ pressed }) => [
                            styles.commentActionBtn,
                            {
                              backgroundColor:
                                pressed && !micView.disabled
                                  ? palette.accentPressed
                                  : palette.accent,
                              opacity: micView.disabled ? 0.45 : 1,
                            },
                          ]}
                        >
                          <Ionicons
                            name={micView.iconName}
                            size={16}
                            color={palette.onAccent}
                          />
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Send plan revision"
                          disabled={!canSendRevision}
                          onPress={handleSubmitRevision}
                          style={({ pressed }) => [
                            styles.commentActionBtn,
                            {
                              backgroundColor:
                                pressed && canSendRevision
                                  ? palette.accentPressed
                                  : palette.accent,
                              opacity: canSendRevision ? 1 : 0.45,
                            },
                          ]}
                        >
                          <Ionicons name="arrow-up" size={16} color={palette.onAccent} />
                        </Pressable>
                      )}
                    </View>
                  </View>
                ) : (
                  <View style={styles.footerActions}>
                    <SettingsMonoButton
                      label="Approve"
                      variant="primary"
                      size="md"
                      flex={1}
                      disabled={taskRunning || selectedPlan.status === "approved"}
                      onPress={handleApprove}
                      palette={palette}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Request changes to plan"
                      disabled={taskRunning}
                      onPress={() => {
                        setActionError(null);
                        setCommentOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.footerIconBtn,
                        {
                          borderColor:
                            pressed && !taskRunning
                              ? palette.borderStrong
                              : palette.borderDefault,
                          backgroundColor: pressed && !taskRunning ? palette.card : palette.well,
                          opacity: taskRunning ? 0.42 : 1,
                        },
                      ]}
                    >
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={17}
                        color={palette.textPrimary}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Disregard plan"
                      disabled={selectedPlan.status === "disregarded"}
                      onPress={handleDisregard}
                      style={({ pressed }) => [
                        styles.footerIconBtn,
                        {
                          borderColor: palette.dangerBorder,
                          backgroundColor:
                            pressed && selectedPlan.status !== "disregarded"
                              ? palette.danger
                              : palette.dangerMuted,
                          opacity: selectedPlan.status === "disregarded" ? 0.42 : 1,
                        },
                      ]}
                    >
                      {({ pressed }) => (
                        <Ionicons
                          name="trash-outline"
                          size={17}
                          color={
                            pressed && selectedPlan.status !== "disregarded"
                              ? palette.onDanger
                              : palette.dangerText
                          }
                        />
                      )}
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          </>
        )}

        <SideDrawer
          visible={planListOpen}
          title="Plans"
          useModal={false}
          uiTheme={uiTheme}
          showBrandMark
          onClose={() => setPlanListOpen(false)}
        >
          <ScrollView style={styles.drawerList} contentContainerStyle={styles.drawerListContent}>
            {orderedPlans.length === 0 ? (
              <View
                style={[
                  styles.drawerEmpty,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderSubtle,
                  },
                ]}
              >
                <Text style={[styles.drawerEmptyText, { color: palette.textSecondary }]}>
                  No plans in this conversation yet.
                </Text>
                <SettingsMonoButton
                  label="Start a /plan"
                  variant="primary"
                  size="sm"
                  fullWidth
                  onPress={() => {
                    setPlanListOpen(false);
                    onStartPlan();
                  }}
                  palette={palette}
                />
              </View>
            ) : (
              orderedPlans.map(({ plan, revisionNumber }) => {
                const active = plan.id === selectedPlan?.id;
                const tabBadge = getThemedPlanStatusBadge(plan.status, palette);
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
                      {
                        backgroundColor: active || pressed ? palette.card : palette.well,
                        borderColor: active
                          ? palette.borderAccent
                          : pressed
                            ? palette.borderDefault
                            : palette.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.drawerPlanTitle, { color: palette.textPrimary }]}
                      numberOfLines={1}
                    >
                      {plan.title}
                    </Text>
                    <View style={styles.drawerPlanMetaRow}>
                      <Text style={[styles.drawerPlanMeta, { color: palette.textMuted }]}>
                        #{revisionNumber}
                      </Text>
                      <View style={styles.drawerStatusWrap}>
                        <View
                          style={[styles.statusPixel, { backgroundColor: tabBadge.color }]}
                        />
                        <Text style={[styles.drawerPlanMeta, { color: tabBadge.color }]}>
                          {tabBadge.label}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </SideDrawer>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    minHeight: 54,
    paddingBottom: 6,
    paddingLeft: 14,
    paddingRight: 10,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  headerBrand: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
  },
  plansTrigger: {
    minWidth: 38,
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  pendingBadge: {
    minWidth: 18,
    paddingVertical: 2,
    paddingHorizontal: 5,
    borderRadius: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingBadgeText: {
    color: "#111111",
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    lineHeight: 12,
    fontVariant: ["tabular-nums"],
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  hdrBtn: {
    width: 36,
    height: 36,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  metaStrip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metaLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  revPill: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
    fontVariant: ["tabular-nums"],
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 2,
    borderWidth: 1,
  },
  statusPixel: {
    width: 6,
    height: 6,
  },
  statusBadgeText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  modeTag: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
    gap: 12,
  },
  emptyTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
    textAlign: "center",
  },
  emptyHint: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 280,
  },
  startPlanWrap: {
    minWidth: 172,
    marginTop: 6,
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 20,
    gap: 12,
  },
  rawBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
  },
  rawText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 18,
  },
  errorBanner: {
    marginHorizontal: 14,
    marginTop: 6,
    marginBottom: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 4,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  dockFooter: {
    flexShrink: 0,
  },
  footerBar: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  footerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  footerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  commentPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  commentBackBtn: {
    width: 34,
    height: 44,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  commentPill: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 4,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  commentInput: {
    flex: 1,
    minWidth: 0,
    maxHeight: 96,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    paddingVertical: 4,
  },
  commentClearBtn: {
    width: 28,
    height: 28,
    borderRadius: 3,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  commentActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  drawerList: {
    flex: 1,
  },
  drawerListContent: {
    gap: 6,
    paddingBottom: 12,
  },
  drawerEmpty: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 10,
    alignItems: "flex-start",
  },
  drawerEmptyText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  drawerPlanRow: {
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 4,
  },
  drawerPlanTitle: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
  },
  drawerPlanMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  drawerStatusWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  drawerPlanMeta: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
});
