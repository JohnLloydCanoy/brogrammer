import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CopyButton, InputPill, SuggestionTray, type SuggestionTrayFooterAction } from "../ui";
import {
  resolveChatSuggestions,
  type AiCliProvider,
} from "../../services/session/chatSuggestions";
import {
  JUMP_TO_BOTTOM_THRESHOLD_PX,
  extractUrlsFromText,
  shouldShowJumpToBottom,
} from "../../services/session/terminalChatView";
import { parsePlanMarkdown } from "../../services/session/planMarkdown";
import { COLORS, TYPOGRAPHY } from "../../theme";
import type {
  ChatInteraction,
  ChatTurnBlock,
  ChatTurnEntry,
  EditSummaryMessage,
  RevertResultMessage,
  SlashCommandItem,
  TerminalChatState,
  TerminalTabInfo,
} from "../../types/protocol";
import { ChatInteractionBlock } from "./ChatInteractionBlock";
import { EditSummaryCard } from "./EditSummaryCard";
import { MarkdownBlocks } from "./MarkdownBlocks";
import { TerminalUrlPopup } from "./TerminalUrlPopup";
import { ThinkingWaveIndicator } from "./ThinkingWaveIndicator";

export interface TerminalChatOverlayProps {
  activeTab: TerminalTabInfo;
  projectName: string;
  chatState: TerminalChatState | null;
  backgroundColor: string;
  hostIp?: string;
  draft: string;
  onChangeDraft: (next: string) => void;
  onSubmitPrompt: (text: string) => void;
  onSubmitWriteIn: (text: string, masked: boolean) => void;
  onSendRawInput: (data: string) => void;
  onSendMenuSequences: (sequences: string[]) => void;
  onOpenInTerminal: () => void;
  onRestartTab: (tabId: string) => void;
  micSlot?: ReactNode;
  noticeSlot?: ReactNode;
  liveDockSlot?: ReactNode;
  bottomInset?: number;
  commandsByProvider?: Partial<Record<AiCliProvider, readonly SlashCommandItem[]>>;
  commandsError?: string | null;
  contextFiles?: readonly string[];
  recentBangCommands?: readonly string[];
  onOpenSlashCommandsModal?: () => void;
  onOpenFileTreeModal?: () => void;
  editSummariesByTurnId?: Readonly<Record<string, EditSummaryMessage>>;
  revertResultsByTurnId?: Readonly<Record<string, RevertResultMessage>>;
  revertingTaskIds?: ReadonlySet<string>;
  onRevertTurn?: (taskId: string) => void;
}

const UrlChips = memo(function UrlChips({
  text,
  onSelectUrl,
}: {
  text: string;
  onSelectUrl: (url: string) => void;
}) {
  const urls = useMemo(() => extractUrlsFromText(text), [text]);
  if (urls.length === 0) {
    return null;
  }
  return (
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
  );
});

const PlainOutputBubble = memo(function PlainOutputBubble({
  text,
  onSelectUrl,
}: {
  text: string;
  onSelectUrl: (url: string) => void;
}) {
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
      <UrlChips text={text} onSelectUrl={onSelectUrl} />
    </View>
  );
});

const StartupBubble = memo(function StartupBubble({ text }: { text: string }) {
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
});

const MarkdownReplyBubble = memo(function MarkdownReplyBubble({
  text,
  thoughtMeta,
  onSelectUrl,
}: {
  text: string;
  thoughtMeta?: string | null;
  onSelectUrl: (url: string) => void;
}) {
  const blocks = useMemo(() => (text ? parsePlanMarkdown(text) : []), [text]);
  if (!text && !thoughtMeta) {
    return null;
  }
  return (
    <View style={styles.aiReplyCard}>
      {blocks.length > 0 ? <MarkdownBlocks blocks={blocks} /> : null}
      <UrlChips text={text} onSelectUrl={onSelectUrl} />
      {thoughtMeta || text ? (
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
          {text ? <CopyButton text={text} accessibilityLabel="Copy reply" /> : null}
        </View>
      ) : null}
    </View>
  );
});

