import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import {
  DEFAULT_THINKING_SHAPE,
  THINKING_BOUNCE_DURATION_MS,
  THINKING_BOUNCE_OFFSET_PX,
  THINKING_BOUNCE_STAGGER_MS,
  THINKING_PULSE_DURATION_MS,
  THINKING_PULSE_MAX_OPACITY,
  THINKING_PULSE_MIN_OPACITY,
  THINKING_TICK_INTERVAL_MS,
  getThinkingShape,
  type ThinkingShapeConfig,
  type ThinkingShapeId,
} from "../../constants/thinking";
import type { FeedEntry, OutputSegment } from "../../hooks/useBrogrammerSession";
import {
  canRetryEntry,
  formatEmptyFeedGreeting,
  formatThinkingElapsed,
  isNearBottom,
  shouldShowExitCode,
} from "../../services/ui/feedHelpers";
import { extractAgentToolActivity, parsePlanMarkdown } from "../../services/session/planMarkdown";
import type { CommandMode } from "../../types/protocol";
import { MarkdownBlocks } from "./MarkdownBlocks";
import { PlanCard } from "./PlanCard";
import { CopyButton } from "../ui";
import { CHAT_COLORS, COLORS } from "../../theme";

interface OutputStreamViewProps {
  entries: readonly FeedEntry[];
  displayName?: string;
  taskRunning?: boolean;
  speakingEntryId?: string | null;
  onReadAloud?: (entry: FeedEntry) => void;
  onStopReadAloud?: () => void;
  onReusePrompt?: (text: string, mode: CommandMode) => void;
  onRetryEntry?: (entry: FeedEntry) => void;
  onMentionFile?: (filePath: string) => void;
  projectFiles?: readonly string[];
  onOpenPlan?: (taskId: string) => void;
  renderEditCard?: (entry: FeedEntry) => React.ReactNode;
}

function renderThinkingIcon(shape: ThinkingShapeConfig) {
  return shape.iconFamily === "material-community" ? (
    <MaterialCommunityIcons name={shape.iconName} size={shape.size} color={shape.color} />
  ) : (
    <Ionicons name={shape.iconName} size={shape.size} color={shape.color} />
  );
}

function ThinkingIndicator({
  shapeId = DEFAULT_THINKING_SHAPE,
  activeTool = null,
}: {
  shapeId?: ThinkingShapeId;
  activeTool?: string | null;
}) {
  const shape = getThinkingShape(shapeId);
  const startedAtRef = useRef(Date.now());
  const [nowMs, setNowMs] = useState(startedAtRef.current);
  const pulseAnim = useRef(new Animated.Value(THINKING_PULSE_MIN_OPACITY)).current;
  const bounceAnims = useRef([
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]).current;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), THINKING_TICK_INTERVAL_MS);

    if (shape.id === "gemini") {
      const loops = bounceAnims.map((anim, idx) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(idx * THINKING_BOUNCE_STAGGER_MS),
            Animated.timing(anim, {
              toValue: -THINKING_BOUNCE_OFFSET_PX,
              duration: THINKING_BOUNCE_DURATION_MS,
              useNativeDriver: true,
            }),
            Animated.timing(anim, {
              toValue: 0,
              duration: THINKING_BOUNCE_DURATION_MS,
              useNativeDriver: true,
            }),
            Animated.delay((bounceAnims.length - 1 - idx) * THINKING_BOUNCE_STAGGER_MS),
          ]),
        ),
      );
      loops.forEach((loop) => loop.start());
      return () => {
        clearInterval(timer);
        loops.forEach((loop) => loop.stop());
      };
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: THINKING_PULSE_MAX_OPACITY,
          duration: THINKING_PULSE_DURATION_MS,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: THINKING_PULSE_MIN_OPACITY,
          duration: THINKING_PULSE_DURATION_MS,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      clearInterval(timer);
      loop.stop();
    };
  }, [shape.id, pulseAnim, bounceAnims]);

  return (
    <View style={styles.thinkingRow}>
      {shape.id === "gemini" ? (
        <View style={styles.thinkingIconsRow}>
          {bounceAnims.map((anim, idx) => (
            <Animated.View key={idx} style={{ transform: [{ translateY: anim }] }}>
              {renderThinkingIcon(shape)}
            </Animated.View>
          ))}
        </View>
      ) : (
        <Animated.View style={{ opacity: pulseAnim }}>{renderThinkingIcon(shape)}</Animated.View>
      )}
      <Text style={styles.thinkingText} numberOfLines={1}>
        {formatThinkingElapsed(startedAtRef.current, nowMs, activeTool)}
      </Text>
    </View>
  );
}

