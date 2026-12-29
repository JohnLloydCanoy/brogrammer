import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type HomeThemePalette,
  type UiThemeId,
} from "../../constants/homeThemes";
import { PixelGridBackground } from "../home/PixelGridBackground";
import { CopyButton, SuggestionTray, type SuggestionTrayFooterAction } from "../ui";
import {
  resolveChatSuggestions,
  type AiCliProvider,
} from "../../services/session/chatSuggestions";
import {
  PROGRAMMATIC_SCROLL_GRACE_MS,
  computeAnchoredTurnMinHeight,
  extractUrlsFromText,
  resolveFollowBottomOnScroll,
} from "../../services/session/terminalChatView";
import {
  computeMonospaceBlockMinWidth,
  parsePlanMarkdown,
} from "../../services/session/planMarkdown";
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
  scrollToBottomSignal?: number;
  anchorLastTurn?: boolean;
  uiTheme?: UiThemeId;
}

const UrlChips = memo(function UrlChips({
  text,
  palette,
  onSelectUrl,
}: {
  text: string;
  palette: HomeThemePalette;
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
          style={({ pressed }) => [
            styles.urlChip,
            {
              backgroundColor: palette.well,
              borderColor: palette.borderDefault,
            },
            pressed ? styles.pressed : undefined,
          ]}
        >
          <Ionicons name="link-outline" size={12} color={palette.accentText} />
          <Text
            numberOfLines={1}
            ellipsizeMode="middle"
            style={[styles.urlChipText, { color: palette.textPrimary }]}
          >
            {url}
          </Text>
        </Pressable>
      ))}
    </View>
  );
});

const PlainOutputBubble = memo(function PlainOutputBubble({
  text,
  uiTheme,
  palette,
  onSelectUrl,
}: {
  text: string;
  uiTheme: UiThemeId;
  palette: HomeThemePalette;
  onSelectUrl: (url: string) => void;
}) {
  const minWidth = useMemo(() => computeMonospaceBlockMinWidth(text), [text]);
  if (!text) {
    return null;
  }
  return (
    <View
      style={[
        styles.outputCard,
        {
          backgroundColor: palette.well,
          borderColor: palette.borderSubtle,
        },
      ]}
    >
      <View style={styles.outputHeader}>
        <Text style={[styles.outputTag, { color: palette.textMuted }]}>OUTPUT</Text>
        <CopyButton text={text} uiTheme={uiTheme} outlined accessibilityLabel="Copy output" />
      </View>
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator>
        <View style={minWidth > 0 ? { minWidth } : undefined}>
          <Text selectable style={[styles.outputText, { color: palette.textSecondary }]}>
            {text}
          </Text>
        </View>
      </ScrollView>
      <UrlChips text={text} palette={palette} onSelectUrl={onSelectUrl} />
    </View>
  );
});

const StartupBubble = memo(function StartupBubble({
  text,
  palette,
}: {
  text: string;
  palette: HomeThemePalette;
}) {
  if (!text) {
    return null;
  }
  return (
    <View
      style={[
        styles.startupCard,
        {
          backgroundColor: palette.well,
          borderColor: palette.borderSubtle,
        },
      ]}
    >
      <Text selectable style={[styles.startupText, { color: palette.textMuted }]}>
        {text}
      </Text>
    </View>
  );
});

