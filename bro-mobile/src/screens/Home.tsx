import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { HeroSceneLoop } from "../components/home/HeroSceneLoop";
import { PixelGridBackground } from "../components/home/PixelGridBackground";
import { PixelWaveDock } from "../components/home/PixelWaveDock";
import {
  ActionMenu,
  Button,
  DrawerMenuButton,
  FailureModal,
  type ActionMenuAnchor,
  type ActionMenuItem,
} from "../components/ui";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../constants/homeThemes";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";

export interface HomeProps {
  localModels: UseLocalModelManagerResult;
  uiTheme?: UiThemeId;
  onStartScan: () => void;
  onFindOnWifi?: () => void;
  onOpenDrawer?: () => void;
  onOpenSettings?: () => void;
  error?: string | null;
  onClearError?: () => void;
}

export function Home({
  localModels,
  uiTheme = DEFAULT_UI_THEME,
  onStartScan,
  onFindOnWifi,
  onOpenDrawer,
  onOpenSettings,
  error = null,
  onClearError,
}: HomeProps) {
  const palette = resolveHomeTheme(uiTheme);
  const { bottomInset, safeArea } = useBottomInset();
  const downloadBtnRef = useRef<ComponentRef<typeof Pressable> | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<ActionMenuAnchor | null>(null);

  const isBusy =
    localModels.downloadState === "downloading" ||
    localModels.downloadState === "verifying" ||
    localModels.downloadState === "preparing_speech";

  function handleOpenModelMenu() {
    if (downloadBtnRef.current) {
      downloadBtnRef.current.measureInWindow((x, y, width, height) => {
        setMenuAnchor({ x, y, width, height });
        setMenuVisible(true);
      });
      return;
    }
    setMenuAnchor(null);
    setMenuVisible(true);
  }

  const menuItems: ActionMenuItem[] = localModels.catalog.map((model) => {
    const isActive = localModels.activeModelId === model.id;
    return {
      id: model.id,
      label: isActive
        ? `${model.name} (${model.sizeLabel}) · Active`
        : `${model.name} (${model.sizeLabel}) · ${model.tag}`,
      icon: isActive ? "checkmark-circle" : "cloud-download-outline",
      disabled: isActive || isBusy,
      onPress: () => {
        void localModels.requestDownload(model.id);
      },
    };
  });

  const hasBanner =
    localModels.downloadState === "confirming_cellular" ||
    isBusy ||
    (!isBusy && Boolean(localModels.speechPackStatus)) ||
    (localModels.downloadState === "error" && Boolean(localModels.error));

  const progressWidth =
    localModels.downloadState === "downloading" && localModels.progress
      ? (`${Math.max(0, Math.min(100, localModels.progress.percent))}%` as const)
      : ("45%" as const);

  return (
    <View style={[styles.screen, { backgroundColor: palette.canvas }]}>
      <PixelGridBackground lineColor={palette.heroGrid} />

      <View
        style={[
          styles.topBar,
          { paddingTop: safeArea.paddingTop + 6 },
        ]}
      >
        <View style={styles.topLeft}>
          {onOpenDrawer ? <DrawerMenuButton onPress={onOpenDrawer} /> : null}
        </View>

        <View style={styles.topRight}>
          <Pressable
            ref={downloadBtnRef}
            onPress={handleOpenModelMenu}
            accessibilityRole="button"
            accessibilityLabel="Resources Download"
            hitSlop={8}
            style={({ pressed }) => [
              styles.iconBtn,
              pressed ? { backgroundColor: palette.card } : undefined,
            ]}
          >
            <Ionicons
              name={
                localModels.activeModelId
                  ? "checkmark-circle-outline"
                  : "cloud-download-outline"
              }
              size={22}
              color={localModels.activeModelId ? palette.successText : palette.textPrimary}
            />
          </Pressable>

          {onOpenSettings ? (
            <Pressable
              onPress={onOpenSettings}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={8}
              style={({ pressed }) => [
                styles.iconBtn,
                pressed ? { backgroundColor: palette.card } : undefined,
              ]}
            >
              <Ionicons name="settings-outline" size={22} color={palette.textPrimary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {hasBanner ? (
        <View
          pointerEvents="box-none"
          style={[styles.statusSlot, { top: safeArea.paddingTop + 62 }]}
        >
          {localModels.downloadState === "confirming_cellular" ? (
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: palette.elevated,
                  borderColor: palette.borderDefault,
                },
              ]}
            >
              <Text style={[styles.statusCopy, { color: palette.textSecondary }]}>
                You are on cellular data. Download resources anyway?
              </Text>
              <View style={styles.statusActions}>
                <Button
                  label="Download anyway"
                  variant="primary"
                  size="sm"
                  flex
                  onPress={() => void localModels.confirmCellularDownload()}
                />
                <Button
                  label="Cancel"
                  variant="secondary"
                  size="sm"
                  flex
                  onPress={localModels.dismissCellularWarning}
                />
              </View>
            </View>
          ) : null}

          {isBusy ? (
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: palette.elevated,
                  borderColor: palette.borderDefault,
                },
              ]}
            >
              <View style={styles.progressHeader}>
                <Text style={[styles.statusCopy, { color: palette.textSecondary }]}>
                  {localModels.downloadState === "verifying"
                    ? "Verifying resources..."
                    : localModels.downloadState === "preparing_speech"
                      ? "Preparing English speech pack..."
                      : "Downloading resources..."}
                </Text>
                <Text style={[styles.progressPct, { color: palette.accentText }]}>
                  {localModels.downloadState === "preparing_speech"
                    ? "..."
                    : localModels.progress
                      ? `${localModels.progress.percent}%`
                      : "..."}
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: palette.well }]}>
                <View
                  style={[
                    styles.progressFill,
                    { backgroundColor: palette.accent, width: progressWidth },
                  ]}
                />
              </View>
              {localModels.downloadState === "downloading" ? (
                <Button
                  label="Cancel"
                  variant="secondary"
                  size="sm"
                  onPress={localModels.cancelDownload}
                />
              ) : null}
            </View>
          ) : null}

          {!isBusy && localModels.speechPackStatus ? (
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: palette.successMuted,
                  borderColor: palette.success,
                },
              ]}
            >
              <Text style={[styles.statusCopy, { color: palette.successText }]}>
                {localModels.speechPackStatus}
              </Text>
            </View>
          ) : null}

          {localModels.downloadState === "error" && localModels.error ? (
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: palette.dangerMuted,
                  borderColor: palette.dangerBorder,
                },
              ]}
            >
              <Text style={[styles.statusCopy, { color: palette.dangerText }]}>
                {localModels.error}
              </Text>
              <Button
                label="Retry"
                variant="secondary"
                size="sm"
                onPress={() => void localModels.retryDownload()}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.heroStage}>
        <HeroSceneLoop palette={palette} />
        <View style={styles.wordmarkGroup}>
          <Text style={[styles.wordmark, { color: palette.textPrimary }]}>
            BROGRAMMER
          </Text>
          <Text style={[styles.tagline, { color: palette.textSecondary }]}>
            Local Wi-Fi coding bridge.
          </Text>
        </View>
      </View>

      <PixelWaveDock
        palette={palette}
        bottomInset={bottomInset}
        onStartScan={onStartScan}
        onFindOnWifi={onFindOnWifi}
      />

      <ActionMenu
        visible={menuVisible}
        items={menuItems}
        anchor={menuAnchor}
        placement="bottom-right"
        minWidth={260}
        onClose={() => setMenuVisible(false)}
      />

      {onClearError ? <FailureModal message={error} onClose={onClearError} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingBottom: 6,
    minHeight: 54,
  },
  topLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  iconBtn: {
    width: 48,
    height: 48,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  statusSlot: {
    position: "absolute",
    left: 16,
    right: 16,
    gap: 8,
    zIndex: 15,
  },
  statusCard: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 10,
    shadowColor: "#000000",
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  statusCopy: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  statusActions: {
    flexDirection: "row",
    gap: 8,
  },
  progressHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  progressPct: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
  },
  progressTrack: {
    height: 6,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
  },
  heroStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 16,
  },
  wordmarkGroup: {
    alignItems: "center",
    gap: 8,
    zIndex: 3,
  },
  wordmark: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 32,
    letterSpacing: 2.56,
    lineHeight: 34,
  },
  tagline: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
});
