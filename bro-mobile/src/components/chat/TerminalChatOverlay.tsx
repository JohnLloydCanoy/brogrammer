import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CopyButton, InputPill } from "../ui";
import {
  detectQuickPrompt,
  extractInteractiveMenuOptions,
  extractUrlsFromText,
  sliceTurnOutput,
  type TerminalChatTurn,
  type TerminalScreenSnapshot,
} from "../../services/session/terminalChatView";
import { extractAiCliTranscript } from "../../services/session/aiTranscriptParser";
import { parsePlanMarkdown } from "../../services/session/planMarkdown";
import { cleanTuiOutput, parseActiveTuiDialog } from "../../services/session/tuiDialogParser";
import { COLORS, TYPOGRAPHY } from "../../theme";
import type { TerminalTabInfo } from "../../types/protocol";
import { MarkdownBlocks } from "./MarkdownBlocks";
import { TerminalUrlPopup } from "./TerminalUrlPopup";
import { ThinkingWaveIndicator } from "./ThinkingWaveIndicator";
import { TuiDialogCard } from "./TuiDialogCard";

export interface TerminalChatOverlayProps {
  activeTab: TerminalTabInfo;
  projectName: string;
  turns: readonly TerminalChatTurn[];
  frozenLeadingOutput?: string;
  snapshot: TerminalScreenSnapshot | null;
  backgroundColor: string;
  hostIp?: string;
  draft: string;
  onChangeDraft: (next: string) => void;
  onSubmitPrompt: (text: string) => void;
  onSendRawInput: (data: string) => void;
  onSendMenuSequences: (sequences: string[]) => void;
  onRestartTab: (tabId: string) => void;
  micSlot?: ReactNode;
  noticeSlot?: ReactNode;
  bottomInset?: number;
}

