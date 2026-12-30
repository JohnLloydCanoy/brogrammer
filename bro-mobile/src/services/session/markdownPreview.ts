import { Buffer } from "buffer";
import type { HomeThemePalette } from "../../constants/homeThemes";
import type { FileContentResponse } from "../../types/protocol";
import {
  detectFilePreviewKind,
  sanitizeSvgMarkup,
  splitParentAndFileName,
} from "./filePreview";

export const MAX_EMBEDDED_MD_ASSETS = 24;

const ALLOWED_RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/x-icon",
]);

const ALLOWED_TAGS = new Set([
  "p", "div", "span", "center", "br", "hr",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "strong", "b", "em", "i", "u", "s", "del", "ins",
  "sub", "sup", "kbd", "code", "pre", "blockquote",
  "ul", "ol", "li",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
  "a", "img", "picture", "source",
  "details", "summary", "figure", "figcaption",
  "dl", "dt", "dd",
]);

const VOID_TAGS = new Set(["br", "hr", "img", "source", "col"]);

const BLOCK_HTML_TAGS = new Set([
  "p", "div", "center", "table", "details", "picture", "figure", "blockquote",
  "ul", "ol", "dl", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "pre",
  "thead", "tbody", "tfoot", "tr", "th", "td", "summary", "caption", "colgroup", "col",
  "figcaption", "dt", "dd",
]);

const DANGEROUS_TAGS = new Set([
  "script", "style", "iframe", "object", "embed", "applet",
  "form", "input", "button", "textarea", "select",
  "svg", "math", "template", "noscript", "link", "meta", "base",
]);

const ALLOWED_ATTRS = new Set([
  "align", "width", "height", "alt", "title", "src", "srcset", "media",
  "href", "colspan", "rowspan", "valign", "open", "start", "type",
]);

const BOOLEAN_ATTRS = new Set(["open"]);

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;
const SAFE_ENTITY_RE = /&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;
const ATX_HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/;
const HR_RE = /^ {0,3}(?:[-*_]\s*){3,}$/;
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/;
const CALLOUT_HEADER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;
const UL_ITEM_RE = /^ {0,3}[-*+]\s+(.*)$/;
const TASK_ITEM_RE = /^\[([ xX])\]\s+(.*)$/;
const OL_ITEM_RE = /^ {0,3}(\d+)\.\s+(.*)$/;
const HTML_BLOCK_START_RE = /^ {0,3}<\/?([A-Za-z][A-Za-z0-9-]*)(?:[\s/>]|$)/;
const ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const TAG_TOKEN_RE = /<\/?([A-Za-z][A-Za-z0-9-]*)((?:\s+[^<>]*?)?)\s*(\/?)>/g;

