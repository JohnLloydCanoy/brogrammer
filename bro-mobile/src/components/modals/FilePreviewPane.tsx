import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import {
  buildSvgPreviewHtml,
  canToggleFilePreview,
  cycleSvgBackdrop,
  detectFilePreviewKind,
  formatFileByteSize,
  formatRawCodeLines,
  getDefaultFileViewMode,
  getSvgBackdropLabel,
  sanitizeSvgMarkup,
  shouldReloadPreviewForProjectUpdate,
  splitParentAndFileName,
  type FileViewMode,
  type SvgBackdrop,
} from "../../services/session/filePreview";
import {
  buildMarkdownPreviewHtml,
  encodeAssetDataUri,
  extractRelativeMarkdownImagePaths,
} from "../../services/session/markdownPreview";
import { reportClientError } from "../../services/core/clientLogger";
import {
  computeMonospaceBlockMinWidth,
  parsePlanMarkdown,
} from "../../services/session/planMarkdown";
import type {
  FileContentResponse,
  ProjectFilesUpdatedMessage,
} from "../../types/protocol";
import { MarkdownBlocks } from "../chat/MarkdownBlocks";
import { CopyButton } from "../ui";

interface PreviewWebViewProps {
  source: { html: string };
  originWhitelist?: string[];
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  scalesPageToFit?: boolean;
  builtInZoomControls?: boolean;
  displayZoomControls?: boolean;
  showsHorizontalScrollIndicator?: boolean;
  showsVerticalScrollIndicator?: boolean;
  onShouldStartLoadWithRequest?: (request: { url: string }) => boolean;
  style?: object;
}

function loadWebViewComponent(): ComponentType<PreviewWebViewProps> | null {
  try {
    // Lazy-load so Node Jest tests and Expo Go do not crash when the native module is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-webview") as {
      WebView?: ComponentType<PreviewWebViewProps>;
      default?: ComponentType<PreviewWebViewProps>;
    };
    return mod.WebView ?? mod.default ?? null;
  } catch {
    return null;
  }
}

interface FilePreviewPaneProps {
  filePath: string;
  isSelected: boolean;
  uiTheme: UiThemeId;
  projectFiles: readonly string[];
  lastProjectFilesUpdate?: ProjectFilesUpdatedMessage | null;
  topInset: number;
  bottomInset: number;
  onReadFile: (
    path: string,
    options?: { allowImages?: boolean },
  ) => Promise<FileContentResponse>;
  onToggleSelect: (path: string) => void;
  onBack: () => void;
}