function SystemMenuCard({
  entry,
  autoExpand,
}: {
  entry: FeedEntry;
  autoExpand: boolean;
}) {
  const [open, setOpen] = useState(autoExpand);
  const body = useMemo(
    () => entry.segments.map((seg) => seg.data).join("\n").trim(),
    [entry.segments],
  );

  useEffect(() => {
    setOpen(autoExpand);
  }, [autoExpand]);

  return (
    <View style={styles.systemWrap}>
      <Pressable
        style={styles.systemDropdown}
        onPress={() => setOpen((prev) => !prev)}
        accessibilityRole="button"
      >
        <View style={styles.systemHeaderRow}>
          <Ionicons name="options-outline" size={14} color={CHAT_COLORS.toolIcon} />
          <Text style={styles.systemTitle} numberOfLines={1}>
            {entry.commandText}
          </Text>
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={14} color={COLORS.textMuted} />
        </View>
        {open && body ? (
          <Text selectable style={styles.systemBody}>
            {body}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

function AgentReplyBody({
  segments,
  projectFiles,
  onMentionFile,
}: {
  segments: readonly OutputSegment[];
  projectFiles?: readonly string[];
  onMentionFile?: (filePath: string) => void;
}) {
  const agentText = useMemo(
    () =>
      segments
        .filter((seg) => seg.stream !== "stderr")
        .map((seg) => seg.data)
        .join(""),
    [segments],
  );
  const stderrText = useMemo(
    () =>
      segments
        .filter((seg) => seg.stream === "stderr")
        .map((seg) => seg.data)
        .join("")
        .trim(),
    [segments],
  );
  const toolActivity = useMemo(() => extractAgentToolActivity(agentText), [agentText]);
  const blocks = useMemo(
    () => (toolActivity.cleanMarkdown ? parsePlanMarkdown(toolActivity.cleanMarkdown) : []),
    [toolActivity.cleanMarkdown],
  );

  return (
    <View style={styles.replyArea}>
      {blocks.length > 0 ? (
        <MarkdownBlocks
          blocks={blocks}
          projectFiles={projectFiles}
          onMentionFile={onMentionFile}
        />
      ) : null}
      {stderrText ? (
        <Text selectable style={styles.stderrText}>
          {stderrText}
        </Text>
      ) : null}
    </View>
  );
}

function ShellReplyBody({ segments }: { segments: readonly OutputSegment[] }) {
  if (segments.length === 0) {
    return null;
  }
  return (
    <View style={styles.shellBox}>
      {segments.map((seg, idx) => (
        <Text
          key={`${seg.stream}-${idx}`}
          selectable
          style={[
            styles.mono,
            seg.stream === "stderr" ? styles.stderrText : styles.stdoutText,
          ]}
        >
          {seg.data}
        </Text>
      ))}
    </View>
  );
}

function FeedTurnItem({
  entry,
  taskRunning,
  isSpeakingThis,
  onReadAloud,
  onStopReadAloud,
  onReusePrompt,
  onRetryEntry,
  onMentionFile,
  projectFiles,
  onOpenPlan,
  renderEditCard,
}: {
  entry: FeedEntry;
  taskRunning: boolean;
  isSpeakingThis: boolean;
  onReadAloud?: (entry: FeedEntry) => void;
  onStopReadAloud?: () => void;
  onReusePrompt?: (text: string, mode: CommandMode) => void;
  onRetryEntry?: (entry: FeedEntry) => void;
  onMentionFile?: (filePath: string) => void;
  projectFiles?: readonly string[];
  onOpenPlan?: (taskId: string) => void;
  renderEditCard?: (entry: FeedEntry) => React.ReactNode;
}) {
  const showRetry = canRetryEntry(entry, taskRunning);

  const activeTool = useMemo(() => {
    if (!entry.running || entry.mode !== "agent") {
      return null;
    }
    const raw = entry.segments
      .filter((seg) => seg.stream !== "stderr")
      .map((seg) => seg.data)
      .join("");
    const tools = extractAgentToolActivity(raw).tools;
    return tools.length > 0 ? tools[tools.length - 1] : null;
  }, [entry.running, entry.mode, entry.segments]);

  const copyText = useMemo(() => {
    const raw = entry.segments.map((seg) => seg.data).join("");
    if (entry.mode === "agent") {
      return extractAgentToolActivity(raw).cleanMarkdown.trim();
    }
    return raw.trim();
  }, [entry.mode, entry.segments]);

  return (
    <View style={styles.turnGroup}>
      <View style={styles.userRow}>
        <View style={styles.userBubble}>
          {entry.mode === "shell" ? <Text style={styles.shellTag}>SHELL</Text> : null}
          <Text selectable style={styles.userText}>
            {entry.commandText}
          </Text>
        </View>
        {onReusePrompt || (showRetry && onRetryEntry) ? (
          <View style={styles.userActions}>
            {onReusePrompt ? (
              <Pressable
                style={styles.microBtn}
                onPress={() => onReusePrompt(entry.commandText, entry.mode)}
              >
                <Ionicons name="create-outline" size={12} color={COLORS.textMuted} />
                <Text style={styles.microBtnText}>Reuse</Text>
              </Pressable>
            ) : null}
            {showRetry && onRetryEntry ? (
              <Pressable style={styles.microBtn} onPress={() => onRetryEntry(entry)}>
                <Ionicons name="refresh-outline" size={12} color={CHAT_COLORS.link} />
                <Text style={styles.retryBtnText}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.assistantSection}>
        {entry.mode === "agent" ? (
          <AgentReplyBody
            segments={entry.segments}
            projectFiles={projectFiles}
            onMentionFile={onMentionFile}
          />
        ) : (
          <ShellReplyBody segments={entry.segments} />
        )}

        {entry.running ? <ThinkingIndicator activeTool={activeTool} /> : null}
        {entry.planDocument ? (
          <PlanCard
            markdown={entry.planDocument}
            onPress={onOpenPlan ? () => onOpenPlan(entry.taskId) : undefined}
          />
        ) : null}
        {entry.editSummary && renderEditCard ? renderEditCard(entry) : null}

        {entry.error ? (
          <Text selectable style={styles.errorLine}>
            Error: {entry.error}
          </Text>
        ) : shouldShowExitCode(entry) ? (
          <Text
            style={[
              styles.exitLine,
              entry.exitCode === 0 ? styles.exitOk : styles.exitFail,
            ]}
          >
            Exited with code {entry.exitCode}
          </Text>
        ) : null}

        {!entry.running && (onReadAloud || copyText.length > 0) ? (
          <View style={styles.replyActions}>
            {onReadAloud ? (
              <Pressable
                style={styles.microBtn}
                onPress={() => (isSpeakingThis ? onStopReadAloud?.() : onReadAloud(entry))}
              >
                <Ionicons
                  name={isSpeakingThis ? "stop-circle-outline" : "volume-high-outline"}
                  size={14}
                  color={isSpeakingThis ? CHAT_COLORS.link : COLORS.textMuted}
                />
                <Text style={isSpeakingThis ? styles.retryBtnText : styles.microBtnText}>
                  {isSpeakingThis ? "Stop" : "Read Aloud"}
                </Text>
              </Pressable>
            ) : null}
            {copyText.length > 0 ? (
              <CopyButton
                text={copyText}
                accessibilityLabel="Copy reply"
                style={styles.microBtn}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function OutputStreamView({
  entries,
  displayName,
  taskRunning = false,
  speakingEntryId = null,
  onReadAloud,
  onStopReadAloud,
  onReusePrompt,
  onRetryEntry,
  onMentionFile,
  projectFiles,
  onOpenPlan,
  renderEditCard,
}: OutputStreamViewProps) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const stickToBottomRef = useRef(true);
  const [showJumpBtn, setShowJumpBtn] = useState(false);

  let latestSystemTaskId: string | null = null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].localSystem) {
      latestSystemTaskId = entries[i].taskId;
      break;
    }
  }

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    const near = isNearBottom({
      contentOffsetY: contentOffset.y,
      layoutHeight: layoutMeasurement.height,
      contentHeight: contentSize.height,
    });
    stickToBottomRef.current = near;
    setShowJumpBtn(!near);
  }

  function handleJumpToBottom() {
    stickToBottomRef.current = true;
    setShowJumpBtn(false);
    scrollRef.current?.scrollToEnd({ animated: true });
  }

  if (entries.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>{formatEmptyFeedGreeting(displayName)}</Text>
        <Text style={styles.emptySub}>Speak hands-free or type a request below.</Text>
      </View>
    );
  }

  return (
    <View style={styles.feedContainer}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={100}
        onScroll={handleScroll}
        onContentSizeChange={() => {
          if (stickToBottomRef.current) {
            scrollRef.current?.scrollToEnd({ animated: true });
          }
        }}
      >
        {entries.map((entry) =>
          entry.localSystem ? (
            <SystemMenuCard
              key={entry.taskId}
              entry={entry}
              autoExpand={entry.taskId === latestSystemTaskId}
            />
          ) : (
            <FeedTurnItem
              key={entry.taskId}
              entry={entry}
              taskRunning={taskRunning}
              isSpeakingThis={speakingEntryId === entry.taskId}
              onReadAloud={onReadAloud}
              onStopReadAloud={onStopReadAloud}
              onReusePrompt={onReusePrompt}
              onRetryEntry={onRetryEntry}
              onMentionFile={onMentionFile}
              projectFiles={projectFiles}
              onOpenPlan={onOpenPlan}
              renderEditCard={renderEditCard}
            />
          ),
        )}
      </ScrollView>

      {showJumpBtn ? (
        <Pressable
          style={styles.jumpBtn}
          accessibilityRole="button"
          accessibilityLabel="Jump to bottom"
          onPress={handleJumpToBottom}
        >
          <Ionicons name="arrow-down" size={18} color={COLORS.textPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  feedContainer: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 18,
  },
  empty: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 8,
  },
  emptyTitle: {
    color: COLORS.textBright,
    fontSize: 22,
    fontWeight: "600",
    textAlign: "center",
  },
  emptySub: {
    color: COLORS.textSubtle,
    fontSize: 13,
    textAlign: "center",
  },
  turnGroup: {
    gap: 10,
  },
  userRow: {
    alignItems: "flex-end",
    gap: 4,
  },
  userBubble: {
    maxWidth: "85%",
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 18,
    borderBottomRightRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  shellTag: {
    color: CHAT_COLORS.shellTag,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  userText: {
    color: COLORS.textPrimary,
    fontSize: 15,
    lineHeight: 21,
  },
  userActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 4,
  },
  assistantSection: {
    gap: 8,
    paddingRight: 4,
  },
  replyArea: {
    gap: 8,
  },
  shellBox: {
    backgroundColor: COLORS.bgCode,
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  mono: {
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  stdoutText: {
    color: COLORS.textBody,
  },
  stderrText: {
    color: COLORS.dangerSoft,
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  thinkingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  thinkingIconsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingTop: 2,
  },
  thinkingText: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontStyle: "italic",
  },
  errorLine: {
    color: COLORS.dangerText,
    fontSize: 13,
    fontWeight: "500",
  },
  exitLine: {
    fontSize: 11,
    fontWeight: "600",
  },
  exitOk: {
    color: COLORS.success,
  },
  exitFail: {
    color: COLORS.dangerLight,
  },
  replyActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 2,
  },
  microBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 4,
  },
  microBtnText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  retryBtnText: {
    color: CHAT_COLORS.link,
    fontSize: 12,
    fontWeight: "600",
  },
  systemWrap: {
    alignItems: "center",
  },
  systemDropdown: {
    width: "92%",
    backgroundColor: COLORS.surfaceDark,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  systemHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  systemTitle: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  systemBody: {
    color: COLORS.textMuted,
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  jumpBtn: {
    position: "absolute",
    right: 16,
    bottom: 14,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },
});
