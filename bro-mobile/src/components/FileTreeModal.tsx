import { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, COLORS, ModalSheet, RADII } from "./ui";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import {
  buildFileTree,
  filterFileTree,
  flattenFileTree,
  getInitialExpandedPaths,
  toggleTreePath,
  type FileMentionTemplate,
  type FlattenedTreeRow,
} from "../services/fileTree";
import {
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "../services/layout";
import type { CommandMode } from "../types/protocol";

interface FileTreeModalProps {
  visible: boolean;
  projectName: string;
  files: readonly string[];
  mode: CommandMode;
  onRefresh: () => void;
  onApplyMentions: (paths: string[], template: FileMentionTemplate) => void;
  onClose: () => void;
}

export function FileTreeModal({
  visible,
  projectName,
  files,
  mode,
  onRefresh,
  onApplyMentions,
  onClose,
}: FileTreeModalProps) {
  const [query, setQuery] = useState("");
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set());
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());

  const keyboardVisible = useKeyboardVisible();
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);
  const bottomInset = getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);

  const tree = useMemo(() => buildFileTree(files), [files]);
  const filteredTree = useMemo(() => filterFileTree(tree, query), [tree, query]);
  const isSearching = query.trim().length > 0;
  const rows = useMemo(
    () => flattenFileTree(filteredTree, expandedPaths, isSearching),
    [filteredTree, expandedPaths, isSearching],
  );

  useEffect(() => {
    if (visible) {
      setExpandedPaths(getInitialExpandedPaths(tree));
      return;
    }
    setQuery("");
    setSelectedPaths(new Set());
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
    const indentStyle = { paddingLeft: 14 + depth * 16 };

    if (isFolder) {
      return (
        <View style={[styles.row, indentStyle, isSelected ? styles.rowSelected : undefined]}>
          <Pressable
            style={styles.rowMain}
            accessibilityRole="button"
            accessibilityLabel={`${expanded ? "Collapse" : "Expand"} folder ${node.path}`}
            onPress={() => setExpandedPaths((prev) => toggleTreePath(prev, node.path))}
          >
            <Ionicons
              name={expanded ? "chevron-down" : "chevron-forward"}
              size={15}
              color={COLORS.textMuted}
            />
            <Ionicons
              name={expanded ? "folder-open-outline" : "folder-outline"}
              size={18}
              color={COLORS.warningBright}
            />
            <Text style={styles.folderName} numberOfLines={1}>
              {node.name}
            </Text>
            <Text style={styles.folderCount}>{node.fileCount}</Text>
          </Pressable>
          <Pressable
            style={styles.selectToggleBtn}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={`Select folder ${node.path}`}
            onPress={() => setSelectedPaths((prev) => toggleTreePath(prev, node.path))}
          >
            <Ionicons
              name={isSelected ? "checkmark-circle" : "ellipse-outline"}
              size={20}
              color={isSelected ? COLORS.info : COLORS.textSubtle}
            />
          </Pressable>
        </View>
      );
    }

    return (
      <Pressable
        style={[styles.row, indentStyle, isSelected ? styles.rowSelected : undefined]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isSelected }}
        accessibilityLabel={`Select file ${node.path}`}
        onPress={() => setSelectedPaths((prev) => toggleTreePath(prev, node.path))}
      >
        <View style={styles.rowMain}>
          <Ionicons name="document-outline" size={17} color={COLORS.infoSoft} />
          <Text style={styles.fileName} numberOfLines={1}>
            {node.name}
          </Text>
        </View>
        <View style={styles.selectToggleBtn}>
          <Ionicons
            name={isSelected ? "checkmark-circle" : "ellipse-outline"}
            size={20}
            color={isSelected ? COLORS.info : COLORS.textSubtle}
          />
        </View>
      </Pressable>
    );
  }

  return (
    <ModalSheet
      visible={visible}
      variant="fullscreen"
      avoidKeyboard
      title={projectName}
      titleAccessory={
        <View style={styles.titleExtras}>
          <Ionicons name="folder-open-outline" size={20} color={COLORS.warningBright} />
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{files.length}</Text>
          </View>
        </View>
      }
      headerActions={
        <Pressable
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Refresh project files"
          onPress={onRefresh}
        >
          <Ionicons name="refresh" size={16} color={COLORS.textSecondary} />
        </Pressable>
      }
      showCloseButton
      onClose={onClose}
    >
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search files or folders..."
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {query.length > 0 ? (
            <Pressable
              style={styles.searchClearBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear file search"
              onPress={() => setQuery("")}
            >
              <Ionicons name="close" size={15} color={COLORS.textSecondary} />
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
            <Ionicons name="folder-outline" size={38} color={COLORS.textSubtle} />
            <Text style={styles.emptyTitle}>
              {isSearching
                ? "No matching files or folders."
                : "No project files indexed yet."}
            </Text>
            {!isSearching ? (
              <Button
                label="Refresh Files"
                variant="primary"
                size="sm"
                onPress={onRefresh}
                style={styles.refreshEmptySpacing}
              />
            ) : null}
          </View>
        }
      />

      {selectedPaths.size > 0 ? (
        <View style={[styles.selectionBar, { paddingBottom: bottomInset + 10 }]}>
          <View style={styles.selectionTopRow}>
            <Text style={styles.selectionCountText}>
              {selectedPaths.size} {selectedPaths.size === 1 ? "item" : "items"} selected
            </Text>
            <Pressable onPress={() => setSelectedPaths(new Set())}>
              <Text style={styles.clearSelectionText}>Clear</Text>
            </Pressable>
          </View>
          <View style={styles.selectionActionsRow}>
            <Button
              label="Add to prompt"
              variant="primary"
              flex
              accessibilityLabel="Add selected files to prompt"
              onPress={() => applySelection("mention")}
            />
            {mode === "agent" ? (
              <>
                <Button
                  label="Explain"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel="Explain selected files"
                  onPress={() => applySelection("explain")}
                />
                <Button
                  label="Check"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel="Check selected files"
                  onPress={() => applySelection("check")}
                />
              </>
            ) : null}
          </View>
        </View>
      ) : null}
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  titleExtras: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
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
  iconBtn: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: 6,
    width: 32,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    backgroundColor: COLORS.bg,
    borderBottomColor: COLORS.surfaceAlt,
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13,
    paddingVertical: 8,
  },
  searchClearBtn: {
    padding: 4,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingVertical: 6,
  },
  emptyContainer: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  emptyBox: {
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: "center",
  },
  refreshEmptySpacing: {
    marginTop: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 14,
    paddingVertical: 10,
    borderBottomColor: COLORS.surface,
    borderBottomWidth: 1,
  },
  rowSelected: {
    backgroundColor: COLORS.surface,
  },
  rowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 8,
  },
  folderName: {
    flexShrink: 1,
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "600",
  },
  folderCount: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  fileName: {
    flex: 1,
    color: COLORS.textSecondary,
    fontFamily: "monospace",
    fontSize: 12,
  },
  selectToggleBtn: {
    paddingLeft: 8,
    paddingVertical: 2,
  },
  selectionBar: {
    backgroundColor: COLORS.surface,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 10,
  },
  selectionTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  selectionCountText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  clearSelectionText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "600",
  },
  selectionActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
