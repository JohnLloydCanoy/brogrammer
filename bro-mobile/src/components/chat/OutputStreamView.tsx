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
import { Ionicons } from "@expo/vector-icons";
import type { FeedEntry, OutputSegment } from "../../hooks/useBrogrammerSession";
import {
  canRetryEntry,
  formatEmptyFeedGreeting,
  formatThinkingElapsed,
  isNearBottom,
  shouldShowExitCode,
} from "../../services/feedHelpers";
import { extractAgentToolActivity, parsePlanMarkdown } from "../../services/planMarkdown";
import type { CommandMode } from "../../types/protocol";
import { MarkdownBlocks } from "./MarkdownBlocks";
import { PlanCard } from "./PlanCard";
import { COLORS } from "../../theme";

interface OutputStreamViewProps {
  entries: readonly FeedEntry[];
  displayName?: string;
  taskRunning?: boolean;
  isVoiceMenuActive?: boolean;
  speakingEntryId?: string | null;
  onReadAloud?: (entry: FeedEntry) => void;
  onStopReadAloud?: () => void;
  onReusePrompt?: (text: string, mode: CommandMode) => void;
  onRetryEntry?: (entry: FeedEntry) => void;
  renderEditCard?: (entry: FeedEntry) => React.ReactNode;
}

function ThinkingIndicator() {
  const startedAtRef = useRef(Date.now());
  const [nowMs, setNowMs] = useState(startedAtRef.current);
  const pulseAnim = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      clearInterval(timer);
      loop.stop();
    };
  }, [pulseAnim]);

  return (
    <View style={styles.thinkingRow}>
      <Animated.View style={[styles.thinkingDot, { opacity: pulseAnim }]} />
      <Text style={styles.thinkingText}>{formatThinkingElapsed(startedAtRef.current, nowMs)}</Text>
    </View>
  );
}

function ToolActivityPill({
  summaryLine,
  tools,
}: {
  summaryLine: string;
  tools: readonly string[];
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.toolWrapper}>
      <Pressable
        style={styles.toolPill}
        onPress={() => setExpanded((prev) => !prev)}
        accessibilityRole="button"
      >
        <Ionicons name="construct-outline" size={13} color={COLORS.infoSoft} />
        <Text style={styles.toolPillText} numberOfLines={1} ellipsizeMode="tail">
          {summaryLine}
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={13}
          color={COLORS.textSubtle}
        />
      </Pressable>
      {expanded ? (
        <View style={styles.toolListBox}>
          <Text selectable style={styles.toolListText}>
            {tools.join(" · ")}
          </Text>
        </View>
      ) : null}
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
          <Ionicons name="options-outline" size={14} color={COLORS.info} />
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

function AgentReplyBody({ segments }: { segments: readonly OutputSegment[] }) {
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
      {toolActivity.summaryLine ? (
        <ToolActivityPill
          summaryLine={toolActivity.summaryLine}
          tools={toolActivity.tools}
        />
      ) : null}
      {blocks.length > 0 ? <MarkdownBlocks blocks={blocks} /> : null}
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
  renderEditCard,
}: {
  entry: FeedEntry;
  taskRunning: boolean;
  isSpeakingThis: boolean;
  onReadAloud?: (entry: FeedEntry) => void;
  onStopReadAloud?: () => void;
  onReusePrompt?: (text: string, mode: CommandMode) => void;
  onRetryEntry?: (entry: FeedEntry) => void;
  renderEditCard?: (entry: FeedEntry) => React.ReactNode;
}) {
  const showRetry = canRetryEntry(entry, taskRunning);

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
                <Ionicons name="refresh-outline" size={12} color={COLORS.info} />
                <Text style={styles.retryBtnText}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.assistantSection}>
        {entry.mode === "agent" ? (
          <AgentReplyBody segments={entry.segments} />
        ) : (
          <ShellReplyBody segments={entry.segments} />
        )}

        {entry.running ? <ThinkingIndicator /> : null}
        {entry.planDocument ? <PlanCard markdown={entry.planDocument} /> : null}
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

        {!entry.running && onReadAloud ? (
          <View style={styles.replyActions}>
            <Pressable
              style={styles.microBtn}
              onPress={() => (isSpeakingThis ? onStopReadAloud?.() : onReadAloud(entry))}
            >
              <Ionicons
                name={isSpeakingThis ? "stop-circle-outline" : "volume-high-outline"}
                size={14}
                color={isSpeakingThis ? COLORS.info : COLORS.textMuted}
              />
              <Text style={isSpeakingThis ? styles.retryBtnText : styles.microBtnText}>
                {isSpeakingThis ? "Stop" : "Read Aloud"}
              </Text>
            </Pressable>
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
  isVoiceMenuActive = false,
  speakingEntryId = null,
  onReadAloud,
  onStopReadAloud,
  onReusePrompt,
  onRetryEntry,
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
              autoExpand={isVoiceMenuActive && entry.taskId === latestSystemTaskId}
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
    color: COLORS.infoText,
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
  toolWrapper: {
    gap: 6,
  },
  toolPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 6,
    maxWidth: "100%",
  },
  toolPillText: {
    color: COLORS.textMuted,
    fontSize: 12,
    flexShrink: 1,
  },
  toolListBox: {
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toolListText: {
    color: COLORS.infoSoft,
    fontFamily: "monospace",
    fontSize: 11,
    lineHeight: 16,
  },
  shellBox: {
    backgroundColor: COLORS.bgCode,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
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
  thinkingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.info,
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
    color: COLORS.info,
    fontSize: 12,
    fontWeight: "600",
  },
  systemWrap: {
    alignItems: "center",
  },
  systemDropdown: {
    width: "92%",
    backgroundColor: COLORS.surfaceDark,
    borderColor: COLORS.borderSubtle,
    borderWidth: 1,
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
    borderColor: COLORS.border,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },
});