const DANGEROUS_BLOCK_RE = new RegExp(
  `<\\s*(${Array.from(DANGEROUS_TAGS).join("|")})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`,
  "gi",
);
const DANGEROUS_SINGLE_RE = new RegExp(
  `<\\s*\\/?(?:${Array.from(DANGEROUS_TAGS).join("|")})\\b[^>]*\\/?>`,
  "gi",
);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeHtmlTextPreservingEntities(text: string): string {
  return text
    .replace(SAFE_ENTITY_RE, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(value: string): string {
  return value
    .replace(SAFE_ENTITY_RE, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function decodeHtmlBasicEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function stripQueryAndHash(raw: string): string {
  return raw.split("#", 1)[0].split("?", 1)[0];
}

function safeDecodeUri(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Resolve a relative image/asset path against the current Markdown file's directory. */
export function resolveRelativeMarkdownAssetPath(
  mdFilePath: string,
  rawSrc: string,
): string | null {
  const trimmed = decodeHtmlBasicEntities(rawSrc.trim());
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    URL_SCHEME_RE.test(trimmed) ||
    WINDOWS_DRIVE_RE.test(trimmed)
  ) {
    return null;
  }

  const cleaned = safeDecodeUri(stripQueryAndHash(trimmed));
  if (!cleaned || cleaned.includes("\0")) {
    return null;
  }

  const { parentDir } = splitParentAndFileName(mdFilePath);
  const stack: string[] = parentDir
    ? parentDir.split(/[\\/]/).filter((seg) => seg.length > 0 && seg !== ".")
    : [];

  for (const segment of cleaned.split(/[\\/]/)) {
    if (!segment || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (stack.length === 0) {
        return null;
      }
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  return stack.length > 0 ? stack.join("/") : null;
}

function stripCodeForAssetScan(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let fenceChar = "";
  let fenceLen = 0;

  for (const line of lines) {
    const match = FENCE_OPEN_RE.exec(line);
    if (fenceChar) {
      if (match && match[1][0] === fenceChar && match[1].length >= fenceLen && !match[2].trim()) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    if (match) {
      fenceChar = match[1][0];
      fenceLen = match[1].length;
      continue;
    }
    out.push(line.replace(/`+[^`]*`+/g, ""));
  }
  return out.join("\n").replace(HTML_COMMENT_RE, "");
}

function extractSrcsetUrls(srcset: string): string[] {
  return srcset
    .split(",")
    .map((entry) => entry.trim().split(/\s+/, 1)[0] ?? "")
    .filter(Boolean);
}

/** Collect unique relative image/asset paths referenced by Markdown images or HTML tags. */
export function extractRelativeMarkdownImagePaths(
  markdown: string,
  mdFilePath: string,
): string[] {
  const scannable = stripCodeForAssetScan(markdown);
  const seen = new Set<string>();
  const results: string[] = [];

  const pushCandidate = (rawUrl: string) => {
    if (results.length >= MAX_EMBEDDED_MD_ASSETS) {
      return;
    }
    const resolved = resolveRelativeMarkdownAssetPath(mdFilePath, rawUrl);
    if (!resolved || seen.has(resolved)) {
      return;
    }
    seen.add(resolved);
    results.push(resolved);
  };

  // Markdown images: ![alt](url "title") or ![alt](<url with spaces>)
  const mdImgRe = /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g;
  let mdMatch: RegExpExecArray | null;
  while ((mdMatch = mdImgRe.exec(scannable)) !== null) {
    pushCandidate(mdMatch[1] ?? mdMatch[2] ?? "");
  }

  // HTML <img src="..."> and <source srcset="...">
  const htmlMediaRe = /<\s*(img|source)\b([^>]*?)>/gi;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = htmlMediaRe.exec(scannable)) !== null) {
    const attrs = tagMatch[2] ?? "";
    ATTR_RE.lastIndex = 0;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = ATTR_RE.exec(attrs)) !== null) {
      const name = attrMatch[1].toLowerCase();
      const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      if (name === "src") {
        pushCandidate(value);
      } else if (name === "srcset") {
        for (const candidate of extractSrcsetUrls(value)) {
          pushCandidate(candidate);
        }
      }
    }
  }

  return results;
}

/** Encode a fetched raster image or sanitized SVG file as a safe inline data URI. */
export function encodeAssetDataUri(file: FileContentResponse): string | null {
  const mime = (file.mime_type ?? "").split(";", 1)[0].trim().toLowerCase();
  if (file.encoding === "base64" && ALLOWED_RASTER_MIMES.has(mime)) {
    return file.content ? `data:${mime};base64,${file.content}` : null;
  }
  if (detectFilePreviewKind(file.path, file.mime_type) === "svg") {
    const sanitized = sanitizeSvgMarkup(file.content);
    if (!sanitized.ok) {
      return null;
    }
    const encoded = Buffer.from(sanitized.svg, "utf-8").toString("base64");
    return `data:image/svg+xml;base64,${encoded}`;
  }
  return null;
}

function sanitizeHref(rawHref: string): string | null {
  const trimmed = decodeHtmlBasicEntities(rawHref.trim());
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("#")) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("mailto:")) {
    return trimmed;
  }
  return null;
}

function sanitizeImageSrc(
  rawSrc: string,
  mdFilePath: string,
  assetDataUris?: Readonly<Record<string, string>>,
): string | null {
  const trimmed = decodeHtmlBasicEntities(rawSrc.trim());
  if (!trimmed) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("https://")) {
    return trimmed;
  }
  if (lower.startsWith("data:image/")) {
    // Reject data:text/html and any non-image data URIs.
    return /^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml|x-icon);base64,/i.test(trimmed)
      ? trimmed
      : null;
  }
  const resolved = resolveRelativeMarkdownAssetPath(mdFilePath, trimmed);
  if (resolved && assetDataUris && resolved in assetDataUris) {
    return assetDataUris[resolved];
  }
  return null;
}

function sanitizeSrcset(
  rawSrcset: string,
  mdFilePath: string,
  assetDataUris?: Readonly<Record<string, string>>,
): string | null {
  const parts: string[] = [];
  for (const entry of rawSrcset.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    const safeUrl = sanitizeImageSrc(tokens[0], mdFilePath, assetDataUris);
    if (safeUrl) {
      parts.push(tokens.length > 1 ? `${safeUrl} ${tokens.slice(1).join(" ")}` : safeUrl);
    }
  }
  return parts.length > 0 ? parts.join(", ") : null;
}

function sanitizeTagAttributes(
  tag: string,
  rawAttrs: string,
  mdFilePath: string,
  assetDataUris?: Readonly<Record<string, string>>,
): string {
  if (!rawAttrs) {
    return "";
  }
  const out: string[] = [];
  ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_RE.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    if (!ALLOWED_ATTRS.has(name) || name.startsWith("on") || name === "style") {
      continue;
    }
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";
    if (BOOLEAN_ATTRS.has(name)) {
      out.push(name);
      continue;
    }
    if (name === "href") {
      if (tag !== "a") continue;
      const safe = sanitizeHref(rawValue);
      if (safe) {
        out.push(`href="${escapeAttr(safe)}"`);
      }
      continue;
    }
    if (name === "src") {
      if (tag !== "img" && tag !== "source") continue;
      const safe = sanitizeImageSrc(rawValue, mdFilePath, assetDataUris);
      if (safe) {
        out.push(`src="${escapeAttr(safe)}"`);
      }
      continue;
    }
    if (name === "srcset") {
      if (tag !== "img" && tag !== "source") continue;
      const safe = sanitizeSrcset(rawValue, mdFilePath, assetDataUris);
      if (safe) {
        out.push(`srcset="${escapeAttr(safe)}"`);
      }
      continue;
    }
    out.push(`${name}="${escapeAttr(rawValue)}"`);
  }
  return out.length > 0 ? ` ${out.join(" ")}` : "";
}

function renderMarkdownInlineSegment(
  raw: string,
  mdFilePath: string,
  assetDataUris?: Readonly<Record<string, string>>,
): string {
  // Handle inline code, linked images, images, links, autolinks, bold, strike, italic in one pass.
  const tokenRe =
    /`([^`\n]+)`|\[!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)\]\(\s*(?:<([^>]+)>|([^\s)]+))\s*\)|!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)|\[([^\]]+)\]\(\s*(?:<([^>]+)>|([^\s)]+))\s*\)|<(https?:\/\/[^\s<>]+)>|\*\*([^*]+)\*\*|(?<![A-Za-z0-9_])__([^_]+)__(?![A-Za-z0-9_])|~~([^~]+)~~|\*([^*\n]+)\*|(?<![A-Za-z0-9_])_([^_\n]+)_(?![A-Za-z0-9_])/g;

  let out = "";
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtmlTextPreservingEntities(raw.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      out += `<code>${escapeHtml(match[1])}</code>`;
    } else if (match[2] !== undefined || match[3] !== undefined || match[4] !== undefined) {
      const alt = match[2] ?? "";
      const imgUrl = sanitizeImageSrc(match[3] ?? match[4] ?? "", mdFilePath, assetDataUris);
      const href = sanitizeHref(match[5] ?? match[6] ?? "");
      const imgHtml = imgUrl
        ? `<img src="${escapeAttr(imgUrl)}" alt="${escapeAttr(alt)}" />`
        : escapeHtmlTextPreservingEntities(alt);
      out += href ? `<a href="${escapeAttr(href)}">${imgHtml}</a>` : imgHtml;
    } else if (match[7] !== undefined) {
      const alt = match[7];
      const imgUrl = sanitizeImageSrc(match[8] ?? match[9] ?? "", mdFilePath, assetDataUris);
      out += imgUrl
        ? `<img src="${escapeAttr(imgUrl)}" alt="${escapeAttr(alt)}" />`
        : escapeHtmlTextPreservingEntities(alt);
    } else if (match[10] !== undefined) {
      const labelHtml = renderMarkdownInlineSegment(match[10], mdFilePath, assetDataUris);
      const href = sanitizeHref(match[11] ?? match[12] ?? "");
      out += href ? `<a href="${escapeAttr(href)}">${labelHtml}</a>` : labelHtml;
    } else if (match[13] !== undefined) {
      const href = sanitizeHref(match[13]);
      out += href
        ? `<a href="${escapeAttr(href)}">${escapeHtml(match[13])}</a>`
        : escapeHtml(match[13]);
    } else if (match[14] !== undefined || match[15] !== undefined) {
      out += `<strong>${escapeHtmlTextPreservingEntities(match[14] ?? match[15])}</strong>`;
    } else if (match[16] !== undefined) {
      out += `<del>${escapeHtmlTextPreservingEntities(match[16])}</del>`;
    } else if (match[17] !== undefined || match[18] !== undefined) {
      out += `<em>${escapeHtmlTextPreservingEntities(match[17] ?? match[18])}</em>`;
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < raw.length) {
    out += escapeHtmlTextPreservingEntities(raw.slice(lastIndex));
  }
  return out;
}

function sanitizeAndRenderMixedHtml(
  fragment: string,
  mdFilePath: string,
  assetDataUris?: Readonly<Record<string, string>>,
): string {
  const stripped = fragment
    .replace(HTML_COMMENT_RE, "")
    .replace(DANGEROUS_BLOCK_RE, "")
    .replace(DANGEROUS_SINGLE_RE, "");

  let out = "";
  let lastIndex = 0;
  let codeDepth = 0;
  let preDepth = 0;
  let tableWrapDepth = 0;

  const flushText = (chunk: string) => {
    if (!chunk) {
      return;
    }
    if (codeDepth > 0 || preDepth > 0) {
      out += escapeHtml(chunk);
    } else {
      out += renderMarkdownInlineSegment(chunk, mdFilePath, assetDataUris);
    }
  };

  TAG_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_TOKEN_RE.exec(stripped)) !== null) {
    flushText(stripped.slice(lastIndex, match.index));
    const full = match[0];
    const isClosing = full.startsWith("</");
    const tag = match[1].toLowerCase();
    const rawAttrs = match[2] ?? "";
    const isSelfClosing = Boolean(match[3]) || VOID_TAGS.has(tag);

    if (ALLOWED_TAGS.has(tag)) {
      if (isClosing) {
        if (tag === "code" && codeDepth > 0) codeDepth -= 1;
        if (tag === "pre" && preDepth > 0) preDepth -= 1;
        if (tag === "table" && tableWrapDepth > 0) {
          out += "</table></div>";
          tableWrapDepth -= 1;
        } else {
          out += `</${tag}>`;
        }
      } else {
        const attrs = sanitizeTagAttributes(tag, rawAttrs, mdFilePath, assetDataUris);
        if (tag === "table") {
          tableWrapDepth += 1;
          out += `<div class="table-wrap"><table${attrs}>`;
        } else if (isSelfClosing) {
          out += `<${tag}${attrs} />`;
        } else {
          if (tag === "code") codeDepth += 1;
          if (tag === "pre") preDepth += 1;
          out += `<${tag}${attrs}>`;
        }
      }
    }
    lastIndex = TAG_TOKEN_RE.lastIndex;
  }

  flushText(stripped.slice(lastIndex));
  while (tableWrapDepth > 0) {
    out += "</table></div>";
    tableWrapDepth -= 1;
  }
  return out;
}

function splitGfmTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function parseTableAlignments(separatorLine: string): Array<"left" | "center" | "right" | null> {
  return splitGfmTableRow(separatorLine).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(":");
    const right = t.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return null;
  });
}

function isBlockStart(lines: readonly string[], idx: number): boolean {
  const line = lines[idx];
  if (!line.trim()) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (ATX_HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (UL_ITEM_RE.test(line)) return true;
  if (OL_ITEM_RE.test(line)) return true;
  if (line.trimStart().startsWith("<!--")) return true;
  const htmlMatch = HTML_BLOCK_START_RE.exec(line);
  if (htmlMatch) {
    const tag = htmlMatch[1].toLowerCase();
    if (BLOCK_HTML_TAGS.has(tag) || DANGEROUS_TAGS.has(tag)) {
      return true;
    }
  }
  if (line.includes("|") && idx + 1 < lines.length && TABLE_SEP_RE.test(lines[idx + 1])) {
    return true;
  }
  return false;
}

function collectHtmlBlock(lines: readonly string[], startIdx: number): { html: string; nextIdx: number } {
  const firstMatch = HTML_BLOCK_START_RE.exec(lines[startIdx]);
  const rootTag = firstMatch ? firstMatch[1].toLowerCase() : "";
  const isVoidOrSingle = VOID_TAGS.has(rootTag) || /\/>\s*$/.test(lines[startIdx]);
  if (isVoidOrSingle || !rootTag) {
    return { html: lines[startIdx], nextIdx: startIdx + 1 };
  }

  let depth = 0;
  const chunk: string[] = [];
  let idx = startIdx;
  const tagScanRe = new RegExp(`<(\\/?)${rootTag}\\b[^>]*?(\\/?)>`, "gi");

  while (idx < lines.length) {
    const line = lines[idx];
    chunk.push(line);
    tagScanRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = tagScanRe.exec(line)) !== null) {
      if (m[1]) {
        depth -= 1;
      } else if (!m[2]) {
        depth += 1;
      }
    }
    idx += 1;
    if (depth <= 0) {
      break;
    }
  }
  return { html: chunk.join("\n"), nextIdx: idx };
}

/** Convert GitHub-Flavored Markdown + safe embedded HTML into sanitized HTML body markup. */
export function renderMarkdownToSafeHtml(
  markdown: string,
  mdFilePath: string,
  assetDataUris?: Readonly<Record<string, string>>,
): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 1. Fenced code block
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      const fenceChar = fence[1][0];
      const fenceLen = fence[1].length;
      const lang = fence[2].trim().split(/\s+/, 1)[0] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const closeMatch = FENCE_OPEN_RE.exec(lines[i]);
        if (
          closeMatch &&
          closeMatch[1][0] === fenceChar &&
          closeMatch[1].length >= fenceLen &&
          !closeMatch[2].trim()
        ) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const header = lang
        ? `<div class="code-lang">${escapeHtml(lang.toUpperCase())}</div>`
        : "";
      blocks.push(
        `<div class="code-block">${header}<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre></div>`,
      );
      continue;
    }

    // 2. HTML comment block
    if (line.trimStart().startsWith("<!--")) {
      while (i < lines.length && !lines[i].includes("-->")) {
        i += 1;
      }
      if (i < lines.length) i += 1;
      continue;
    }

    // 3. Raw HTML block
    const htmlMatch = HTML_BLOCK_START_RE.exec(line);
    if (htmlMatch) {
      const tag = htmlMatch[1].toLowerCase();
      if (BLOCK_HTML_TAGS.has(tag) || DANGEROUS_TAGS.has(tag)) {
        const collected = collectHtmlBlock(lines, i);
        i = collected.nextIdx;
        const sanitized = sanitizeAndRenderMixedHtml(collected.html, mdFilePath, assetDataUris);
        if (sanitized.trim()) {
          blocks.push(sanitized);
        }
        continue;
      }
    }

    // 4. ATX heading
    const heading = ATX_HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      blocks.push(
        `<h${level}>${sanitizeAndRenderMixedHtml(heading[2], mdFilePath, assetDataUris)}</h${level}>`,
      );
      i += 1;
      continue;
    }

    // 5. Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push("<hr />");
      i += 1;
      continue;
    }

    // 6. Blockquote / GitHub Callout
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const q = BLOCKQUOTE_RE.exec(lines[i]);
        if (!q) break;
        quoteLines.push(q[1]);
        i += 1;
      }
      const callout = CALLOUT_HEADER_RE.exec(quoteLines[0] ?? "");
      if (callout) {
        const variant = callout[1].toLowerCase();
        const bodyLines = callout[2] ? [callout[2], ...quoteLines.slice(1)] : quoteLines.slice(1);
        const bodyHtml = renderMarkdownToSafeHtml(bodyLines.join("\n"), mdFilePath, assetDataUris);
        blocks.push(
          `<div class="callout callout-${variant}"><div class="callout-label">${variant.toUpperCase()}</div>${bodyHtml}</div>`,
        );
      } else {
        const innerHtml = renderMarkdownToSafeHtml(quoteLines.join("\n"), mdFilePath, assetDataUris);
        blocks.push(`<blockquote>${innerHtml}</blockquote>`);
      }
      continue;
    }

    // 7. GFM pipe table
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      const headers = splitGfmTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        bodyRows.push(splitGfmTableRow(lines[i]));
        i += 1;
      }
      const theadCells = headers
        .map((cell, colIdx) => {
          const align = alignments[colIdx] ? ` align="${alignments[colIdx]}"` : "";
          return `<th${align}>${sanitizeAndRenderMixedHtml(cell, mdFilePath, assetDataUris)}</th>`;
        })
        .join("");
      const tbodyRows = bodyRows
        .map((row) => {
          const cells = headers
            .map((_, colIdx) => {
              const align = alignments[colIdx] ? ` align="${alignments[colIdx]}"` : "";
              return `<td${align}>${sanitizeAndRenderMixedHtml(row[colIdx] ?? "", mdFilePath, assetDataUris)}</td>`;
            })
            .join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      blocks.push(
        `<div class="table-wrap"><table><thead><tr>${theadCells}</tr></thead><tbody>${tbodyRows}</tbody></table></div>`,
      );
      continue;
    }

    // 8. Unordered / Task list
    if (UL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const ul = UL_ITEM_RE.exec(lines[i]);
        if (!ul) break;
        const task = TASK_ITEM_RE.exec(ul[1]);
        if (task) {
          const checked = task[1].toLowerCase() === "x";
          const marker = checked ? "[x]" : "[ ]";
          items.push(
            `<li class="task-item"><span class="task-box">${marker}</span>${sanitizeAndRenderMixedHtml(task[2], mdFilePath, assetDataUris)}</li>`,
          );
        } else {
          items.push(`<li>${sanitizeAndRenderMixedHtml(ul[1], mdFilePath, assetDataUris)}</li>`);
        }
        i += 1;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // 9. Ordered list
    if (OL_ITEM_RE.test(line)) {
      const firstOl = OL_ITEM_RE.exec(line)!;
      const startNum = Number.parseInt(firstOl[1], 10);
      const items: string[] = [];
      while (i < lines.length) {
        const ol = OL_ITEM_RE.exec(lines[i]);
        if (!ol) break;
        items.push(`<li>${sanitizeAndRenderMixedHtml(ol[2], mdFilePath, assetDataUris)}</li>`);
        i += 1;
      }
      const startAttr = startNum !== 1 && Number.isFinite(startNum) ? ` start="${startNum}"` : "";
      blocks.push(`<ol${startAttr}>${items.join("")}</ol>`);
      continue;
    }

    // 10. Paragraph (allow inline HTML such as <a>, <img>, <br>, <b>, etc.)
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      `<p>${sanitizeAndRenderMixedHtml(paraLines.join("\n"), mdFilePath, assetDataUris)}</p>`,
    );
  }

  return blocks.join("\n");
}