function OutputBubble({
  text,
  onSelectUrl,
}: {
  text: string;
  onSelectUrl: (url: string) => void;
}) {
  const urls = useMemo(() => extractUrlsFromText(text), [text]);
  if (!text) {
    return null;
  }

  return (
    <View style={styles.outputCard}>
      <View style={styles.outputHeader}>
        <Text style={styles.outputTag}>Output</Text>
        <CopyButton text={text} accessibilityLabel="Copy output" />
      </View>
      <Text selectable style={styles.outputText}>
        {text}
      </Text>
      {urls.length > 0 ? (
        <View style={styles.urlChipRow}>
          {urls.map((url) => (
            <Pressable
              key={url}
              accessibilityRole="button"
              accessibilityLabel={`Open link actions for ${url}`}
              onPress={() => onSelectUrl(url)}
              style={({ pressed }) => [styles.urlChip, pressed ? styles.pressed : undefined]}
            >
              <Ionicons name="link-outline" size={12} color={COLORS.accent} />
              <Text numberOfLines={1} ellipsizeMode="middle" style={styles.urlChipText}>
                {url}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CompactStartupBubble({ text }: { text: string }) {
  if (!text) {
    return null;
  }
  return (
    <View style={styles.startupCard}>
      <Text selectable style={styles.startupText}>
        {text}
      </Text>
    </View>
  );
}

function AiReplyBubble({
  markdown,
  thoughtMeta,
  onSelectUrl,
}: {
  markdown: string;
  thoughtMeta: string | null;
  onSelectUrl: (url: string) => void;
}) {
  const blocks = useMemo(() => (markdown ? parsePlanMarkdown(markdown) : []), [markdown]);
  const urls = useMemo(() => extractUrlsFromText(markdown), [markdown]);
  if (!markdown && !thoughtMeta) {
    return null;
  }

  return (
    <View style={styles.aiReplyCard}>
      {blocks.length > 0 ? <MarkdownBlocks blocks={blocks} /> : null}
      {urls.length > 0 ? (
        <View style={styles.urlChipRow}>
          {urls.map((url) => (
            <Pressable
              key={url}
              accessibilityRole="button"
              accessibilityLabel={`Open link actions for ${url}`}
              onPress={() => onSelectUrl(url)}
              style={({ pressed }) => [styles.urlChip, pressed ? styles.pressed : undefined]}
            >
              <Ionicons name="link-outline" size={12} color={COLORS.accent} />
              <Text numberOfLines={1} ellipsizeMode="middle" style={styles.urlChipText}>
                {url}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {thoughtMeta || markdown ? (
        <View style={styles.aiReplyFooter}>
          {thoughtMeta ? (
            <View style={styles.thoughtPill}>
              <Ionicons name="sparkles-outline" size={11} color={COLORS.textMuted} />
              <Text style={styles.thoughtPillText} numberOfLines={1}>
                {thoughtMeta}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {markdown ? <CopyButton text={markdown} accessibilityLabel="Copy reply" /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Messenger-style visualizer overlay backed by a hidden live xterm.js PTY. */
export function TerminalChatOverlay({
  activeTab,
  projectName,
  turns,
  frozenLeadingOutput,
  snapshot,
  backgroundColor,
  hostIp,
  draft,
  onChangeDraft,
  onSubmitPrompt,
  onSendRawInput,
  onSendMenuSequences,
  onRestartTab,
  micSlot,
  noticeSlot,
  bottomInset = 0,
}: TerminalChatOverlayProps) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const nearBottomRef = useRef(true);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);

  const isExited = activeTab.status === "exited";
  const exitCodeLabel = activeTab.exit_code ?? 0;

  useEffect(() => {
    setSelectedUrl(null);
  }, [activeTab.tab_id]);

  const isAiProvider = activeTab.provider !== "shell";
  const activeDialog = useMemo(
    () => (snapshot ? parseActiveTuiDialog(snapshot.lines, activeTab.provider) : null),
    [activeTab.provider, snapshot],
  );
  const liveEndLine = snapshot
    ? activeDialog
      ? snapshot.baseLine + activeDialog.rawStartIndex
      : snapshot.totalLines
    : 0;

  const aiTranscript = useMemo(() => {
    if (!isAiProvider) {
      return null;
    }
    if (!snapshot) {
      return {
        leadingStartupText: "",
        turns: turns.map((turn) => ({
          turn,
          markdown: turn.frozenOutput ?? "",
          thoughtMeta: turn.frozenThoughtMeta ?? null,
          activityStatus: null,
          isLoading: false,
          isStartupCard: false,
          isPreLaunchShell: false,
          matchedInSnapshot: false,
        })),
      };
    }
    return extractAiCliTranscript(snapshot, turns, activeTab.provider, activeDialog?.rawStartIndex);
  }, [activeDialog?.rawStartIndex, activeTab.provider, isAiProvider, snapshot, turns]);

  const leadingOutput = useMemo(() => {
    if (isAiProvider) {
      return aiTranscript?.leadingStartupText ?? "";
    }
    if (frozenLeadingOutput !== undefined) {
      return frozenLeadingOutput;
    }
    if (!snapshot) {
      return "";
    }
    const endLine = turns.length > 0 ? Math.min(turns[0].startLine, liveEndLine) : liveEndLine;
    return sliceTurnOutput(snapshot, 0, endLine);
  }, [aiTranscript, frozenLeadingOutput, isAiProvider, liveEndLine, snapshot, turns]);

  const renderedTurns = useMemo(() => {
    if (isAiProvider && aiTranscript) {
      return aiTranscript.turns.map((entry) => ({
        turn: entry.turn,
        output: entry.markdown,
        thoughtMeta: entry.thoughtMeta,
        activityStatus: entry.activityStatus,
        isLoading: entry.isLoading,
        isStartupCard: entry.isStartupCard,
        isPreLaunchShell: entry.isPreLaunchShell,
      }));
    }
    return turns.map((turn, index) => {
      if (turn.frozenOutput !== undefined) {
        return {
          turn,
          output: turn.frozenOutput,
          thoughtMeta: null,
          activityStatus: null,
          isLoading: false,
          isStartupCard: false,
          isPreLaunchShell: false,
        };
      }
      if (!snapshot) {
        return {
          turn,
          output: "",
          thoughtMeta: null,
          activityStatus: null,
          isLoading: false,
          isStartupCard: false,
          isPreLaunchShell: false,
        };
      }
      const endLine =
        index + 1 < turns.length ? Math.min(turns[index + 1].startLine, liveEndLine) : liveEndLine;
      const raw = sliceTurnOutput(snapshot, turn.startLine, endLine, turn.prompt);
      return {
        turn,
        output: activeTab.provider !== "shell" ? cleanTuiOutput(raw, activeTab.provider) : raw,
        thoughtMeta: null,
        activityStatus: null,
        isLoading: false,
        isStartupCard: false,
        isPreLaunchShell: false,
      };
    });
  }, [activeTab.provider, aiTranscript, isAiProvider, liveEndLine, snapshot, turns]);

  const lastSubmittedPrompt = turns.length > 0 ? turns[turns.length - 1].prompt : undefined;
  const menuOptions = useMemo(
    () =>
      snapshot && !activeDialog
        ? extractInteractiveMenuOptions(snapshot.lines, lastSubmittedPrompt)
        : [],
    [activeDialog, lastSubmittedPrompt, snapshot],
  );
  const quickPrompt = useMemo(
    () =>
      snapshot && !activeDialog ? detectQuickPrompt(snapshot.lines, lastSubmittedPrompt) : null,
    [activeDialog, lastSubmittedPrompt, snapshot],
  );

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    nearBottomRef.current =
      contentSize.height - (contentOffset.y + layoutMeasurement.height) < 80;
  }

  function handleContentSizeChange() {
    if (nearBottomRef.current) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }

  const hasContent =
    leadingOutput.length > 0 ||
    renderedTurns.length > 0 ||
    menuOptions.length > 0 ||
    Boolean(activeDialog);

  return (
    <View style={[styles.container, { backgroundColor }]}>
      {isExited ? (
        <View style={styles.exitedBanner}>
          <Text style={styles.exitedText}>{`Exited (code ${exitCodeLabel})`}</Text>
          <Pressable
            style={styles.restartBtn}
            accessibilityRole="button"
            accessibilityLabel="Restart terminal"
            onPress={() => onRestartTab(activeTab.tab_id)}
          >
            <Text style={styles.restartBtnText}>Restart</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.feedArea}>
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            !hasContent ? styles.emptyScrollContent : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
          onScroll={handleScroll}
          scrollEventThrottle={16}
          onContentSizeChange={handleContentSizeChange}
        >
          {!hasContent ? (
            <View style={styles.emptyState}>
              <Ionicons name="chatbubbles-outline" size={28} color={COLORS.textSubtle} />
              <Text style={styles.emptyTitle}>{projectName}</Text>
              <Text style={styles.emptyHint}>
                Run a command or send a prompt. Switch to Term anytime for full-screen tools.
              </Text>
            </View>
          ) : (
            <>
              {isAiProvider ? (
                <CompactStartupBubble text={leadingOutput} />
              ) : (
                <OutputBubble text={leadingOutput} onSelectUrl={setSelectedUrl} />
              )}

              {renderedTurns.map(
                (
                  { turn, output, thoughtMeta, activityStatus, isLoading, isStartupCard, isPreLaunchShell },
                  index,
                ) => {
                  const isLatestTurn = index === renderedTurns.length - 1;
                  const showThinking =
                    isAiProvider &&
                    !isStartupCard &&
                    !isPreLaunchShell &&
                    !isExited &&
                    !activeDialog &&
                    output.length === 0 &&
                    !thoughtMeta &&
                    (isLoading || (isLatestTurn && !turn.prompt.startsWith("/")));

                  return (
                    <View key={turn.id} style={styles.turnBlock}>
                      <View style={styles.userRow}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Reuse ${turn.prompt}`}
                          onPress={() => onChangeDraft(turn.prompt)}
                          style={({ pressed }) => [
                            styles.userBubble,
                            pressed ? styles.pressed : undefined,
                          ]}
                        >
                          <Text selectable style={styles.userText}>
                            {turn.prompt}
                          </Text>
                        </Pressable>
                      </View>

                      {isAiProvider && isStartupCard ? (
                        <CompactStartupBubble text={output} />
                      ) : isAiProvider && !isPreLaunchShell ? (
                        showThinking ? (
                          <ThinkingWaveIndicator activity={activityStatus} />
                        ) : (
                          <AiReplyBubble
                            markdown={output}
                            thoughtMeta={thoughtMeta}
                            onSelectUrl={setSelectedUrl}
                          />
                        )
                      ) : (
                        <OutputBubble text={output} onSelectUrl={setSelectedUrl} />
                      )}
                    </View>
                  );
                },
              )}

              {activeDialog && !isExited ? (
                <TuiDialogCard
                  dialog={activeDialog}
                  disabled={isExited}
                  onSendSequences={onSendMenuSequences}
                  onDismiss={() => onSendRawInput(activeDialog.dismissSequence)}
                />
              ) : menuOptions.length > 0 && !isExited ? (
                <View style={styles.menuCard}>
                  <Text style={styles.outputTag}>Choose option</Text>
                  <View style={styles.menuChipRow}>
                    {menuOptions.map((option, idx) => (
                      <Pressable
                        key={`${option.label}-${idx}`}
                        accessibilityRole="button"
                        accessibilityLabel={option.label}
                        onPress={() => onSendMenuSequences(option.sequences)}
                        style={({ pressed }) => [
                          styles.menuChip,
                          option.selected ? styles.menuChipSelected : undefined,
                          pressed ? styles.pressed : undefined,
                        ]}
                      >
                        <Text
                          style={[
                            styles.menuChipText,
                            option.selected ? styles.menuChipTextSelected : undefined,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        <TerminalUrlPopup
          url={selectedUrl}
          hostIp={hostIp}
          onClose={() => setSelectedUrl(null)}
        />
      </View>

      {noticeSlot}

      <View
        style={[
          styles.composerArea,
          bottomInset > 0 ? { paddingBottom: 8 + bottomInset } : undefined,
        ]}
      >
        <View style={styles.quickActionRow}>
          <View style={styles.quickPromptGroup}>
            {quickPrompt?.kind === "yes_no" && !isExited ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send Yes"
                  onPress={() => onSendRawInput("y\r")}
                  style={({ pressed }) => [
                    styles.quickChip,
                    styles.yesChip,
                    pressed ? styles.pressed : undefined,
                  ]}
                >
                  <Text style={styles.yesChipText}>Yes</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send No"
                  onPress={() => onSendRawInput("n\r")}
                  style={({ pressed }) => [styles.quickChip, pressed ? styles.pressed : undefined]}
                >
                  <Text style={styles.quickChipText}>No</Text>
                </Pressable>
              </>
            ) : null}
            {quickPrompt?.kind === "enter" && !isExited ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Press Enter"
                onPress={() => onSendRawInput("\r")}
                style={({ pressed }) => [styles.quickChip, pressed ? styles.pressed : undefined]}
              >
                <Text style={styles.quickChipText}>Enter</Text>
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stop command (Ctrl+C)"
            disabled={isExited}
            onPress={() => onSendRawInput("\x03")}
            style={({ pressed }) => [
              styles.stopChip,
              isExited ? styles.disabled : undefined,
              pressed && !isExited ? styles.pressed : undefined,
            ]}
          >
            <Ionicons name="stop-circle-outline" size={13} color={COLORS.dangerTint} />
            <Text style={styles.stopChipText}>Ctrl+C</Text>
          </Pressable>
        </View>

        <InputPill
          value={draft}
          onChangeText={onChangeDraft}
          placeholder={isExited ? "Terminal exited — tap Restart" : "Type command or prompt..."}
          leftSlot={micSlot}
          sendDisabled={isExited}
          sendAccessibilityLabel="Send command or prompt"
          onSend={() => onSubmitPrompt(draft)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    zIndex: 2,
  },
  exitedBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: COLORS.dangerBg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.dangerBorder,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  exitedText: {
    color: COLORS.dangerTint,
    fontSize: 12,
    fontWeight: "600",
  },
  restartBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  restartBtnText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  feedArea: {
    flex: 1,
    position: "relative",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
  },
  emptyScrollContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  emptyState: {
    alignItems: "center",
    paddingHorizontal: 28,
    gap: 6,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  emptyHint: {
    color: COLORS.textMuted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  turnBlock: {
    gap: 8,
  },
  userRow: {
    alignItems: "flex-end",
  },
  userBubble: {
    maxWidth: "84%",
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  userText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 19,
  },
  outputCard: {
    alignSelf: "flex-start",
    maxWidth: "96%",
    minWidth: 140,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 6,
  },
  startupCard: {
    alignSelf: "flex-start",
    maxWidth: "92%",
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  startupText: {
    color: COLORS.textMuted,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 10.5,
    lineHeight: 14,
  },
  aiReplyCard: {
    alignSelf: "flex-start",
    maxWidth: "96%",
    minWidth: 120,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 8,
  },
  aiReplyFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 2,
  },
  thoughtPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.bgCode,
    flexShrink: 1,
  },
  thoughtPillText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  outputHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  outputTag: {
    color: COLORS.textSubtle,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  outputText: {
    color: COLORS.textBody,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 12,
    lineHeight: 17,
  },
  urlChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingTop: 2,
  },
  urlChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  urlChipText: {
    color: COLORS.textPrimary,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 11,
    flexShrink: 1,
  },
  menuCard: {
    alignSelf: "flex-start",
    maxWidth: "96%",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  menuChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  menuChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.bgCode,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  menuChipSelected: {
    borderColor: COLORS.accent,
  },
  menuChipText: {
    color: COLORS.textBody,
    fontSize: 12,
    fontWeight: "600",
  },
  menuChipTextSelected: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  composerArea: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 8,
    backgroundColor: COLORS.bgDeep,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.borderSubtle,
    gap: 6,
  },
  quickActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 2,
  },
  quickPromptGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  yesChip: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  yesChipText: {
    color: COLORS.textOnAccent,
    fontSize: 12,
    fontWeight: "700",
  },
  quickChipText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "600",
  },
  stopChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  stopChipText: {
    color: COLORS.dangerTint,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: TYPOGRAPHY.mono,
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.72,
  },
});
