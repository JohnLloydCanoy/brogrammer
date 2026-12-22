import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  ActionMenu,
  Button,
  DrawerMenuButton,
  FailureModal,
  type ActionMenuAnchor,
  type ActionMenuItem,
} from "../components/ui";
import { useBottomInset } from "../hooks/useKeyboardVisible";
import type { UseLocalModelManagerResult } from "../hooks/useLocalModelManager";
import { COLORS, COMMON_UI, RADII } from "../theme";

export interface HomeProps {
  localModels: UseLocalModelManagerResult;
  onStartScan: () => void;
  onFindOnWifi?: () => void;
  onOpenDrawer?: () => void;
  onOpenSettings?: () => void;
  error?: string | null;
  onClearError?: () => void;
}

export function Home({
  localModels,
  onStartScan,
  onFindOnWifi,
  onOpenDrawer,
  onOpenSettings,
  error = null,
  onClearError,
}: HomeProps) {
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

  return (
    <View
      style={[
        COMMON_UI.screen,
        styles.container,
        { paddingTop: safeArea.paddingTop + 8, paddingBottom: 16 + bottomInset },
      ]}
    >
      <View style={styles.topBar}>
        <View style={styles.topLeftActions}>
          {onOpenDrawer ? <DrawerMenuButton onPress={onOpenDrawer} /> : null}
        </View>

        <View style={styles.topRightActions}>
          <Pressable
            ref={downloadBtnRef}
            onPress={handleOpenModelMenu}
            accessibilityRole="button"
            accessibilityLabel="Resources Download"
            hitSlop={8}
            style={({ pressed }) => [
              styles.settingsButton,
              pressed ? styles.pressed : undefined,
            ]}
          >
            <Ionicons
              name={
                localModels.activeModelId
                  ? "checkmark-circle-outline"
                  : "cloud-download-outline"
              }
              size={22}
              color={localModels.activeModelId ? COLORS.success : COLORS.textPrimary}
            />
          </Pressable>

          {onOpenSettings ? (
            <Pressable
              onPress={onOpenSettings}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={8}
              style={({ pressed }) => [
                styles.settingsButton,
                pressed ? styles.pressed : undefined,
              ]}
            >
              <Ionicons name="settings-outline" size={22} color={COLORS.textPrimary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {localModels.downloadState === "confirming_cellular" ? (
        <View style={styles.statusCard}>
          <Text style={COMMON_UI.helperText}>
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
        <View style={styles.statusCard}>
          <View style={styles.progressHeader}>
            <Text style={COMMON_UI.helperText}>
              {localModels.downloadState === "verifying"
                ? "Verifying resources..."
                : localModels.downloadState === "preparing_speech"
                  ? "Preparing English speech pack..."
                  : "Downloading resources..."}
            </Text>
            <Text style={styles.progressPct}>
              {localModels.downloadState === "preparing_speech"
                ? "..."
                : localModels.progress
                  ? `${localModels.progress.percent}%`
                  : "..."}
            </Text>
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
        <View style={styles.statusCard}>
          <Text style={COMMON_UI.helperText}>{localModels.speechPackStatus}</Text>
        </View>
      ) : null}

      {localModels.downloadState === "error" && localModels.error ? (
        <View style={[styles.statusCard, styles.errorCard]}>
          <Text style={COMMON_UI.errorText}>{localModels.error}</Text>
          <Button
            label="Retry"
            variant="secondary"
            size="sm"
            onPress={() => void localModels.retryDownload()}
          />
        </View>
      ) : null}

      <View style={styles.center}>
        <Pressable
          onPress={onStartScan}
          accessibilityRole="button"
          accessibilityLabel="Open QR scanner"
          style={({ pressed }) => [
            styles.scanButton,
            pressed ? styles.scanButtonPressed : undefined,
          ]}
        >
          <Text style={styles.scanButtonText}>SCAN</Text>
        </Pressable>
        {onFindOnWifi ? (
          <Button
            label="Find on Wi-Fi"
            variant="secondary"
            onPress={onFindOnWifi}
            style={styles.wifiButton}
          />
        ) : null}
      </View>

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
  container: {
    paddingHorizontal: 16,
  },
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 42,
    gap: 10,
  },
  topLeftActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  topRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  settingsButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  pressed: {
    opacity: 0.72,
  },
  statusCard: {
    marginTop: 10,
    padding: 10,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    gap: 8,
  },
  errorCard: {
    backgroundColor: COLORS.dangerBg,
  },
  statusActions: {
    flexDirection: "row",
    gap: 8,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressPct: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "700",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  wifiButton: {
    paddingHorizontal: 24,
  },
  scanButton: {
    width: 144,
    height: 144,
    borderRadius: 72,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  scanButtonPressed: {
    opacity: 0.82,
  },
  scanButtonText: {
    color: COLORS.textOnAccent,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
});