/** Build a complete CSP-locked, themed HTML document for Markdown WebView preview. */
export function buildMarkdownPreviewHtml(params: {
  markdown: string;
  mdFilePath: string;
  palette: HomeThemePalette;
  assetDataUris?: Readonly<Record<string, string>>;
  allowRemoteImages: boolean;
  bottomPaddingPx?: number;
}): string {
  const {
    markdown,
    mdFilePath,
    palette,
    assetDataUris,
    allowRemoteImages,
    bottomPaddingPx = 24,
  } = params;
  const imgSrcPolicy = allowRemoteImages ? "data: https:" : "data:";
  const bodyHtml = renderMarkdownToSafeHtml(markdown, mdFilePath, assetDataUris);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${imgSrcPolicy};" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=4,user-scalable=yes" />
<style>
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background-color: ${palette.canvas};
  color: ${palette.textSecondary};
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 14px;
  line-height: 1.55;
  -webkit-text-size-adjust: 100%;
  word-wrap: break-word;
  overflow-wrap: break-word;
}
main {
  padding: 14px 14px ${Math.max(24, Math.round(bottomPaddingPx))}px;
}
h1, h2, h3, h4, h5, h6 {
  color: ${palette.textPrimary};
  font-weight: 700;
  line-height: 1.3;
  margin: 16px 0 8px;
}
h1 { font-size: 21px; padding-bottom: 6px; border-bottom: 1px solid ${palette.borderSubtle}; margin-top: 4px; }
h2 { font-size: 17px; padding-bottom: 4px; border-bottom: 1px solid ${palette.borderSubtle}; }
h3 { font-size: 15px; }
h4 { font-size: 14px; }
h5, h6 { font-size: 13px; color: ${palette.textMuted}; }
p, ul, ol, dl, blockquote, figure, details {
  margin: 8px 0;
}
ul, ol {
  padding-left: 22px;
}
li { margin: 4px 0; }
li.task-item { list-style: none; margin-left: -18px; }
.task-box {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: ${palette.accentText};
  margin-right: 6px;
}
a {
  color: ${palette.infoText};
  text-decoration: none;
}
a:active { opacity: 0.72; }
strong, b { color: ${palette.textPrimary}; font-weight: 700; }
hr {
  border: 0;
  border-top: 1px solid ${palette.borderSubtle};
  margin: 16px 0;
}
img {
  max-width: 100%;
  height: auto;
  border-radius: 3px;
}
a img, p[align="center"] img, div[align="center"] img, center img {
  display: inline-block;
  vertical-align: middle;
  margin: 2px 3px;
}
p[align="center"], div[align="center"] {
  text-align: center;
}
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  background-color: ${palette.well};
  color: ${palette.accentText};
  padding: 1px 5px;
  border-radius: 3px;
}
kbd {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  background-color: ${palette.card};
  color: ${palette.textPrimary};
  border: 1px solid ${palette.borderDefault};
  border-radius: 3px;
  padding: 1px 5px;
}
.code-block {
  background-color: ${palette.well};
  border: 1px solid ${palette.borderSubtle};
  border-radius: 4px;
  margin: 10px 0;
  overflow: hidden;
}
.code-lang {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.6px;
  color: ${palette.textMuted};
  padding: 6px 10px 0;
}
pre {
  margin: 0;
  padding: 10px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
pre code {
  background: transparent;
  color: ${palette.textPrimary};
  padding: 0;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre;
}
.table-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  margin: 10px 0;
}
table {
  border-collapse: collapse;
  min-width: 100%;
  background-color: ${palette.well};
  border: 1px solid ${palette.borderDefault};
  font-size: 12.5px;
}
th, td {
  border: 1px solid ${palette.borderSubtle};
  padding: 7px 10px;
  vertical-align: top;
}
th {
  background-color: ${palette.card};
  color: ${palette.textPrimary};
  font-weight: 700;
}
blockquote {
  margin: 10px 0;
  padding: 6px 12px;
  border: 1px solid ${palette.borderDefault};
  background-color: ${palette.well};
  color: ${palette.textSecondary};
  border-radius: 4px;
}
.callout {
  margin: 10px 0;
  padding: 10px 12px;
  border: 1px solid ${palette.borderDefault};
  border-radius: 4px;
  background-color: ${palette.well};
}
.callout-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.6px;
  margin-bottom: 4px;
}
.callout-note { border-color: ${palette.info}; background-color: ${palette.infoMuted}; }
.callout-note .callout-label { color: ${palette.infoText}; }
.callout-tip { border-color: ${palette.success}; background-color: ${palette.successMuted}; }
.callout-tip .callout-label { color: ${palette.successText}; }
.callout-important { border-color: ${palette.borderAccent}; background-color: ${palette.elevated}; }
.callout-important .callout-label { color: ${palette.accentText}; }
.callout-warning { border-color: ${palette.warning}; background-color: ${palette.warningMuted}; }
.callout-warning .callout-label { color: ${palette.warningText}; }
.callout-caution { border-color: ${palette.dangerBorder}; background-color: ${palette.dangerMuted}; }
.callout-caution .callout-label { color: ${palette.dangerText}; }
details {
  border: 1px solid ${palette.borderSubtle};
  border-radius: 4px;
  padding: 8px 10px;
  background-color: ${palette.well};
}
summary {
  color: ${palette.textPrimary};
  font-weight: 600;
  cursor: pointer;
}
</style>
</head>
<body>
<main>${bodyHtml}</main>
</body>
</html>`;
}
