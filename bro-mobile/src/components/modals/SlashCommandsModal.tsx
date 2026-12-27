import { useEffect, useMemo, useState } from "react";
import {
  FlatList,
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
import type { AiCliProvider } from "../../services/session/chatSuggestions";
import {
  formatSlashSourceLabel,
  searchSlashCommandsModal,
  slugifySkillName,
  validateCreateSkillInput,
  type SlashSourceFilter,
} from "../../services/session/slashCommands";
import { getKeyboardAvoidingConfig } from "../../services/ui/layout";
import type {
  CreateSkillRequest,
  CreateSkillResponse,
  SkillScope,
  SlashCommandItem,
} from "../../types/protocol";
import { PixelGridBackground } from "../home/PixelGridBackground";
import {
  SettingsDockHorizon,
  SettingsGorillaMark,
  SettingsMonoButton,
} from "../settings/SettingsPixelControls";

export type SlashModalTab = "browse" | "create";

interface SlashCommandsModalProps {
  visible: boolean;
  provider?: AiCliProvider;
  commands: readonly SlashCommandItem[];
  loading: boolean;
  loadError: string | null;
  initialTab?: SlashModalTab;
  uiTheme?: UiThemeId;
  onRefresh: () => void;
  onSelectCommand: (trigger: string) => void;
  onCreateSkill: (req: CreateSkillRequest) => Promise<CreateSkillResponse>;
  onClose: () => void;
}

export function SlashCommandsModal({
  visible,
  provider = "agy",
  commands,
  loading,
  loadError,
  initialTab = "browse",
  uiTheme = DEFAULT_UI_THEME,
  onRefresh,
  onSelectCommand,
  onCreateSkill,
  onClose,
}: SlashCommandsModalProps) {
  const palette = resolveHomeTheme(uiTheme);
  const canCreateSkill = provider === "agy";
  const [tab, setTab] = useState<SlashModalTab>(canCreateSkill ? initialTab : "browse");
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<SlashSourceFilter>("all");

  const [scope, setScope] = useState<SkillScope>("workspace");
  const [skillName, setSkillName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const { bottomInset } = useBottomInset();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);

  const sourceFilters = useMemo<ReadonlyArray<{ id: SlashSourceFilter; label: string }>>(
    () => [
      { id: "all", label: "All" },
      { id: "workspace", label: "Project" },
      { id: "user", label: "User" },
      { id: "builtin", label: provider },
      { id: "plugin", label: "Plugins" },
    ],
    [provider],
  );

  useEffect(() => {
    if (visible) {
      setTab(canCreateSkill ? initialTab : "browse");
      setCreateError(null);
      return;
    }
    setQuery("");
    setSearchFocused(false);
    setSourceFilter("all");
    setCreateError(null);
  }, [visible, initialTab, canCreateSkill]);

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

  const showRefresh = !canCreateSkill || tab === "browse";

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={keyboardConfig.behavior}
        keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
      >
        <View style={[styles.scrim, { backgroundColor: palette.scrim }]}>
          <Pressable
            style={styles.backdropTap}
            onPress={onClose}
            accessibilityLabel="Dismiss slash commands"
          />

          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.canvas,
                borderColor: palette.borderDefault,
              },
            ]}
          >
            <PixelGridBackground lineColor={palette.heroGrid} />

            <View
              style={[
                styles.header,
                { borderBottomColor: palette.borderSubtle },
              ]}
            >
              <View style={styles.titleRow}>
                <SettingsGorillaMark color={palette.gorillaFill} width={18} height={20} />
                <Text
                  style={[styles.title, { color: palette.textPrimary }]}
                  numberOfLines={1}
                >
                  {canCreateSkill ? "Slash Commands & Skills" : `Slash Commands (${provider})`}
                </Text>
              </View>

              <View style={styles.headerActions}>
                {showRefresh ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.iconSquareBtn,
                      {
                        borderColor: pressed ? palette.borderStrong : palette.borderDefault,
                        backgroundColor: pressed ? palette.elevated : palette.card,
                      },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Refresh slash commands"
                    onPress={onRefresh}
                  >
                    <Ionicons name="refresh" size={17} color={palette.textPrimary} />
                  </Pressable>
                ) : null}

                <Pressable
                  style={({ pressed }) => [
                    styles.iconSquareBtn,
                    {
                      borderColor: pressed ? palette.borderStrong : palette.borderDefault,
                      backgroundColor: pressed ? palette.elevated : palette.card,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Close slash commands"
                  onPress={onClose}
                >
                  <Ionicons name="close" size={18} color={palette.textPrimary} />
                </Pressable>
              </View>
            </View>

            {canCreateSkill ? (
              <View
                style={[
                  styles.tabBar,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderSubtle,
                  },
                ]}
              >
                <Pressable
                  style={[
                    styles.tabBtn,
                    tab === "browse" ? { backgroundColor: palette.accent } : undefined,
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === "browse" }}
                  onPress={() => setTab("browse")}
                >
                  <Text
                    style={[
                      styles.tabText,
                      {
                        color: tab === "browse" ? palette.onAccent : palette.textSecondary,
                        fontFamily:
                          tab === "browse" ? HOME_FONTS.monoBold : HOME_FONTS.monoMedium,
                      },
                    ]}
                  >
                    {`BROWSE (${commands.length})`}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.tabBtn,
                    tab === "create" ? { backgroundColor: palette.accent } : undefined,
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === "create" }}
                  onPress={() => setTab("create")}
                >
                  <Text
                    style={[
                      styles.tabText,
                      {
                        color: tab === "create" ? palette.onAccent : palette.textSecondary,
                        fontFamily:
                          tab === "create" ? HOME_FONTS.monoBold : HOME_FONTS.monoMedium,
                      },
                    ]}
                  >
                    + NEW SKILL
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {!canCreateSkill || tab === "browse" ? (
              <>
                <View
                  style={[
                    styles.searchBox,
                    {
                      backgroundColor: palette.well,
                      borderColor: searchFocused
                        ? palette.borderAccent
                        : palette.borderDefault,
                    },
                  ]}
                >
                  <Ionicons name="search" size={16} color={palette.textMuted} />
                  <TextInput
                    style={[styles.searchInput, { color: palette.textPrimary }]}
                    value={query}
                    onChangeText={setQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setSearchFocused(false)}
                    placeholder="Filter /commands or skills..."
                    placeholderTextColor={palette.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {query.length > 0 ? (
                    <Pressable
                      style={styles.clearBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Clear filter"
                      onPress={() => setQuery("")}
                    >
                      <Ionicons name="close-circle" size={16} color={palette.textMuted} />
                    </Pressable>
                  ) : null}
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterRow}
                  style={styles.filterScroll}
                >
                  {sourceFilters.map((chip) => {
                    const active = sourceFilter === chip.id;
                    return (
                      <Pressable
                        key={chip.id}
                        style={[
                          styles.filterChip,
                          active
                            ? {
                                backgroundColor: palette.accent,
                                borderColor: palette.accent,
                              }
                            : {
                                backgroundColor: palette.card,
                                borderColor: palette.borderDefault,
                              },
                        ]}
                        onPress={() => setSourceFilter(chip.id)}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            {
                              color: active ? palette.onAccent : palette.textSecondary,
                              fontFamily: active
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                            },
                          ]}
                        >
                          {chip.label.toUpperCase()}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {loadError ? (
                  <View
                    style={[
                      styles.errorBanner,
                      {
                        borderColor: palette.dangerBorder,
                        backgroundColor: palette.dangerMuted,
                      },
                    ]}
                  >
                    <Text style={[styles.errorText, { color: palette.dangerText }]}>
                      {loadError}
                    </Text>
                  </View>
                ) : null}

                <FlatList
                  data={filtered}
                  keyExtractor={(item) => `${item.source}:${item.name}`}
                  style={styles.list}
                  contentContainerStyle={[
                    styles.listContent,
                    { paddingBottom: Math.max(16, bottomInset) },
                  ]}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <Text style={[styles.emptyText, { color: palette.textMuted }]}>
                      {loading ? "Loading slash commands..." : "No matching commands or skills."}
                    </Text>
                  }
                  renderItem={({ item }) => (
                    <Pressable
                      style={({ pressed }) => [
                        styles.cmdRow,
                        {
                          backgroundColor: pressed ? palette.elevated : palette.card,
                          borderColor: pressed
                            ? palette.borderStrong
                            : palette.borderSubtle,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Insert ${item.trigger}`}
                      onPress={() => onSelectCommand(item.trigger)}
                    >
                      <View style={styles.cmdTopRow}>
                        <Text
                          style={[styles.cmdTrigger, { color: palette.accentText }]}
                          numberOfLines={1}
                        >
                          {item.trigger}
                        </Text>
                        <View
                          style={[
                            styles.sourceBadge,
                            {
                              backgroundColor: palette.well,
                              borderColor: palette.borderDefault,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.sourceBadgeText,
                              { color: palette.textSecondary },
                            ]}
                          >
                            {formatSlashSourceLabel(item, provider).toUpperCase()}
                          </Text>
                        </View>
                      </View>
                      {item.description ? (
                        <Text
                          style={[styles.cmdDesc, { color: palette.textSecondary }]}
                          numberOfLines={2}
                        >
                          {item.description}
                        </Text>
                      ) : null}
                    </Pressable>
                  )}
                />
              </>
            ) : (
              <>
                <ScrollView
                  style={styles.formScroll}
                  contentContainerStyle={styles.formContent}
                  keyboardShouldPersistTaps="handled"
                >
                  {createError ? (
                    <View
                      style={[
                        styles.errorBanner,
                        styles.createErrorSpacing,
                        {
                          borderColor: palette.dangerBorder,
                          backgroundColor: palette.dangerMuted,
                        },
                      ]}
                    >
                      <Text style={[styles.errorText, { color: palette.dangerText }]}>
                        {createError}
                      </Text>
                    </View>
                  ) : null}

                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                    SCOPE
                  </Text>
                  <View style={styles.scopeRow}>
                    <Pressable
                      style={[
                        styles.scopeBtn,
                        scope === "workspace"
                          ? {
                              borderColor: palette.borderAccent,
                              backgroundColor: palette.elevated,
                            }
                          : {
                              borderColor: palette.borderDefault,
                              backgroundColor: palette.well,
                            },
                      ]}
                      onPress={() => setScope("workspace")}
                    >
                      <Text
                        style={[
                          styles.scopeBtnText,
                          {
                            color:
                              scope === "workspace"
                                ? palette.textPrimary
                                : palette.textSecondary,
                            fontFamily:
                              scope === "workspace"
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                          },
                        ]}
                      >
                        Project (.agents/skills)
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.scopeBtn,
                        scope === "user"
                          ? {
                              borderColor: palette.borderAccent,
                              backgroundColor: palette.elevated,
                            }
                          : {
                              borderColor: palette.borderDefault,
                              backgroundColor: palette.well,
                            },
                      ]}
                      onPress={() => setScope("user")}
                    >
                      <Text
                        style={[
                          styles.scopeBtnText,
                          {
                            color:
                              scope === "user"
                                ? palette.textPrimary
                                : palette.textSecondary,
                            fontFamily:
                              scope === "user"
                                ? HOME_FONTS.monoBold
                                : HOME_FONTS.monoMedium,
                          },
                        ]}
                      >
                        Global (~/.gemini/config)
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.labelRow}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                      SKILL NAME
                    </Text>
                    {previewSlug ? (
                      <Text style={[styles.slugPreview, { color: palette.accentText }]}>
                        /{previewSlug}
                      </Text>
                    ) : null}
                  </View>
                  <TextInput
                    style={[
                      styles.input,
                      styles.monoInput,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.borderDefault,
                        color: palette.textPrimary,
                      },
                    ]}
                    value={skillName}
                    onChangeText={(val) => {
                      setCreateError(null);
                      setSkillName(val);
                    }}
                    placeholder="e.g. quick-check"
                    placeholderTextColor={palette.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />

                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                    WHEN TO USE (DESCRIPTION)
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      styles.sansInput,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.borderDefault,
                        color: palette.textPrimary,
                      },
                    ]}
                    value={description}
                    onChangeText={(val) => {
                      setCreateError(null);
                      setDescription(val);
                    }}
                    placeholder="Describe when agy should activate this skill..."
                    placeholderTextColor={palette.textMuted}
                    maxLength={500}
                  />

                  <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                    INSTRUCTIONS (MARKDOWN)
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      styles.monoInput,
                      styles.multilineInput,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.borderDefault,
                        color: palette.textPrimary,
                      },
                    ]}
                    value={instructions}
                    onChangeText={(val) => {
                      setCreateError(null);
                      setInstructions(val);
                    }}
                    placeholder="Step-by-step instructions for agy..."
                    placeholderTextColor={palette.textMuted}
                    multiline
                    maxLength={8000}
                  />
                </ScrollView>

                <SettingsDockHorizon palette={palette} backgroundColor={palette.canvas} />
                <View
                  style={[
                    styles.formFooter,
                    {
                      backgroundColor: palette.dockFooterBg,
                      paddingBottom: Math.max(12, bottomInset),
                    },
                  ]}
                >
                  <SettingsMonoButton
                    label="Cancel"
                    variant="secondary"
                    size="dock"
                    flex={0.9}
                    onPress={onClose}
                    palette={palette}
                  />
                  <SettingsMonoButton
                    label="Create & Insert"
                    variant="primary"
                    size="dock"
                    flex={1.25}
                    loading={submitting}
                    onPress={() => void handleSubmitSkill()}
                    palette={palette}
                  />
                </View>
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrim: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    maxHeight: "86%",
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  titleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconSquareBtn: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  tabBar: {
    flexDirection: "row",
    gap: 4,
    marginHorizontal: 14,
    marginTop: 12,
    padding: 3,
    borderWidth: 1,
    borderRadius: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 3,
    alignItems: "center",
  },
  tabText: {
    fontSize: 11,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 4,
  },
  searchInput: {
    flex: 1,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
    paddingVertical: 9,
  },
  clearBtn: {
    padding: 4,
  },
  filterScroll: {
    flexGrow: 0,
  },
  filterRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  filterChipText: {
    fontSize: 11,
  },
  errorBanner: {
    marginHorizontal: 14,
    marginBottom: 8,
    padding: 10,
    borderWidth: 1,
    borderRadius: 4,
  },
  createErrorSpacing: {
    marginHorizontal: 0,
    marginBottom: 4,
  },
  errorText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 160,
  },
  listContent: {
    paddingHorizontal: 14,
    gap: 8,
  },
  emptyText: {
    textAlign: "center",
    paddingVertical: 28,
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
  },
  cmdRow: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 6,
  },
  cmdTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cmdTrigger: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 13,
  },
  sourceBadge: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    flexShrink: 0,
  },
  sourceBadgeText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
  },
  cmdDesc: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  formScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  formContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fieldLabel: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.6,
    marginTop: 10,
    marginBottom: 5,
  },
  slugPreview: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 11,
    marginTop: 10,
    marginBottom: 5,
  },
  scopeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 2,
  },
  scopeBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 9,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  scopeBtnText: {
    fontSize: 11,
    textAlign: "center",
  },
  input: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  monoInput: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 13,
  },
  sansInput: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
  },
  multilineInput: {
    minHeight: 110,
    textAlignVertical: "top",
  },
  formFooter: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
});
