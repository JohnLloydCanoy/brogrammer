import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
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
  type HomeThemePalette,
  type UiThemeId,
} from "../../constants/homeThemes";
import { useBottomInset } from "../../hooks/useKeyboardVisible";
import {
  buildFileTree,
  filterFileTree,
  flattenFileTree,
  formatFileSelectionLabel,
  getInitialExpandedPaths,
  pruneFileTreeSelection,
  toggleTreePath,
  type FileMentionTemplate,
  type FlattenedTreeRow,
} from "../../services/session/fileTree";
import { detectFilePreviewKind } from "../../services/session/filePreview";
import { getKeyboardAvoidingConfig } from "../../services/ui/layout";
import type {
  CommandMode,
  FileContentResponse,
  ProjectFilesUpdatedMessage,
} from "../../types/protocol";
import { PixelGridBackground } from "../home/PixelGridBackground";
import {
  SettingsDockHorizon,
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../settings/SettingsPixelControls";
import { FilePreviewPane } from "./FilePreviewPane";

interface FileTreeModalProps {
  visible: boolean;
  projectName: string;
  files: readonly string[];
  lastProjectFilesUpdate?: ProjectFilesUpdatedMessage | null;
  mode: CommandMode;
  uiTheme?: UiThemeId;
  onRefresh: () => void;
  onApplyMentions: (paths: string[], template: FileMentionTemplate) => void;
  onReadFile?: (
    path: string,
    options?: { allowImages?: boolean },
  ) => Promise<FileContentResponse>;
  onClose: () => void;
}

function SquareCheckbox({
  checked,
  palette,
}: {
  checked: boolean;
  palette: HomeThemePalette;
}) {
  return (
    <View
      style={[
        styles.checkbox,
        {
          borderColor: checked ? palette.accent : palette.borderStrong,
          backgroundColor: checked ? palette.accent : "transparent",
        },
      ]}
    >
      {checked ? <Ionicons name="checkmark" size={12} color={palette.onAccent} /> : null}
    </View>
  );
}

export function FileTreeModal({
  visible,
  projectName,
  files,
  lastProjectFilesUpdate = null,
  mode,
  uiTheme = DEFAULT_UI_THEME,
  onRefresh,
  onApplyMentions,
  onReadFile,
  onClose,
}: FileTreeModalProps) {
  const palette = resolveHomeTheme(uiTheme);
  const { bottomInset, safeArea } = useBottomInset();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);

  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  const tree = useMemo(() => buildFileTree(files), [files]);
  const filteredTree = useMemo(() => filterFileTree(tree, query), [tree, query]);
  const isSearching = query.trim().length > 0;
  const rows = useMemo(
    () => flattenFileTree(filteredTree, expandedPaths, isSearching),
    [filteredTree, expandedPaths, isSearching],
  );

  const initializedExpansionRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      initializedExpansionRef.current = false;
      setExpandedPaths(new Set());
      setQuery("");
      setSearchFocused(false);
      setSelectedPaths(new Set());
      setPreviewPath(null);
      return;
    }
    if (!initializedExpansionRef.current && tree.length > 0) {
      initializedExpansionRef.current = true;
      setExpandedPaths(getInitialExpandedPaths(tree));
    }
    setSelectedPaths((prev) => pruneFileTreeSelection(prev, tree));
  }, [visible, tree]);

  function applySelection(template: FileMentionTemplate) {
    if (selectedPaths.size === 0) {
      return;
    }
    onApplyMentions(Array.from(selectedPaths), template);
  }

  function renderTreeRow({ item }: { item: FlattenedTreeRow }) {
    const { node, depth, expanded } = item;
    const isFolder = node.type === "folder";
    const isSelected = selectedPaths.has(node.path);
    const indentStyle = { paddingLeft: 14 + depth * 14 };

    if (isFolder) {
      return (
        <View
          style={[
            styles.row,
            indentStyle,
            {
              borderBottomColor: palette.borderSubtle,
              backgroundColor: isSelected ? palette.card : "transparent",
            },
          ]}
        >
          <Pressable
            style={styles.rowMain}
            accessibilityRole="button"
            accessibilityLabel={`${expanded ? "Collapse" : "Expand"} folder ${node.path}`}
            onPress={() => setExpandedPaths((prev) => toggleTreePath(prev, node.path))}
          >
            <Ionicons
              name={expanded ? "chevron-down" : "chevron-forward"}
              size={14}
              color={palette.textMuted}
            />
            <Ionicons
              name={expanded ? "folder-open-outline" : "folder-outline"}
              size={17}
              color={palette.warning}
            />
            <Text
              style={[styles.folderName, { color: palette.textPrimary }]}
              numberOfLines={1}
            >
              {node.name}
            </Text>
            <Text style={[styles.folderCount, { color: palette.textMuted }]}>
              {node.fileCount}
            </Text>
          </Pressable>
          <Pressable
            style={styles.selectToggleBtn}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={`Select folder ${node.path}`}
            onPress={() => setSelectedPaths((prev) => toggleTreePath(prev, node.path))}
          >
            <SquareCheckbox checked={isSelected} palette={palette} />
          </Pressable>
        </View>
      );
    }

    const fileKind = detectFilePreviewKind(node.path);
    const fileIcon =
      fileKind === "markdown"
        ? "document-text-outline"
        : fileKind === "svg"
          ? "shapes-outline"
          : "document-outline";
    const fileBadge = fileKind === "markdown" ? "MD" : fileKind === "svg" ? "SVG" : null;

    return (
      <View
        style={[
          styles.row,
          indentStyle,
          {
            borderBottomColor: palette.borderSubtle,
            backgroundColor: isSelected ? palette.card : "transparent",
          },
        ]}
      >
        <Pressable
          style={({ pressed }) => [
            styles.rowMain,
            pressed ? { opacity: 0.72 } : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            onReadFile ? `View file ${node.path}` : `Select file ${node.path}`
          }
          onPress={() => {
            if (onReadFile) {
              setPreviewPath(node.path);
            } else {
              setSelectedPaths((prev) => toggleTreePath(prev, node.path));
            }
          }}
        >
          <Ionicons name={fileIcon} size={16} color={palette.infoText} />
          <Text
            style={[
              styles.fileName,
              {
                fontFamily: isSelected ? HOME_FONTS.monoSemiBold : HOME_FONTS.monoMedium,
                color: isSelected ? palette.textPrimary : palette.textSecondary,
              },
            ]}
            numberOfLines={1}
          >
            {node.name}
          </Text>
          {fileBadge ? (
            <View
              style={[
                styles.kindBadge,
                {
                  borderColor: palette.borderDefault,
                  backgroundColor: palette.well,
                },
              ]}
            >
              <Text style={[styles.kindBadgeText, { color: palette.accentText }]}>
                {fileBadge}
              </Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          style={styles.selectToggleBtn}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={`Select file ${node.path}`}
          onPress={() => setSelectedPaths((prev) => toggleTreePath(prev, node.path))}
        >
          <SquareCheckbox checked={isSelected} palette={palette} />
        </Pressable>
      </View>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        if (previewPath !== null) {
          setPreviewPath(null);
          return;
        }
        onClose();
      }}
    >
      <KeyboardAvoidingView
        style={[styles.root, { backgroundColor: palette.canvas }]}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <PixelGridBackground lineColor={palette.heroGrid} />

        {previewPath && onReadFile ? (
          <FilePreviewPane
            filePath={previewPath}
            isSelected={selectedPaths.has(previewPath)}
            uiTheme={uiTheme}
            projectFiles={files}
            lastProjectFilesUpdate={lastProjectFilesUpdate}
            topInset={safeArea.paddingTop}
            bottomInset={bottomInset}
            onReadFile={onReadFile}
            onToggleSelect={(targetPath) =>
              setSelectedPaths((prev) => toggleTreePath(prev, targetPath))
            }
            onBack={() => setPreviewPath(null)}
          />
        ) : (
        <>

        <View
          style={[
            styles.header,
            {
              paddingTop: safeArea.paddingTop + 4,
              borderBottomColor: palette.borderSubtle,
            },
          ]}
        >
          <View style={styles.headerBrand}>
            <SettingsGorillaMark color={palette.gorillaFill} width={20} height={22} />
            <Text
              style={[styles.headerTitle, { color: palette.textPrimary }]}
              numberOfLines={1}
            >
              {projectName}
            </Text>
            <View
              style={[
                styles.countPill,
                {
                  backgroundColor: palette.well,
                  borderColor: palette.borderDefault,
                },
              ]}
            >
              <Text style={[styles.countPillText, { color: palette.textSecondary }]}>
                {files.length}
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh project files"
              onPress={onRefresh}
              style={({ pressed }) => [
                styles.hdrBtn,
                {
                  borderColor: pressed ? palette.borderDefault : palette.borderSubtle,
                  backgroundColor: pressed ? palette.card : "transparent",
                },
              ]}
            >
              <Ionicons name="refresh" size={16} color={palette.textPrimary} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close project files"
              onPress={onClose}
              style={({ pressed }) => [
                styles.hdrBtn,
                {
                  borderColor: pressed ? palette.borderDefault : palette.borderSubtle,
                  backgroundColor: pressed ? palette.card : "transparent",
                },
              ]}
            >
              <Ionicons name="close" size={18} color={palette.textPrimary} />
            </Pressable>
          </View>
        </View>

        <View
          style={[
            styles.searchWrap,
            { borderBottomColor: palette.borderSubtle },
          ]}
        >
          <View
            style={[
              styles.searchField,
              {
                backgroundColor: searchFocused ? palette.card : palette.well,
                borderColor: searchFocused ? palette.borderAccent : palette.borderDefault,
              },
            ]}
          >
            <Ionicons name="search" size={16} color={palette.textMuted} />
            <TextInput
              style={[styles.searchInput, { color: palette.textPrimary }]}
              value={query}
              onChangeText={setQuery}
              placeholder="Search files or folders..."
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              accessibilityLabel="Search files or folders"
            />
            {query.length > 0 ? (
              <Pressable
                style={({ pressed }) => [
                  styles.searchClear,
                  pressed ? { backgroundColor: palette.elevated } : undefined,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Clear file search"
                onPress={() => setQuery("")}
              >
                <Ionicons name="close" size={15} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <FlatList
          style={styles.list}
          data={rows}
          keyExtractor={(row) => `${row.node.type}:${row.node.path}`}
          renderItem={renderTreeRow}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={rows.length === 0 ? styles.emptyContainer : styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="folder-outline" size={40} color={palette.textMuted} />
              <Text style={[styles.emptyTitle, { color: palette.textSecondary }]}>
                {isSearching
                  ? "No matching files or folders."
                  : "No project files indexed yet."}
              </Text>
              {!isSearching ? (
                <View style={styles.refreshEmptyWrap}>
                  <SettingsMonoButton
                    label="Refresh Files"
                    variant="primary"
                    size="md"
                    fullWidth
                    onPress={onRefresh}
                    palette={palette}
                  />
                </View>
              ) : null}
            </View>
          }
        />

        {selectedPaths.size > 0 ? (
          <View style={styles.dockFooter}>
            <SettingsDockHorizon palette={palette} />
            <View
              style={[
                styles.selectionBar,
                {
                  backgroundColor: palette.chatDockBg,
                  borderTopColor: palette.borderSubtle,
                  paddingBottom: Math.max(14, bottomInset + 10),
                },
              ]}
            >
              <View style={styles.selectionTopRow}>
                <Text style={[styles.selectionCountText, { color: palette.textSecondary }]}>
                  {formatFileSelectionLabel(selectedPaths.size)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear selection"
                  hitSlop={6}
                  onPress={() => setSelectedPaths(new Set())}
                >
                  <Text style={[styles.clearSelectionText, { color: palette.accentText }]}>
                    CLEAR
                  </Text>
                </Pressable>
              </View>
              <View style={styles.selectionActionsRow}>
                <SettingsMonoButton
                  label="Add to prompt"
                  variant="primary"
                  size="md"
                  flex={1}
                  onPress={() => applySelection("mention")}
                  palette={palette}
                />
                {mode === "agent" ? (
                  <>
                    <SettingsMonoButton
                      label="Explain"
                      variant="secondary"
                      size="md"
                      onPress={() => applySelection("explain")}
                      palette={palette}
                    />
                    <SettingsMonoButton
                      label="Check"
                      variant="secondary"
                      size="md"
                      onPress={() => applySelection("check")}
                      palette={palette}
                    />
                  </>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}
        </>
        )}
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
    gap: 10,
  },
  headerTitle: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
  },
  countPill: {
    borderWidth: 1,
    borderRadius: 2,
    paddingVertical: 4,
    paddingHorizontal: 8,
    flexShrink: 0,
  },
  countPillText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  hdrBtn: {
    width: 40,
    height: 40,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  searchField: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 4,
    paddingLeft: 12,
    paddingRight: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    paddingVertical: 8,
  },
  searchClear: {
    width: 30,
    height: 30,
    borderRadius: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingTop: 6,
    paddingBottom: 12,
  },
  emptyContainer: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  emptyBox: {
    alignItems: "center",
    gap: 12,
  },
  emptyTitle: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  refreshEmptyWrap: {
    minWidth: 168,
  },
  row: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 14,
    borderBottomWidth: 1,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingRight: 8,
  },
  folderName: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 13,
  },
  folderCount: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  fileName: {
    flex: 1,
    fontSize: 12,
  },
  kindBadge: {
    borderWidth: 1,
    borderRadius: 2,
    paddingHorizontal: 5,
    paddingVertical: 1,
    flexShrink: 0,
  },
  kindBadgeText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 9,
    letterSpacing: 0.4,
  },
  selectToggleBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 3,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  dockFooter: {
    flexShrink: 0,
  },
  selectionBar: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    gap: 10,
  },
  selectionTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  selectionCountText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.7,
    fontVariant: ["tabular-nums"],
  },
  clearSelectionText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.7,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  selectionActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