export function FilePreviewPane({
  filePath,
  isSelected,
  uiTheme,
  projectFiles,
  lastProjectFilesUpdate = null,
  topInset,
  bottomInset,
  onReadFile,
  onToggleSelect,
  onBack,
}: FilePreviewPaneProps) {
  const palette = resolveHomeTheme(uiTheme);
  const { fileName, parentDir } = useMemo(
    () => splitParentAndFileName(filePath),
    [filePath],
  );
  const WebViewComponent = useMemo(() => loadWebViewComponent(), []);

  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<FileContentResponse | null>(null);
  const [viewMode, setViewMode] = useState<FileViewMode>(() =>
    getDefaultFileViewMode(detectFilePreviewKind(filePath)),
  );
  const [svgBackdrop, setSvgBackdrop] = useState<SvgBackdrop>("dark");
  const [wrapRaw, setWrapRaw] = useState(false);
  const [markdownAssets, setMarkdownAssets] = useState<Record<string, string>>({});

  const requestSeqRef = useRef(0);
  const lastSeenUpdateSeqRef = useRef(lastProjectFilesUpdate?.seq ?? 0);

  const loadFile = useCallback(async () => {
    const reqId = requestSeqRef.current + 1;
    requestSeqRef.current = reqId;
    setLoading(true);
    setError(null);
    try {
      const response = await onReadFile(filePath);
      if (requestSeqRef.current !== reqId) {
        return;
      }
      setFile(response);
      const detected = detectFilePreviewKind(response.path, response.mime_type);
      setViewMode((prev) => {
        if (!canToggleFilePreview(detected)) {
          return "raw";
        }
        return prev;
      });
    } catch (err) {
      if (requestSeqRef.current !== reqId) {
        return;
      }
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Could not read file from host.";
      setError(message);
    } finally {
      if (requestSeqRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [filePath, onReadFile]);

  useEffect(() => {
    setFile(null);
    setMarkdownAssets({});
    setViewMode(getDefaultFileViewMode(detectFilePreviewKind(filePath)));
    setSvgBackdrop("dark");
    setWrapRaw(false);
  }, [filePath]);

  useEffect(() => {
    void loadFile();
    return () => {
      requestSeqRef.current += 1;
    };
  }, [loadFile, reloadTick]);

  const kind = useMemo(
    () => detectFilePreviewKind(file?.path ?? filePath, file?.mime_type),
    [file, filePath],
  );
  const canToggle = canToggleFilePreview(kind);
  const markdownAssetPaths = useMemo(
    () =>
      kind === "markdown" && file
        ? extractRelativeMarkdownImagePaths(file.content, file.path)
        : [],
    [kind, file],
  );

  useEffect(() => {
    if (!lastProjectFilesUpdate) {
      lastSeenUpdateSeqRef.current = 0;
      return;
    }
    if (lastProjectFilesUpdate.seq <= lastSeenUpdateSeqRef.current) {
      return;
    }
    lastSeenUpdateSeqRef.current = lastProjectFilesUpdate.seq;
    if (
      shouldReloadPreviewForProjectUpdate(
        filePath,
        lastProjectFilesUpdate,
        markdownAssetPaths,
      )
    ) {
      setReloadTick((n) => n + 1);
    }
  }, [lastProjectFilesUpdate, filePath, markdownAssetPaths]);

  const parsedBlocks = useMemo(
    () =>
      kind === "markdown" && file && viewMode === "preview" && !WebViewComponent
        ? parsePlanMarkdown(file.content)
        : [],
    [kind, file, viewMode, WebViewComponent],
  );

  useEffect(() => {
    if (kind !== "markdown" || viewMode !== "preview" || !file || !WebViewComponent) {
      return;
    }
    const assetPaths = extractRelativeMarkdownImagePaths(file.content, file.path);
    if (assetPaths.length === 0) {
      setMarkdownAssets({});
      return;
    }
    let cancelled = false;
    setMarkdownAssets({});
    void (async () => {
      const resolved: Record<string, string> = {};
      const batchSize = 4;
      for (let i = 0; i < assetPaths.length; i += batchSize) {
        if (cancelled) {
          return;
        }
        const batch = assetPaths.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(async (assetPath) => {
            try {
              const assetFile = await onReadFile(assetPath, { allowImages: true });
              const dataUri = encodeAssetDataUri(assetFile);
              return dataUri ? ([assetPath, dataUri] as const) : null;
            } catch (err) {
              reportClientError("network", "loadMarkdownAsset", err, "warn");
              return null;
            }
          }),
        );
        for (const entry of results) {
          if (entry) {
            resolved[entry[0]] = entry[1];
          }
        }
      }
      if (!cancelled) {
        setMarkdownAssets(resolved);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, viewMode, file, WebViewComponent, onReadFile, reloadTick]);

  const markdownHtml = useMemo(
    () =>
      kind === "markdown" && file && viewMode === "preview" && WebViewComponent
        ? buildMarkdownPreviewHtml({
            markdown: file.content,
            mdFilePath: file.path,
            palette,
            assetDataUris: markdownAssets,
            allowRemoteImages: true,
            bottomPaddingPx: Math.max(24, bottomInset + 16),
          })
        : null,
    [kind, file, viewMode, WebViewComponent, palette, markdownAssets, bottomInset],
  );

  const handleMarkdownNavigation = useCallback((request: { url: string }) => {
    const url = request.url ?? "";
    if (!url || url === "about:blank" || url.startsWith("data:")) {
      return true;
    }
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void Linking.openURL(url).catch((err) => {
        reportClientError("ui", "openMarkdownLink", err, "warn");
      });
    }
    return false;
  }, []);

  const sanitizedSvg = useMemo(
    () => (kind === "svg" && file && viewMode === "preview" ? sanitizeSvgMarkup(file.content) : null),
    [kind, file, viewMode],
  );

  const svgHtml = useMemo(
    () =>
      sanitizedSvg && sanitizedSvg.ok
        ? buildSvgPreviewHtml(sanitizedSvg.svg, svgBackdrop)
        : null,
    [sanitizedSvg, svgBackdrop],
  );

  const rawData = useMemo(
    () => (file && viewMode === "raw" ? formatRawCodeLines(file.content) : null),
    [file, viewMode],
  );

  const rawCodeMinWidth = useMemo(() => {
    if (!file || viewMode !== "raw" || wrapRaw) {
      return 0;
    }
    return computeMonospaceBlockMinWidth(file.content, 7.2);
  }, [file, viewMode, wrapRaw]);

  const modeLabel =
    viewMode === "raw"
      ? "RAW"
      : kind === "markdown"
        ? "MARKDOWN PREVIEW"
        : "SVG PREVIEW";

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: topInset + 4,
            borderBottomColor: palette.borderSubtle,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to project files"
          hitSlop={6}
          onPress={onBack}
          style={({ pressed }) => [
            styles.hdrBtn,
            {
              borderColor: pressed ? palette.borderDefault : palette.borderSubtle,
              backgroundColor: pressed ? palette.card : palette.well,
            },
          ]}
        >
          <Ionicons name="arrow-back" size={18} color={palette.textPrimary} />
        </Pressable>

        <View style={styles.titleBlock}>
          <Text
            style={[styles.fileTitle, { color: palette.textPrimary }]}
            numberOfLines={1}
          >
            {fileName}
          </Text>
          <View style={styles.subtitleRow}>
            {parentDir ? (
              <Text
                style={[styles.parentPath, { color: palette.textMuted }]}
                numberOfLines={1}
              >
                {parentDir}
              </Text>
            ) : null}
            {file ? (
              <Text style={[styles.sizeText, { color: palette.textSecondary }]}>
                {formatFileByteSize(file.size_bytes)}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reload file"
            hitSlop={6}
            onPress={() => setReloadTick((n) => n + 1)}
            style={({ pressed }) => [
              styles.hdrBtn,
              {
                borderColor: pressed ? palette.borderDefault : palette.borderSubtle,
                backgroundColor: pressed ? palette.card : palette.well,
              },
            ]}
          >
            <Ionicons name="refresh" size={16} color={palette.textPrimary} />
          </Pressable>
          {file ? (
            <CopyButton
              text={file.content}
              showLabel={false}
              iconSize={16}
              uiTheme={uiTheme}
              accessibilityLabel="Copy file content"
              style={[
                styles.hdrBtn,
                {
                  backgroundColor: palette.well,
                  borderColor: palette.borderSubtle,
                },
              ]}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={
              isSelected
                ? `Remove ${fileName} from prompt mentions`
                : `Select ${fileName} for prompt mentions`
            }
            hitSlop={6}
            onPress={() => onToggleSelect(filePath)}
            style={({ pressed }) => [
              styles.hdrBtn,
              {
                borderColor: isSelected
                  ? palette.borderAccent
                  : pressed
                    ? palette.borderDefault
                    : palette.borderSubtle,
                backgroundColor: isSelected
                  ? palette.card
                  : pressed
                    ? palette.card
                    : palette.well,
              },
            ]}
          >
            <Ionicons
              name={isSelected ? "checkmark-circle" : "at-outline"}
              size={17}
              color={isSelected ? palette.accentText : palette.textPrimary}
            />
          </Pressable>
          {canToggle && file ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                viewMode === "preview" ? "Switch to raw source" : "Switch to preview"
              }
              hitSlop={6}
              onPress={() => setViewMode((cur) => (cur === "preview" ? "raw" : "preview"))}
              style={({ pressed }) => [
                styles.hdrBtn,
                {
                  borderColor:
                    viewMode === "raw"
                      ? palette.borderAccent
                      : pressed
                        ? palette.borderDefault
                        : palette.borderSubtle,
                  backgroundColor:
                    viewMode === "raw" || pressed ? palette.card : palette.well,
                },
              ]}
            >
              <Ionicons
                name={viewMode === "preview" ? "code-slash-outline" : "eye-outline"}
                size={16}
                color={viewMode === "raw" ? palette.accentText : palette.textPrimary}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      {file ? (
        <View
          style={[
            styles.metaStrip,
            {
              backgroundColor: palette.well,
              borderBottomColor: palette.borderSubtle,
            },
          ]}
        >
          <View style={styles.metaLeft}>
            <Text style={[styles.modeTag, { color: palette.textMuted }]}>{modeLabel}</Text>
            <Text style={[styles.readOnlyTag, { color: palette.textSecondary, borderColor: palette.borderSubtle }]}>
              READ-ONLY
            </Text>
          </View>

          <View style={styles.metaRight}>
            {kind === "svg" && viewMode === "preview" ? (
              <>
                {sanitizedSvg?.ok && sanitizedSvg.dimensions.label ? (
                  <Text style={[styles.chipText, { color: palette.textSecondary }]}>
                    {sanitizedSvg.dimensions.label}
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Switch SVG backdrop (current: ${getSvgBackdropLabel(svgBackdrop)})`}
                  hitSlop={6}
                  onPress={() => setSvgBackdrop((cur) => cycleSvgBackdrop(cur))}
                  style={({ pressed }) => [
                    styles.metaBtn,
                    {
                      borderColor: pressed ? palette.borderStrong : palette.borderDefault,
                      backgroundColor: pressed ? palette.card : palette.elevated,
                    },
                  ]}
                >
                  <Ionicons name="contrast-outline" size={13} color={palette.accentText} />
                  <Text style={[styles.metaBtnText, { color: palette.textPrimary }]}>
                    {getSvgBackdropLabel(svgBackdrop)}
                  </Text>
                </Pressable>
              </>
            ) : null}
            {viewMode === "raw" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={wrapRaw ? "Disable line wrapping" : "Enable line wrapping"}
                hitSlop={6}
                onPress={() => setWrapRaw((cur) => !cur)}
                style={({ pressed }) => [
                  styles.metaBtn,
                  {
                    borderColor: wrapRaw
                      ? palette.borderAccent
                      : pressed
                        ? palette.borderStrong
                        : palette.borderDefault,
                    backgroundColor: wrapRaw || pressed ? palette.card : palette.elevated,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.metaBtnText,
                    { color: wrapRaw ? palette.accentText : palette.textPrimary },
                  ]}
                >
                  {wrapRaw ? "WRAP" : "NO WRAP"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={styles.body}>
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color={palette.accent} />
            <Text style={[styles.centerText, { color: palette.textSecondary }]}>
              Loading file...
            </Text>
          </View>
        ) : error ? (
          <View style={styles.centerBox}>
            <View
              style={[
                styles.errorCard,
                {
                  backgroundColor: palette.dangerMuted,
                  borderColor: palette.dangerBorder,
                },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={24} color={palette.dangerText} />
              <Text style={[styles.errorTitle, { color: palette.dangerText }]}>
                Cannot open file
              </Text>
              <Text style={[styles.errorDetail, { color: palette.textPrimary }]}>
                {error}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading file"
                onPress={() => setReloadTick((n) => n + 1)}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: pressed ? palette.card : palette.well,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <Ionicons name="refresh" size={14} color={palette.textPrimary} />
                <Text style={[styles.actionPillText, { color: palette.textPrimary }]}>
                  Retry
                </Text>
              </Pressable>
            </View>
          </View>
        ) : !file ? null : kind === "markdown" && viewMode === "preview" ? (
          WebViewComponent && markdownHtml ? (
            <View style={styles.svgWrap}>
              <WebViewComponent
                source={{ html: markdownHtml }}
                originWhitelist={["about:blank", "data:*", "https://*", "http://*"]}
                javaScriptEnabled={false}
                domStorageEnabled={false}
                scalesPageToFit={false}
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator
                onShouldStartLoadWithRequest={handleMarkdownNavigation}
                style={styles.webView}
              />
            </View>
          ) : (
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={[
                styles.markdownContent,
                { paddingBottom: Math.max(24, bottomInset + 16) },
              ]}
            >
              <MarkdownBlocks
                blocks={parsedBlocks}
                uiTheme={uiTheme}
                projectFiles={projectFiles}
              />
            </ScrollView>
          )
        ) : kind === "svg" && viewMode === "preview" ? (
          sanitizedSvg && !sanitizedSvg.ok ? (
            <View style={styles.centerBox}>
              <View
                style={[
                  styles.errorCard,
                  {
                    backgroundColor: palette.warningMuted,
                    borderColor: palette.warning,
                  },
                ]}
              >
                <Ionicons name="warning-outline" size={24} color={palette.warningText} />
                <Text style={[styles.errorTitle, { color: palette.warningText }]}>
                  Invalid SVG
                </Text>
                <Text style={[styles.errorDetail, { color: palette.textPrimary }]}>
                  {sanitizedSvg.error}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View raw SVG source"
                  onPress={() => setViewMode("raw")}
                  style={({ pressed }) => [
                    styles.actionPill,
                    {
                      backgroundColor: pressed ? palette.card : palette.well,
                      borderColor: palette.borderDefault,
                    },
                  ]}
                >
                  <Ionicons name="code-slash-outline" size={14} color={palette.textPrimary} />
                  <Text style={[styles.actionPillText, { color: palette.textPrimary }]}>
                    View Raw
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : !WebViewComponent || !svgHtml ? (
            <View style={styles.centerBox}>
              <View
                style={[
                  styles.errorCard,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderDefault,
                  },
                ]}
              >
                <Ionicons name="image-outline" size={24} color={palette.textSecondary} />
                <Text style={[styles.errorTitle, { color: palette.textPrimary }]}>
                  SVG preview unavailable
                </Text>
                <Text style={[styles.errorDetail, { color: palette.textSecondary }]}>
                  This build does not include the native WebView component.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View raw SVG source"
                  onPress={() => setViewMode("raw")}
                  style={({ pressed }) => [
                    styles.actionPill,
                    {
                      backgroundColor: pressed ? palette.card : palette.elevated,
                      borderColor: palette.borderDefault,
                    },
                  ]}
                >
                  <Text style={[styles.actionPillText, { color: palette.textPrimary }]}>
                    View Raw
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={[styles.svgWrap, { paddingBottom: Math.max(8, bottomInset) }]}>
              <WebViewComponent
                source={{ html: svgHtml }}
                originWhitelist={["about:blank", "data:*"]}
                javaScriptEnabled={false}
                domStorageEnabled={false}
                scalesPageToFit
                builtInZoomControls
                displayZoomControls={false}
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator={false}
                style={styles.webView}
              />
            </View>
          )
        ) : rawData ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{ paddingBottom: Math.max(24, bottomInset + 16) }}
          >
            {wrapRaw ? (
              <View style={styles.rawWrappedList}>
                {rawData.lines.map((line, idx) => (
                  <View key={idx} style={styles.rawLineRow}>
                    <Text
                      style={[
                        styles.lineNumber,
                        {
                          width: rawData.gutterDigits * 9 + 14,
                          color: palette.textMuted,
                          borderRightColor: palette.borderSubtle,
                        },
                      ]}
                    >
                      {idx + 1}
                    </Text>
                    <Text
                      selectable
                      style={[styles.rawLineTextWrapped, { color: palette.textPrimary }]}
                    >
                      {line.length > 0 ? line : " "}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <ScrollView
                horizontal
                nestedScrollEnabled
                showsHorizontalScrollIndicator
                style={styles.scroll}
              >
                <View style={[styles.rawNoWrapBlock, { minWidth: rawCodeMinWidth }]}>
                  <View
                    style={[
                      styles.gutterColumn,
                      {
                        width: rawData.gutterDigits * 9 + 14,
                        backgroundColor: palette.well,
                        borderRightColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <Text style={[styles.rawCodeText, { color: palette.textMuted }]}>
                      {rawData.lines.map((_, idx) => String(idx + 1)).join("\n")}
                    </Text>
                  </View>
                  <Text
                    selectable
                    style={[
                      styles.rawCodeText,
                      styles.rawCodeContent,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {rawData.lines.join("\n")}
                  </Text>
                </View>
              </ScrollView>
            )}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    minHeight: 54,
    paddingBottom: 6,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  fileTitle: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 13,
  },
  subtitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
  },
  parentPath: {
    flexShrink: 1,
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 10,
  },
  sizeText: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 10,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  hdrBtn: {
    width: 36,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  metaStrip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metaLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metaRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modeTag: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 10,
    letterSpacing: 0.7,
  },
  readOnlyTag: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 9,
    letterSpacing: 0.5,
    borderWidth: 1,
    borderRadius: 2,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  chipText: {
    fontFamily: HOME_FONTS.monoSemiBold,
    fontSize: 10,
    fontVariant: ["tabular-nums"],
  },
  metaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  metaBtnText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 10,
    letterSpacing: 0.4,
  },
  body: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  markdownContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
  },
  svgWrap: {
    flex: 1,
  },
  webView: {
    flex: 1,
    backgroundColor: "transparent",
  },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  centerText: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 13,
  },
  errorCard: {
    width: "100%",
    maxWidth: 340,
    borderWidth: 1,
    borderRadius: 6,
    padding: 18,
    alignItems: "center",
    gap: 8,
  },
  errorTitle: {
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 15,
  },
  errorDetail: {
    fontFamily: HOME_FONTS.sansRegular,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  actionPill: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  actionPillText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
  },
  rawNoWrapBlock: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  gutterColumn: {
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRightWidth: 1,
    alignItems: "flex-end",
  },
  rawCodeText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 19,
  },
  rawCodeContent: {
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  rawWrappedList: {
    paddingVertical: 10,
  },
  rawLineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  lineNumber: {
    paddingRight: 8,
    paddingLeft: 4,
    borderRightWidth: 1,
    textAlign: "right",
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 11,
    lineHeight: 19,
    fontVariant: ["tabular-nums"],
  },
  rawLineTextWrapped: {
    flex: 1,
    paddingHorizontal: 10,
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 19,
  },
});
