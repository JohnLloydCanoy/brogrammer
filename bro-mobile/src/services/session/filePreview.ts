import type { ProjectFilesUpdatedMessage } from "../../types/protocol";

export type FilePreviewKind = "markdown" | "svg" | "text";
export type FileViewMode = "preview" | "raw";
export type SvgBackdrop = "dark" | "light" | "checkerboard";

export interface SvgDimensions {
  viewBox?: string;
  width?: string;
  height?: string;
  label?: string;
}

export type SanitizedSvgResult =
  | { ok: true; svg: string; dimensions: SvgDimensions }
  | { ok: false; error: string };

const DANGEROUS_TAG_BLOCKS_RE =
  /<\s*(script|iframe|object|embed|foreignObject|applet)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_SELF_CLOSING_RE =
  /<\s*(script|iframe|object|embed|foreignObject|applet)\b[^>]*\/?\s*>/gi;
const EVENT_HANDLER_ATTR_RE =
  /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const DANGEROUS_URI_ATTR_RE =
  /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^']*'|(?:javascript|vbscript|data\s*:\s*text\/html):[^\s>]+)/gi;
const STYLE_BLOCK_RE = /<\s*style\b([^>]*)>([\s\S]*?)<\s*\/\s*style\s*>/gi;
const STYLE_IMPORT_RE = /@import\b[^;]*;?/gi;
const STYLE_EXPRESSION_RE = /expression\s*\([^)]*\)/gi;
const STYLE_EXTERNAL_URL_RE = /url\s*\(\s*['"]?(?:https?:|\/\/|javascript:|vbscript:)[^)]*\)/gi;
const XML_PROLOG_RE = /^\s*<\?xml\b[^>]*\?>\s*/i;
const DOCTYPE_RE = /<!DOCTYPE\b[^>]*>\s*/gi;
const SVG_OPEN_TAG_RE = /<svg\b([^>]*)>/i;
const SVG_CLOSE_TAG_RE = /<\/svg\s*>/i;

function getFileExtension(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

export function detectFilePreviewKind(filePath: string, mimeType?: string): FilePreviewKind {
  const ext = getFileExtension(filePath);
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (ext === ".md" || ext === ".markdown" || mime === "text/markdown") {
    return "markdown";
  }
  if (ext === ".svg" || mime === "image/svg+xml") {
    return "svg";
  }
  return "text";
}

export function getDefaultFileViewMode(kind: FilePreviewKind): FileViewMode {
  return kind === "text" ? "raw" : "preview";
}

export function canToggleFilePreview(kind: FilePreviewKind): boolean {
  return kind === "markdown" || kind === "svg";
}

export function cycleSvgBackdrop(current: SvgBackdrop): SvgBackdrop {
  if (current === "dark") {
    return "light";
  }
  if (current === "light") {
    return "checkerboard";
  }
  return "dark";
}

export function getSvgBackdropLabel(backdrop: SvgBackdrop): string {
  if (backdrop === "dark") {
    return "Dark";
  }
  if (backdrop === "light") {
    return "Light";
  }
  return "Grid";
}

export function formatFileByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractAttrValue(attrs: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = attrs.match(re);
  const value = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
  return value || undefined;
}

function formatNumericDimension(raw: string): string {
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num)) {
    return raw;
  }
  return Number.isInteger(num) ? String(num) : String(Math.round(num * 10) / 10);
}

export function parseSvgDimensions(svg: string): SvgDimensions {
  const match = svg.match(SVG_OPEN_TAG_RE);
  if (!match) {
    return {};
  }
  const attrs = match[1] ?? "";
  const viewBox = extractAttrValue(attrs, "viewBox");
  const width = extractAttrValue(attrs, "width");
  const height = extractAttrValue(attrs, "height");

  let label: string | undefined;
  if (width && height) {
    label = `${width} × ${height}`;
  } else if (viewBox) {
    const parts = viewBox.split(/[\s,]+/).filter(Boolean);
    if (parts.length === 4) {
      label = `${formatNumericDimension(parts[2])} × ${formatNumericDimension(parts[3])}`;
    }
  }
  return {
    ...(viewBox ? { viewBox } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(label ? { label } : {}),
  };
}

function sanitizeStyleBlocks(markup: string): string {
  return markup.replace(STYLE_BLOCK_RE, (_full, attrs: string, css: string) => {
    const cleaned = css
      .replace(STYLE_IMPORT_RE, "")
      .replace(STYLE_EXPRESSION_RE, "")
      .replace(STYLE_EXTERNAL_URL_RE, "none");
    return `<style${attrs}>${cleaned}</style>`;
  });
}

export function sanitizeSvgMarkup(rawSvg: string): SanitizedSvgResult {
  if (!rawSvg || !rawSvg.trim()) {
    return { ok: false, error: "SVG file is empty." };
  }

  let cleaned = rawSvg
    .replace(XML_PROLOG_RE, "")
    .replace(DOCTYPE_RE, "")
    .trim();

  const openMatch = cleaned.match(SVG_OPEN_TAG_RE);
  if (!openMatch) {
    return { ok: false, error: "Missing <svg> root element." };
  }

  const isSelfClosingRoot = /\/\s*>$/.test(openMatch[0]);
  if (!isSelfClosingRoot && !SVG_CLOSE_TAG_RE.test(cleaned)) {
    return { ok: false, error: "Malformed SVG: missing closing </svg> tag." };
  }

  // Strip dangerous elements, inline handlers, javascript/data-html URIs, and external CSS.
  cleaned = cleaned
    .replace(DANGEROUS_TAG_BLOCKS_RE, "")
    .replace(DANGEROUS_SELF_CLOSING_RE, "")
    .replace(EVENT_HANDLER_ATTR_RE, "")
    .replace(DANGEROUS_URI_ATTR_RE, "");
  cleaned = sanitizeStyleBlocks(cleaned).trim();

  const finalMatch = cleaned.match(SVG_OPEN_TAG_RE);
  if (!finalMatch) {
    return { ok: false, error: "SVG root element was removed during sanitization." };
  }

  const svgStart = cleaned.search(SVG_OPEN_TAG_RE);
  if (svgStart > 0) {
    cleaned = cleaned.slice(svgStart);
  }

  const dimensions = parseSvgDimensions(cleaned);
  return { ok: true, svg: cleaned, dimensions };
}

function resolveBackdropCss(backdrop: SvgBackdrop): string {
  if (backdrop === "light") {
    return "background-color: #f8fafc;";
  }
  if (backdrop === "checkerboard") {
    return [
      "background-color: #eef1f6;",
      "background-image:",
      "  linear-gradient(45deg, #d4d8e0 25%, transparent 25%),",
      "  linear-gradient(-45deg, #d4d8e0 25%, transparent 25%),",
      "  linear-gradient(45deg, transparent 75%, #d4d8e0 75%),",
      "  linear-gradient(-45deg, transparent 75%, #d4d8e0 75%);",
      "background-size: 20px 20px;",
      "background-position: 0 0, 0 10px, 10px -10px, -10px 0;",
    ].join("\n");
  }
  return "background-color: #0f1115;";
}

export function buildSvgPreviewHtml(sanitizedSvg: string, backdrop: SvgBackdrop): string {
  const dims = parseSvgDimensions(sanitizedSvg);
  const viewBoxOnly = Boolean(dims.viewBox && !dims.width && !dims.height);
  const svgSizingRule = viewBoxOnly
    ? "width: 100%; height: auto; max-width: 100%; max-height: 100%;"
    : "max-width: 100%; max-height: 100%; width: auto; height: auto;";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;" />
<meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=8,user-scalable=yes" />
<style>
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  ${resolveBackdropCss(backdrop)}
}
.stage {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.stage > svg {
  display: block;
  ${svgSizingRule}
}
</style>
</head>
<body>
<div class="stage">${sanitizedSvg}</div>
</body>
</html>`;
}

export function formatRawCodeLines(content: string): {
  lines: string[];
  gutterDigits: number;
  maxLineLength: number;
} {
  const normalized = content.replace(/\r\n?/g, "\n");
  const lines = normalized.length === 0 ? [""] : normalized.split("\n");
  let maxLineLength = 0;
  for (const line of lines) {
    if (line.length > maxLineLength) {
      maxLineLength = line.length;
    }
  }
  return {
    lines,
    gutterDigits: Math.max(2, String(lines.length).length),
    maxLineLength,
  };
}

export function splitParentAndFileName(filePath: string): {
  fileName: string;
  parentDir: string;
} {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  if (idx < 0) {
    return { fileName: normalized, parentDir: "" };
  }
  return {
    fileName: normalized.slice(idx + 1),
    parentDir: normalized.slice(0, idx),
  };
}

export function normalizePreviewRelativePath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/^\/+/, "");
}

export function shouldReloadPreviewForProjectUpdate(
  filePath: string,
  update: ProjectFilesUpdatedMessage | null,
  extraWatchedPaths: readonly string[] = [],
): boolean {
  if (!update) {
    return false;
  }
  if (update.changed_count > update.changed_paths.length) {
    return true;
  }
  const targets = new Set<string>();
  const primary = normalizePreviewRelativePath(filePath);
  if (primary) {
    targets.add(primary);
  }
  for (const extra of extraWatchedPaths) {
    const clean = normalizePreviewRelativePath(extra);
    if (clean) {
      targets.add(clean);
    }
  }
  if (targets.size === 0) {
    return false;
  }
  return update.changed_paths.some((changed) => targets.has(normalizePreviewRelativePath(changed)));
}