function renderTurnBlock(
  block: ChatTurnBlock | null,
  onSelectUrl: (url: string) => void,
  onOpenInTerminal: () => void,
) {
  if (!block) {
    return null;
  }
  switch (block.kind) {
    case "loading":
      return <ThinkingWaveIndicator activity={block.activity} />;
    case "startup":
      return <StartupBubble text={block.text} />;
    case "output":
      return block.format === "markdown" ? (
        <MarkdownReplyBubble
          text={block.text}
          thoughtMeta={block.thought_meta}
          onSelectUrl={onSelectUrl}
        />
      ) : (
        <PlainOutputBubble text={block.text} onSelectUrl={onSelectUrl} />
      );
    case "raw_fallback":
      return (
        <ChatInteractionBlock
          interaction={block}
          onSendSequences={() => {}}
          onSubmitWriteIn={() => {}}
          onOpenInTerminal={onOpenInTerminal}
        />
      );
  }
}

function TurnSeparator() {
  return <View style={styles.turnSeparator} />;
}

const ChatTurnRow = memo(function ChatTurnRow({
  turn,
  editSummary,
  revertResult,
  reverting,
  onRevert,
  onReusePrompt,
  onSelectUrl,
  onOpenInTerminal,
}: {
  turn: ChatTurnEntry;
  editSummary?: EditSummaryMessage;
  revertResult?: RevertResultMessage;
  reverting: boolean;
  onRevert?: (taskId: string) => void;
  onReusePrompt: (text: string) => void;
  onSelectUrl: (url: string) => void;
  onOpenInTerminal: () => void;
}) {
  return (
    <View style={styles.turnBlock}>
      <View style={styles.userRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reuse ${turn.input}`}
          onPress={() => onReusePrompt(turn.input)}
          style={({ pressed }) => [
            styles.userBubble,
            pressed ? styles.pressed : undefined,
          ]}
        >
          <Text selectable style={styles.userText}>
            {turn.input}
          </Text>
        </Pressable>
      </View>

      {renderTurnBlock(turn.output, onSelectUrl, onOpenInTerminal)}

      {editSummary && onRevert ? (
        <EditSummaryCard
          summary={editSummary}
          revertResult={revertResult}
          reverting={reverting}
          onRevert={onRevert}
        />
      ) : null}
    </View>
  );
});

const ChatFeedList = memo(function ChatFeedList({
  tabId,
  leadingBlock,
  turns,
  activeInteraction,
  isExited,
  projectName,
  editSummariesByTurnId,
  revertResultsByTurnId,
  revertingTaskIds,
  onRevertTurn,
  onReusePrompt,
  onSelectUrl,
  onSendMenuSequences,
  onSubmitWriteIn,
  onOpenInTerminal,
}: {
  tabId: string;
  leadingBlock: ChatTurnBlock | null;
  turns: readonly ChatTurnEntry[];
  activeInteraction: ChatInteraction | null;
  isExited: boolean;
  projectName: string;
  editSummariesByTurnId?: Readonly<Record<string, EditSummaryMessage>>;
  revertResultsByTurnId?: Readonly<Record<string, RevertResultMessage>>;
  revertingTaskIds?: ReadonlySet<string>;
  onRevertTurn?: (taskId: string) => void;
  onReusePrompt: (text: string) => void;
  onSelectUrl: (url: string) => void;
  onSendMenuSequences: (sequences: string[]) => void;
  onSubmitWriteIn: (text: string, masked: boolean) => void;
  onOpenInTerminal: () => void;
}) {
  const listRef = useRef<ComponentRef<typeof FlatList<ChatTurnEntry>> | null>(null);
  const nearBottomRef = useRef(true);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  useEffect(() => {
    nearBottomRef.current = true;
    setShowJumpToBottom(false);
  }, [tabId]);

  const hasContent =
    Boolean(leadingBlock) || turns.length > 0 || Boolean(activeInteraction);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom =
      contentSize.height - (contentOffset.y + layoutMeasurement.height);
    nearBottomRef.current = distanceFromBottom < JUMP_TO_BOTTOM_THRESHOLD_PX;
    const shouldShow = shouldShowJumpToBottom({
      contentHeight: contentSize.height,
      offsetY: contentOffset.y,
      viewportHeight: layoutMeasurement.height,
    });
    setShowJumpToBottom((prev) => (prev === shouldShow ? prev : shouldShow));
  }, []);

  const handleJumpToBottom = useCallback(() => {
    nearBottomRef.current = true;
    setShowJumpToBottom(false);
    listRef.current?.scrollToEnd({ animated: true });
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (nearBottomRef.current) {
      listRef.current?.scrollToEnd({ animated: false });
    }
  }, []);

  const keyExtractor = useCallback((turn: ChatTurnEntry) => turn.id, []);

  const renderTurnItem = useCallback(
    ({ item }: { item: ChatTurnEntry }) => (
      <ChatTurnRow
        turn={item}
        editSummary={editSummariesByTurnId?.[item.id]}
        revertResult={revertResultsByTurnId?.[item.id]}
        reverting={Boolean(revertingTaskIds?.has(item.id))}
        onRevert={onRevertTurn}
        onReusePrompt={onReusePrompt}
        onSelectUrl={onSelectUrl}
        onOpenInTerminal={onOpenInTerminal}
      />
    ),
    [
      editSummariesByTurnId,
      revertResultsByTurnId,
      revertingTaskIds,
      onRevertTurn,
      onReusePrompt,
      onSelectUrl,
      onOpenInTerminal,
    ],
  );

  // Memoized elements (not inline functions) keep ChatInteractionBlock state mounted across updates.
  const headerElement = useMemo(() => {
    if (!leadingBlock) {
      return undefined;
    }
    return (
      <View style={turns.length > 0 ? styles.headerBlockSpaced : undefined}>
        {renderTurnBlock(leadingBlock, onSelectUrl, onOpenInTerminal)}
      </View>
    );
  }, [leadingBlock, turns.length, onSelectUrl, onOpenInTerminal]);

  const footerElement = useMemo(() => {
    if (!activeInteraction || isExited) {
      return undefined;
    }
    return (
      <View style={turns.length > 0 || leadingBlock ? styles.footerBlockSpaced : undefined}>
        <ChatInteractionBlock
          interaction={activeInteraction}
          disabled={isExited}
          onSendSequences={onSendMenuSequences}
          onSubmitWriteIn={onSubmitWriteIn}
          onOpenInTerminal={onOpenInTerminal}
        />
      </View>
    );
  }, [
    activeInteraction,
    isExited,
    turns.length,
    leadingBlock,
    onSendMenuSequences,
    onSubmitWriteIn,
    onOpenInTerminal,
  ]);

  const emptyElement = useMemo(() => {
    if (hasContent) {
      return undefined;
    }
    return (
      <View style={styles.emptyState}>
        <Ionicons name="chatbubbles-outline" size={28} color={COLORS.textSubtle} />
        <Text style={styles.emptyTitle}>{projectName}</Text>
        <Text style={styles.emptyHint}>
          Run a command or send a prompt. Switch to Term anytime for full-screen tools.
        </Text>
      </View>
    );
  }, [hasContent, projectName]);

  return (
    <View style={styles.feedWrap}>
      <FlatList<ChatTurnEntry>
        ref={listRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          !hasContent ? styles.emptyScrollContent : undefined,
        ]}
        data={turns as ChatTurnEntry[]}
        keyExtractor={keyExtractor}
        renderItem={renderTurnItem}
        ItemSeparatorComponent={TurnSeparator}
        ListHeaderComponent={headerElement}
        ListFooterComponent={footerElement}
        ListEmptyComponent={emptyElement}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        onContentSizeChange={handleContentSizeChange}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={false}
      />
      {showJumpToBottom && hasContent ? (
        <Pressable
          style={({ pressed }) => [
            styles.jumpToBottomBtn,
            pressed ? styles.pressed : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Jump to bottom"
          onPress={handleJumpToBottom}
          hitSlop={6}
        >
          <Ionicons name="arrow-down" size={18} color={COLORS.textPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
});

/** Thin Chat renderer consuming normalized typed blocks from bro-cli's middleware. */
export function TerminalChatOverlay({
  activeTab,
  projectName,
  chatState,
  backgroundColor,
  hostIp,
  draft,
  onChangeDraft,
  onSubmitPrompt,
  onSubmitWriteIn,
  onSendRawInput,
  onSendMenuSequences,
  onOpenInTerminal,
  onRestartTab,
  micSlot,
  noticeSlot,
  liveDockSlot,
  bottomInset = 0,
  commandsByProvider,
  commandsError = null,
  contextFiles = [],
  recentBangCommands = [],
  onOpenSlashCommandsModal,
  onOpenFileTreeModal,
  editSummariesByTurnId,
  revertResultsByTurnId,
  revertingTaskIds,
  onRevertTurn,
}: TerminalChatOverlayProps) {
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);

  const isExited = activeTab.status === "exited";
  const exitCodeLabel = activeTab.exit_code ?? 0;
  const activeProvider = chatState?.meta.provider ?? activeTab.provider;

  const suggestionResolution = useMemo(() => {
    if (isExited) {
      return null;
    }
    return resolveChatSuggestions({
      draft,
      provider: activeProvider,
      providerCommands: commandsByProvider,
      commandsError,
      contextFiles,
      recentBangCommands,
    });
  }, [
    isExited,
    draft,
    activeProvider,
    commandsByProvider,
    commandsError,
    contextFiles,
    recentBangCommands,
  ]);

  const suggestionFooter: SuggestionTrayFooterAction | undefined = useMemo(() => {
    if (!suggestionResolution) {
      return undefined;
    }
    if (suggestionResolution.footerKind === "commands" && onOpenSlashCommandsModal) {
      return {
        label: "Browse all commands",
        icon: "terminal-outline",
        accessibilityLabel: "Browse all slash commands",
        onPress: onOpenSlashCommandsModal,
      };
    }
    if (suggestionResolution.footerKind === "files" && onOpenFileTreeModal) {
      return {
        label: "Browse all files",
        icon: "folder-open-outline",
        accessibilityLabel: "Browse all project files",
        onPress: onOpenFileTreeModal,
      };
    }
    return undefined;
  }, [suggestionResolution, onOpenSlashCommandsModal, onOpenFileTreeModal]);

  useEffect(() => {
    setSelectedUrl(null);
  }, [activeTab.tab_id]);

  const leadingBlock = chatState?.leading_block ?? null;
  const turns = chatState?.turns ?? [];
  const activeInteraction = chatState?.active_interaction ?? null;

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
        <ChatFeedList
          tabId={activeTab.tab_id}
          leadingBlock={leadingBlock}
          turns={turns}
          activeInteraction={activeInteraction}
          isExited={isExited}
          projectName={projectName}
          editSummariesByTurnId={editSummariesByTurnId}
          revertResultsByTurnId={revertResultsByTurnId}
          revertingTaskIds={revertingTaskIds}
          onRevertTurn={onRevertTurn}
          onReusePrompt={onChangeDraft}
          onSelectUrl={setSelectedUrl}
          onSendMenuSequences={onSendMenuSequences}
          onSubmitWriteIn={onSubmitWriteIn}
          onOpenInTerminal={onOpenInTerminal}
        />

        <TerminalUrlPopup
          url={selectedUrl}
          hostIp={hostIp}
          onClose={() => setSelectedUrl(null)}
        />
      </View>

      {noticeSlot}

      {liveDockSlot ? (
        liveDockSlot
      ) : (
        <View
          style={[
            styles.composerArea,
            bottomInset > 0 ? { paddingBottom: 8 + bottomInset } : undefined,
          ]}
        >
          <View style={styles.quickActionRow}>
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

          {suggestionResolution ? (
            <SuggestionTray
              items={suggestionResolution.items.map((item) => ({
                key: item.key,
                label: item.label,
                description: item.description,
                meta: item.meta,
                accessibilityLabel:
                  item.action === "submit" ? item.label : `Insert ${item.label}`,
                onPress: () => {
                  if (item.action === "submit") {
                    onSubmitPrompt(item.value);
                    return;
                  }
                  onChangeDraft(item.value);
                },
              }))}
              highlightQuery={suggestionResolution.query}
              highlightPrefix={suggestionResolution.highlightPrefix}
              emptyText={suggestionResolution.emptyText}
              errorText={suggestionResolution.errorText}
              footerAction={suggestionFooter}
              maxHeight={180}
            />
          ) : null}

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
      )}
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
    paddingVertical: 12,
  },
  turnSeparator: {
    height: 12,
  },
  headerBlockSpaced: {
    marginBottom: 12,
  },
  footerBlockSpaced: {
    marginTop: 12,
  },
  emptyScrollContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  emptyState: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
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
  composerArea: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 8,
    backgroundColor: COLORS.bgDeep,
    gap: 6,
  },
  quickActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 4,
  },
  stopChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  stopChipText: {
    color: COLORS.dangerTint,
    fontSize: 11,
    fontWeight: "700",
  },
  feedWrap: {
    flex: 1,
    position: "relative",
  },
  jumpToBottomBtn: {
    position: "absolute",
    right: 14,
    bottom: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.45,
  },
});
