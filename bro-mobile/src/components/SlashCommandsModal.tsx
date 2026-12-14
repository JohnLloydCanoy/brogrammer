import { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, COLORS, RADII, SPACING } from "./ui";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "../services/layout";
import {
  formatSlashSourceLabel,
  searchSlashCommandsModal,
  slugifySkillName,
  validateCreateSkillInput,
  type SlashSourceFilter,
} from "../services/slashCommands";
import type {
  CreateSkillRequest,
  CreateSkillResponse,
  SkillScope,
  SlashCommandItem,
} from "../types/protocol";

export type SlashModalTab = "browse" | "create";

interface SlashCommandsModalProps {
  visible: boolean;
  commands: readonly SlashCommandItem[];
  loading: boolean;
  loadError: string | null;
  initialTab?: SlashModalTab;
  onRefresh: () => void;
  onSelectCommand: (trigger: string) => void;
  onCreateSkill: (req: CreateSkillRequest) => Promise<CreateSkillResponse>;
  onClose: () => void;
}

const SOURCE_FILTERS: ReadonlyArray<{ id: SlashSourceFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "workspace", label: "Project" },
  { id: "user", label: "User" },
  { id: "builtin", label: "agy" },
  { id: "plugin", label: "Plugins" },
];

export function SlashCommandsModal({
  visible,
  commands,
  loading,
  loadError,
  initialTab = "browse",
  onRefresh,
  onSelectCommand,
  onCreateSkill,
  onClose,
}: SlashCommandsModalProps) {
  const [tab, setTab] = useState<SlashModalTab>(initialTab);
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SlashSourceFilter>("all");

  const [scope, setScope] = useState<SkillScope>("workspace");
  const [skillName, setSkillName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const keyboardVisible = useKeyboardVisible();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const safeArea = getSafeAreaPadding(Platform.OS, StatusBar.currentHeight);
  const bottomInset = getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);

  useEffect(() => {
    if (visible) {
      setTab(initialTab);
      setCreateError(null);
      return;
    }
    setQuery("");
    setSourceFilter("all");
    setCreateError(null);
  }, [visible, initialTab]);

  const filtered = useMemo(
    () => searchSlashCommandsModal(commands, query, sourceFilter),
    [commands, query, sourceFilter],
  );
  const previewSlug = useMemo(() => slugifySkillName(skillName), [skillName]);

  async function handleSubmitSkill() {
    const validationMsg = validateCreateSkillInput({
      name: skillName,
      description,
      instructions,
    });
    if (validationMsg) {
      setCreateError(validationMsg);
      return;
    }

    setSubmitting(true);
    setCreateError(null);
    try {
      const created = await onCreateSkill({
        name: previewSlug,
        description: description.trim(),
        instructions: instructions.trim(),
        scope,
      });
      setSkillName("");
      setDescription("");
      setInstructions("");
      onSelectCommand(created.command.trigger);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create skill.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <View style={[styles.sheet, { paddingBottom: Math.max(16, bottomInset) }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Slash Commands & Skills</Text>
            <View style={styles.headerActions}>
              {tab === "browse" ? (
                <Pressable
                  style={styles.iconBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Refresh slash commands"
                  onPress={onRefresh}
                >
                  <Ionicons name="refresh" size={18} color={COLORS.accent} />
                </Pressable>
              ) : null}
              <Pressable
                style={styles.iconBtn}
                accessibilityRole="button"
                accessibilityLabel="Close slash commands"
                onPress={onClose}
              >
                <Ionicons name="close" size={20} color={COLORS.textMuted} />
              </Pressable>
            </View>
          </View>

          <View style={styles.tabRow}>
            <Pressable
              style={[styles.tabBtn, tab === "browse" ? styles.tabBtnActive : undefined]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === "browse" }}
              onPress={() => setTab("browse")}
            >
              <Text style={[styles.tabText, tab === "browse" ? styles.tabTextActive : undefined]}>
                Browse ({commands.length})
              </Text>
            </Pressable>
            <Pressable
              style={[styles.tabBtn, tab === "create" ? styles.tabBtnActive : undefined]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === "create" }}
              onPress={() => setTab("create")}
            >
              <Text style={[styles.tabText, tab === "create" ? styles.tabTextActive : undefined]}>
                + New Skill
              </Text>
            </Pressable>
          </View>

          {tab === "browse" ? (
            <>
              <View style={styles.searchRow}>
                <Ionicons name="search" size={16} color={COLORS.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Filter /commands or skills..."
                  placeholderTextColor={COLORS.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {query ? (
                  <Pressable onPress={() => setQuery("")} accessibilityLabel="Clear filter">
                    <Ionicons name="close-circle" size={16} color={COLORS.textMuted} />
                  </Pressable>
                ) : null}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {SOURCE_FILTERS.map((chip) => {
                  const active = sourceFilter === chip.id;
                  return (
                    <Pressable
                      key={chip.id}
                      style={[styles.filterChip, active ? styles.filterChipActive : undefined]}
                      onPress={() => setSourceFilter(chip.id)}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          active ? styles.filterChipTextActive : undefined,
                        ]}
                      >
                        {chip.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {loadError ? (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorText}>{loadError}</Text>
                </View>
              ) : null}

              <FlatList
                data={filtered}
                keyExtractor={(item) => `${item.source}:${item.name}`}
                style={styles.list}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={styles.emptyText}>
                    {loading ? "Loading slash commands..." : "No matching commands or skills."}
                  </Text>
                }
                renderItem={({ item }) => (
                  <Pressable
                    style={styles.cmdRow}
                    accessibilityRole="button"
                    accessibilityLabel={`Insert ${item.trigger}`}
                    onPress={() => onSelectCommand(item.trigger)}
                  >
                    <View style={styles.cmdTopRow}>
                      <Text style={styles.cmdTrigger}>{item.trigger}</Text>
                      <View style={styles.sourceBadge}>
                        <Text style={styles.sourceBadgeText}>
                          {formatSlashSourceLabel(item)}
                        </Text>
                      </View>
                    </View>
                    {item.description ? (
                      <Text style={styles.cmdDesc} numberOfLines={2}>
                        {item.description}
                      </Text>
                    ) : null}
                  </Pressable>
                )}
              />
            </>
          ) : (
            <ScrollView style={styles.formScroll} keyboardShouldPersistTaps="handled">
              {createError ? (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorText}>{createError}</Text>
                </View>
              ) : null}

              <Text style={styles.fieldLabel}>Scope</Text>
              <View style={styles.scopeRow}>
                <Pressable
                  style={[
                    styles.scopeBtn,
                    scope === "workspace" ? styles.scopeBtnActive : undefined,
                  ]}
                  onPress={() => setScope("workspace")}
                >
                  <Text
                    style={[
                      styles.scopeBtnText,
                      scope === "workspace" ? styles.scopeBtnTextActive : undefined,
                    ]}
                  >
                    Project (.agents/skills)
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.scopeBtn, scope === "user" ? styles.scopeBtnActive : undefined]}
                  onPress={() => setScope("user")}
                >
                  <Text
                    style={[
                      styles.scopeBtnText,
                      scope === "user" ? styles.scopeBtnTextActive : undefined,
                    ]}
                  >
                    Global (~/.gemini/config)
                  </Text>
                </Pressable>
              </View>

              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Skill Name</Text>
                {previewSlug ? <Text style={styles.slugPreview}>/{previewSlug}</Text> : null}
              </View>
              <TextInput
                style={styles.input}
                value={skillName}
                onChangeText={(val) => {
                  setCreateError(null);
                  setSkillName(val);
                }}
                placeholder="e.g. quick-check"
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.fieldLabel}>When to Use (Description)</Text>
              <TextInput
                style={styles.input}
                value={description}
                onChangeText={(val) => {
                  setCreateError(null);
                  setDescription(val);
                }}
                placeholder="Describe when agy should activate this skill..."
                placeholderTextColor={COLORS.textMuted}
                maxLength={500}
              />

              <Text style={styles.fieldLabel}>Instructions (Markdown)</Text>
              <TextInput
                style={[styles.input, styles.multilineInput]}
                value={instructions}
                onChangeText={(val) => {
                  setCreateError(null);
                  setInstructions(val);
                }}
                placeholder="Step-by-step instructions for agy..."
                placeholderTextColor={COLORS.textMuted}
                multiline
                maxLength={8000}
              />

              <View style={styles.formActions}>
                <Button label="Cancel" variant="secondary" flex onPress={onClose} />
                <Button
                  label="Create & Insert"
                  variant="primary"
                  flex
                  loading={submitting}
                  onPress={() => void handleSubmitSkill()}
                />
              </View>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.backdrop,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopColor: COLORS.surfaceAlt,
    borderTopWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    maxHeight: "86%",
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    padding: 3,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADII.sm,
    alignItems: "center",
  },
  tabBtnActive: {
    backgroundColor: COLORS.surfaceAlt,
  },
  tabText: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  tabTextActive: {
    color: COLORS.textPrimary,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingVertical: 9,
  },
  filterRow: {
    gap: 6,
    paddingBottom: 2,
  },
  filterChip: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  filterChipActive: {
    backgroundColor: COLORS.accent,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  filterChipTextActive: {
    color: COLORS.textOnAccent,
  },
  list: {
    minHeight: 160,
  },
  cmdRow: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    padding: 12,
    marginBottom: 8,
    gap: 4,
  },
  cmdTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cmdTrigger: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  sourceBadge: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  sourceBadgeText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  cmdDesc: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 24,
  },
  formScroll: {
    maxHeight: 440,
  },
  errorBanner: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 8,
  },
  errorText: {
    color: COLORS.dangerSoft,
    fontSize: 12,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fieldLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 8,
    marginBottom: 4,
  },
  slugPreview: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 8,
  },
  scopeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 4,
  },
  scopeBtn: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  scopeBtnActive: {
    backgroundColor: COLORS.surfaceAlt,
    borderColor: COLORS.accent,
    borderWidth: 1,
  },
  scopeBtnText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  scopeBtnTextActive: {
    color: COLORS.textPrimary,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  multilineInput: {
    minHeight: 110,
    textAlignVertical: "top",
  },
  formActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
    marginBottom: 8,
  },
});