const MarkdownReplyBubble = memo(function MarkdownReplyBubble({
  text,
  thoughtMeta,
  uiTheme,
  palette,
  onSelectUrl,
}: {
  text: string;
  thoughtMeta?: string | null;
  uiTheme: UiThemeId;
  palette: HomeThemePalette;
  onSelectUrl: (url: string) => void;
}) {
  const blocks = useMemo(() => (text ? parsePlanMarkdown(text) : []), [text]);
  if (!text && !thoughtMeta) {
    return null;
  }
  return (
    <View style={styles.aiReply}>
      {blocks.length > 0 ? <MarkdownBlocks blocks={blocks} uiTheme={uiTheme} /> : null}
      <UrlChips text={text} palette={palette} onSelectUrl={onSelectUrl} />
      {thoughtMeta || text ? (
        <View style={styles.aiReplyFooter}>
          {thoughtMeta ? (
            <View
              style={[
                styles.thoughtPill,
                {
                  backgroundColor: palette.well,
                  borderColor: palette.borderSubtle,
                },
              ]}
            >
              <Text
                style={[styles.thoughtPillText, { color: palette.textMuted }]}
                numberOfLines={1}
              >
                {thoughtMeta}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {text ? (
            <CopyButton text={text} uiTheme={uiTheme} outlined accessibilityLabel="Copy reply" />
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

function renderTurnBlock(
  block: ChatTurnBlock | null,
  uiTheme: UiThemeId,
  palette: HomeThemePalette,
  onSelectUrl: (url: string) => void,
  onOpenInTerminal: () => void,
) {
  if (!block) {
    return null;
  }
  switch (block.kind) {
    case "loading":
      return <ThinkingWaveIndicator activity={block.activity} uiTheme={uiTheme} />;
    case "startup":
      return <StartupBubble text={block.text} palette={palette} />;
    case "output":
      return block.format === "markdown" ? (
        <MarkdownReplyBubble
          text={block.text}
          thoughtMeta={block.thought_meta}
          uiTheme={uiTheme}
          palette={palette}
          onSelectUrl={onSelectUrl}
        />
      ) : (
        <PlainOutputBubble
          text={block.text}
          uiTheme={uiTheme}
          palette={palette}
          onSelectUrl={onSelectUrl}
        />
      );
    case "raw_fallback":
      return (
        <ChatInteractionBlock
          interaction={block}
          uiTheme={uiTheme}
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
  uiTheme,
  palette,
  onRevert,
  onReusePrompt,
  onSelectUrl,
  onOpenInTerminal,
  minHeight = 0,
}: {
  turn: ChatTurnEntry;
  editSummary?: EditSummaryMessage;
  revertResult?: RevertResultMessage;
  reverting: boolean;
  uiTheme: UiThemeId;
  palette: HomeThemePalette;
  onRevert?: (taskId: string) => void;
  onReusePrompt: (text: string) => void;
  onSelectUrl: (url: string) => void;
  onOpenInTerminal: () => void;
  minHeight?: number;
}) {
  return (
    <View style={[styles.turnBlock, minHeight > 0 ? { minHeight } : undefined]}>
      <View style={styles.userRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reuse ${turn.input}`}
          onPress={() => onReusePrompt(turn.input)}
          style={({ pressed }) => [
            styles.userBubble,
            {
              backgroundColor: palette.card,
              borderColor: palette.borderDefault,
            },
            pressed ? styles.pressed : undefined,
          ]}
        >
          <Text selectable style={[styles.userText, { color: palette.textPrimary }]}>
            {turn.input}
          </Text>
        </Pressable>
      </View>

      {renderTurnBlock(turn.output, uiTheme, palette, onSelectUrl, onOpenInTerminal)}

      {editSummary && onRevert ? (
        <EditSummaryCard
          summary={editSummary}
          revertResult={revertResult}
          reverting={reverting}
          uiTheme={uiTheme}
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
  uiTheme,
  palette,
  editSummariesByTurnId,
  revertResultsByTurnId,
  revertingTaskIds,
  onRevertTurn,
  onReusePrompt,
  onSelectUrl,
  onSendMenuSequences,
  onSubmitWriteIn,
  onOpenInTerminal,
  scrollToBottomSignal = 0,
  anchorLastTurn = false,
}: {
  tabId: string;
  leadingBlock: ChatTurnBlock | null;
  turns: readonly ChatTurnEntry[];
  activeInteraction: ChatInteraction | null;
  isExited: boolean;
  projectName: string;
  uiTheme: UiThemeId;
  palette: HomeThemePalette;
  editSummariesByTurnId?: Readonly<Record<string, EditSummaryMessage>>;
  revertResultsByTurnId?: Readonly<Record<string, RevertResultMessage>>;
  revertingTaskIds?: ReadonlySet<string>;
  onRevertTurn?: (taskId: string) => void;
  onReusePrompt: (text: string) => void;
  onSelectUrl: (url: string) => void;
  onSendMenuSequences: (sequences: string[]) => void;
  onSubmitWriteIn: (text: string, masked: boolean) => void;
  onOpenInTerminal: () => void;
  scrollToBottomSignal?: number;
  anchorLastTurn?: boolean;
}) {
  const listRef = useRef<ComponentRef<typeof FlatList<ChatTurnEntry>> | null>(null);
  const nearBottomRef = useRef(true);
  const ignoreScrollUnpinUntilRef = useRef(0);
  const lastLayoutHeightRef = useRef<number | null>(null);
  const contentHeightRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const pendingAnimatedScrollRef = useRef(false);
  const prevTurnCountRef = useRef(turns.length);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  const scrollListToBottom = useCallback((animated: boolean) => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const ch = contentHeightRef.current;
    const vh = viewportHeightRef.current;
    if (ch > 0 && vh > 0) {
      list.scrollToOffset({ offset: Math.max(0, ch - vh), animated });
    } else {
      list.scrollToEnd({ animated });
    }
  }, []);

  const scrollToBottomProgrammatically = useCallback(
    (animated: boolean, graceMs = PROGRAMMATIC_SCROLL_GRACE_MS) => {
      nearBottomRef.current = true;
      setShowJumpToBottom(false);
      ignoreScrollUnpinUntilRef.current = Date.now() + graceMs;
      scrollListToBottom(animated);
    },
    [scrollListToBottom],
  );

  useEffect(() => {
    nearBottomRef.current = true;
    ignoreScrollUnpinUntilRef.current = 0;
    lastLayoutHeightRef.current = null;
    contentHeightRef.current = 0;
    pendingAnimatedScrollRef.current = false;
    prevTurnCountRef.current = 0;
    setShowJumpToBottom(false);
  }, [tabId]);

  useEffect(() => {
    if (scrollToBottomSignal <= 0) {
      return;
    }
    pendingAnimatedScrollRef.current = true;
    scrollToBottomProgrammatically(true);
    const frame = requestAnimationFrame(() => {
      if (nearBottomRef.current) {
        scrollListToBottom(true);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToBottomSignal, scrollToBottomProgrammatically, scrollListToBottom]);

  useEffect(() => {
    if (turns.length > prevTurnCountRef.current && nearBottomRef.current) {
      scrollToBottomProgrammatically(pendingAnimatedScrollRef.current);
    }
    prevTurnCountRef.current = turns.length;
  }, [turns.length, scrollToBottomProgrammatically]);

  const hasContent =
    Boolean(leadingBlock) || turns.length > 0 || Boolean(activeInteraction);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const next = resolveFollowBottomOnScroll({
      contentHeight: contentSize.height,
      offsetY: contentOffset.y,
      viewportHeight: layoutMeasurement.height,
      ignoreUnpinUntilMs: ignoreScrollUnpinUntilRef.current,
    });
    nearBottomRef.current = next.nearBottom;
    setShowJumpToBottom((prev) =>
      prev === next.showJumpToBottom ? prev : next.showJumpToBottom,
    );
  }, []);

  const handleScrollBeginDrag = useCallback(() => {
    ignoreScrollUnpinUntilRef.current = 0;
  }, []);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      const prevHeight = lastLayoutHeightRef.current;
      lastLayoutHeightRef.current = nextHeight;
      viewportHeightRef.current = nextHeight;
      setViewportHeight((prev) => (Math.abs(prev - nextHeight) >= 1 ? nextHeight : prev));
      if (prevHeight !== null && Math.abs(nextHeight - prevHeight) >= 1 && nearBottomRef.current) {
        scrollToBottomProgrammatically(false, 400);
      }
    },
    [scrollToBottomProgrammatically],
  );

  const handleJumpToBottom = useCallback(() => {
    scrollToBottomProgrammatically(true);
  }, [scrollToBottomProgrammatically]);

  const handleContentSizeChange = useCallback(
    (_width: number, contentHeight: number) => {
      contentHeightRef.current = contentHeight;
      if (nearBottomRef.current) {
        const animated = pendingAnimatedScrollRef.current;
        pendingAnimatedScrollRef.current = false;
        scrollListToBottom(animated);
      }
    },
    [scrollListToBottom],
  );

  const keyExtractor = useCallback((turn: ChatTurnEntry) => turn.id, []);

  const anchoredMinHeight =
    anchorLastTurn && !activeInteraction
      ? computeAnchoredTurnMinHeight(viewportHeight)
      : 0;

  useEffect(() => {
    if (anchoredMinHeight <= 0 || !nearBottomRef.current) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (nearBottomRef.current) {
        scrollToBottomProgrammatically(false, 400);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [anchoredMinHeight, scrollToBottomProgrammatically]);

  const renderTurnItem = useCallback(
    ({ item, index }: { item: ChatTurnEntry; index: number }) => (
      <ChatTurnRow
        turn={item}
        editSummary={editSummariesByTurnId?.[item.id]}
        revertResult={revertResultsByTurnId?.[item.id]}
        reverting={Boolean(revertingTaskIds?.has(item.id))}
        uiTheme={uiTheme}
        palette={palette}
        onRevert={onRevertTurn}
        onReusePrompt={onReusePrompt}
        onSelectUrl={onSelectUrl}
        onOpenInTerminal={onOpenInTerminal}
        minHeight={index === turns.length - 1 ? anchoredMinHeight : 0}
      />
    ),
    [
      editSummariesByTurnId,
      revertResultsByTurnId,
      revertingTaskIds,
      uiTheme,
      palette,
      onRevertTurn,
      onReusePrompt,
      onSelectUrl,
      onOpenInTerminal,
      turns.length,
      anchoredMinHeight,
    ],
  );

  const headerElement = useMemo(() => {
    if (!leadingBlock) {
      return undefined;
    }
    return (
      <View style={turns.length > 0 ? styles.headerBlockSpaced : undefined}>
        {renderTurnBlock(leadingBlock, uiTheme, palette, onSelectUrl, onOpenInTerminal)}
      </View>
    );
  }, [leadingBlock, turns.length, uiTheme, palette, onSelectUrl, onOpenInTerminal]);

  const footerElement = useMemo(() => {
    if (!activeInteraction || isExited) {
      return undefined;
    }
    return (
      <View style={turns.length > 0 || leadingBlock ? styles.footerBlockSpaced : undefined}>
        <ChatInteractionBlock
          interaction={activeInteraction}
          uiTheme={uiTheme}
          disabled={isExited}
          onSendSequences={onSendMenuSequences}
          onSubmitWriteIn={onSubmitWriteIn}
          onOpenInTerminal={onOpenInTerminal}
        />
      </View>
    );
  }, [
    activeInteraction,
    uiTheme,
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
        <Ionicons name="chatbubbles-outline" size={28} color={palette.textMuted} />
        <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>{projectName}</Text>
        <Text style={[styles.emptyHint, { color: palette.textMuted }]}>
          Run a command or send a prompt. Switch to Term anytime for full-screen tools.
        </Text>
      </View>
    );
  }, [hasContent, projectName, palette]);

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
        onScrollBeginDrag={handleScrollBeginDrag}
        onLayout={handleLayout}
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
            {
              backgroundColor: palette.elevated,
              borderColor: palette.borderDefault,
            },
            pressed ? styles.pressed : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Jump to bottom"
          onPress={handleJumpToBottom}
          hitSlop={6}
        >
          <Ionicons name="arrow-down" size={18} color={palette.textPrimary} />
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
  scrollToBottomSignal,
  anchorLastTurn,
  uiTheme = DEFAULT_UI_THEME,
}: TerminalChatOverlayProps) {
  const palette = resolveHomeTheme(uiTheme);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [inputFocused, setInputFocused] = useState(false);

  const isExited = activeTab.status === "exited";
  const exitCodeLabel = activeTab.exit_code ?? 0;
  const activeProvider = chatState?.meta.provider ?? activeTab.provider;
  const canSend = !isExited && draft.trim().length > 0;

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
      <PixelGridBackground lineColor={palette.heroGrid} />

      {isExited ? (
        <View
          style={[
            styles.exitedBanner,
            {
              backgroundColor: palette.dangerMuted,
              borderBottomColor: palette.dangerBorder,
            },
          ]}
        >
          <Text style={[styles.exitedText, { color: palette.dangerText }]}>
            {`Exited (code ${exitCodeLabel})`}
          </Text>
          <Pressable
            style={[
              styles.restartBtn,
              {
                backgroundColor: palette.elevated,
                borderColor: palette.borderDefault,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Restart terminal"
            onPress={() => onRestartTab(activeTab.tab_id)}
          >
            <Text style={[styles.restartBtnText, { color: palette.textPrimary }]}>
              RESTART
            </Text>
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
          uiTheme={uiTheme}
          palette={palette}
          editSummariesByTurnId={editSummariesByTurnId}
          revertResultsByTurnId={revertResultsByTurnId}
          revertingTaskIds={revertingTaskIds}
          onRevertTurn={onRevertTurn}
          onReusePrompt={onChangeDraft}
          onSelectUrl={setSelectedUrl}
          onSendMenuSequences={onSendMenuSequences}
          onSubmitWriteIn={onSubmitWriteIn}
          onOpenInTerminal={onOpenInTerminal}
          scrollToBottomSignal={scrollToBottomSignal}
          anchorLastTurn={anchorLastTurn}
        />

        <TerminalUrlPopup
          url={selectedUrl}
          hostIp={hostIp}
          uiTheme={uiTheme}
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
            {
              backgroundColor: palette.chatDockBg,
              borderTopColor: palette.borderSubtle,
              paddingBottom: Math.max(8, bottomInset + 8),
            },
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
                {
                  backgroundColor: palette.dangerMuted,
                  borderColor: palette.dangerBorder,
                },
                isExited ? styles.disabled : undefined,
                pressed && !isExited ? styles.pressed : undefined,
              ]}
            >
              <Ionicons name="stop-circle-outline" size={13} color={palette.dangerText} />
              <Text style={[styles.stopChipText, { color: palette.dangerText }]}>
                Ctrl+C
              </Text>
            </Pressable>
          </View>

          {suggestionResolution ? (
            <SuggestionTray
              uiTheme={uiTheme}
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

          <View style={styles.composerRow}>
            <TextInput
              style={[
                styles.composerInput,
                {
                  backgroundColor: inputFocused ? palette.card : palette.well,
                  borderColor: inputFocused ? palette.borderAccent : palette.borderDefault,
                  color: palette.textPrimary,
                },
              ]}
              multiline
              placeholder={
                isExited
                  ? "Terminal exited — tap Restart"
                  : `Message ${activeProvider} or type /...`
              }
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              autoCorrect
              value={draft}
              onChangeText={onChangeDraft}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
            />
            {micSlot}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send command or prompt"
              disabled={!canSend}
              onPress={() => onSubmitPrompt(draft)}
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor: pressed && canSend ? palette.accentPressed : palette.accent,
                  opacity: canSend ? 1 : 0.42,
                },
              ]}
            >
              <Ionicons name="arrow-up" size={18} color={palette.onAccent} />
            </Pressable>
          </View>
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
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  exitedText: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 11,
  },
  restartBtn: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  restartBtnText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  feedArea: {
    flex: 1,
    position: "relative",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  turnSeparator: {
    height: 14,
  },
  headerBlockSpaced: {
    marginBottom: 14,
  },
  footerBlockSpaced: {
    marginTop: 14,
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
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
  },
  emptyHint: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  turnBlock: {
    gap: 10,
  },
  userRow: {
    alignItems: "flex-end",
  },
  userBubble: {
    maxWidth: "84%",
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  userText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  outputCard: {
    alignSelf: "flex-start",
    maxWidth: "96%",
    minWidth: 140,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  startupCard: {
    alignSelf: "flex-start",
    maxWidth: "92%",
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  startupText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
    lineHeight: 15,
  },
  aiReply: {
    gap: 10,
  },
  aiReplyFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  thoughtPill: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    flexShrink: 1,
  },
  thoughtPillText: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
  },
  outputHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  outputTag: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
  },
  outputText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11.5,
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
    borderRadius: 3,
    borderWidth: 1,
  },
  urlChipText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
    flexShrink: 1,
  },
  composerArea: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 8,
  },
  quickActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  stopChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 3,
    borderWidth: 1,
  },
  stopChipText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 110,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    textAlignVertical: "center",
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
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
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.42,
  },
});
