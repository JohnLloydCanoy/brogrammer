import { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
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
  getKeyboardAvoidingConfig,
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
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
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
              color="#94A3B8"
            />
            <Ionicons
              name={expanded ? "folder-open-outline" : "folder-outline"}
              size={18}
              color="#FBBF24"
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
              color={isSelected ? "#38BDF8" : "#64748B"}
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
          <Ionicons name="document-outline" size={17} color="#7DD3FC" />
          <Text style={styles.fileName} numberOfLines={1}>
            {node.name}
          </Text>
        </View>
        <View style={styles.selectToggleBtn}>
          <Ionicons
            name={isSelected ? "checkmark-circle" : "ellipse-outline"}
            size={20}
            color={isSelected ? "#38BDF8" : "#64748B"}
          />
        </View>
      </Pressable>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <View style={[styles.header, { paddingTop: safeArea.paddingTop }]}>
          <View style={styles.headerLeft}>
            <Ionicons name="folder-open-outline" size={20} color="#FBBF24" />
            <Text style={styles.headerTitle} numberOfLines={1}>
              {projectName}
            </Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{files.length}</Text>
            </View>
          </View>
          <View style={styles.headerRight}>
            <Pressable
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Refresh project files"
              onPress={onRefresh}
            >
              <Ionicons name="refresh" size={16} color="#CBD5E1" />
            </Pressable>
            <Pressable
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close file browser"
              onPress={onClose}
            >
              <Text style={styles.closeBtnText}>Close</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color="#64748B" />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search files or folders..."
              placeholderTextColor="#64748B"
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
                <Ionicons name="close" size={15} color="#CBD5E1" />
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
              <Ionicons name="folder-outline" size={38} color="#64748B" />
              <Text style={styles.emptyTitle}>
                {isSearching
                  ? "No matching files or folders."
                  : "No project files indexed yet."}
              </Text>
              {!isSearching ? (
                <Pressable style={styles.refreshEmptyBtn} onPress={onRefresh}>
                  <Text style={styles.actionBtnText}>Refresh Files</Text>
                </Pressable>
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
              <Pressable
                style={styles.primaryActionBtn}
                accessibilityRole="button"
                accessibilityLabel="Add selected files to prompt"
                onPress={() => applySelection("mention")}
              >
                <Text style={styles.actionBtnText}>Add to prompt</Text>
              </Pressable>
              {mode === "agent" ? (
                <>
                  <Pressable
                    style={styles.secondaryActionBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Explain selected files"
                    onPress={() => applySelection("explain")}
                  >
                    <Text style={styles.secondaryActionText}>Explain</Text>
                  </Pressable>
                  <Pressable
                    style={styles.secondaryActionBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Check selected files"
                    onPress={() => applySelection("check")}
                  >
                    <Text style={styles.secondaryActionText}>Check</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#0B0F17",
  },
  header: {
    backgroundColor: "#111827",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    flexShrink: 1,
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "700",
  },
  countPill: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countPillText: {
    color: "#7DD3FC",
    fontSize: 11,
    fontWeight: "700",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    width: 32,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  closeBtnText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  searchWrap: {
    backgroundColor: "#0F172A",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0B0F17",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: "#F8FAFC",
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
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
  },
  refreshEmptyBtn: {
    marginTop: 4,
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 14,
    paddingVertical: 10,
    borderBottomColor: "#111827",
    borderBottomWidth: 1,
  },
  rowSelected: {
    backgroundColor: "#0F2942",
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
    color: "#F8FAFC",
    fontSize: 13,
    fontWeight: "600",
  },
  folderCount: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "600",
  },
  fileName: {
    flex: 1,
    color: "#CBD5E1",
    fontFamily: "monospace",
    fontSize: 12,
  },
  selectToggleBtn: {
    paddingLeft: 8,
    paddingVertical: 2,
  },
  selectionBar: {
    backgroundColor: "#111827",
    borderTopColor: "#1E293B",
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
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "600",
  },
  clearSelectionText: {
    color: "#38BDF8",
    fontSize: 12,
    fontWeight: "600",
  },
  selectionActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  primaryActionBtn: {
    flex: 1,
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: "center",
  },
  secondaryActionBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  actionBtnText: {
    color: "#F8FAFC",
    fontSize: 13,
    fontWeight: "700",
  },
  secondaryActionText: {
    color: "#E2E8F0",
    fontSize: 13,
    fontWeight: "600",
  },
});
