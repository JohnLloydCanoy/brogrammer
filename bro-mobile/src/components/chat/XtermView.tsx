import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ComponentType, type ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { XTERM_CSS, XTERM_FIT_JS, XTERM_JS } from "../../assets/xtermAssets";
import {
  QUICK_KEYS,
  TERMINAL_AUTO_REPLY_RE,
  TERMINAL_REPLAY_REPLY_RE,
  isSuppressedTerminalReply,
  type TerminalBufferListener,
  type TerminalBufferSnapshot,
} from "../../services/session/terminalTabs";
import {
  TERMINAL_URL_CHAR_END_RE,
  TERMINAL_URL_CHAR_START_RE,
  TERMINAL_URL_EDGE_TRIM_RE,
  TERMINAL_URL_MATCH_RE,
  TERMINAL_URL_OPEN_END_RE,
  TERMINAL_URL_PROMPT_START_RE,
  TERMINAL_URL_SCHEME_START_RE,
  TERMINAL_URL_TRAILING_PUNCT_RE,
  URL_SCAN_WINDOW_ROWS,
  URL_TAP_COL_MARGIN,
  normalizeTerminalUrl,
} from "../../services/session/terminalUrls";
import {
  TERMINAL_MIN_CONTAINER_DELTA_PX,
  TERMINAL_RESIZE_DEBOUNCE_MS,
  resolveWebViewSyncAction,
  shouldForwardTerminalResize,
  type WebViewSyncState,
} from "../../services/session/terminalChatView";
import {
  ALPHA_ROW_RE,
  BULLET_ROW_RE,
  CURSOR_NUMBERED_ROW_RE,
  CURSOR_ROW_RE,
  DIVIDER_LINE_RE,
  MENU_FOOTER_RE,
  NUMBERED_ROW_RE,
  OVERFLOW_ROW_RE,
  TAB_COMPLETE_HINT_RE,
} from "../../services/session/terminalMenuTap";
import { TerminalUrlPopup } from "./TerminalUrlPopup";
import { SuggestionTray, type SuggestionTrayFooterAction } from "../ui";
import {
  resolveChatSuggestions,
  type AiCliProvider,
} from "../../services/session/chatSuggestions";
import {
  applyTerminalInputChunk,
  buildTerminalReplacementPayload,
} from "../../services/session/terminalInputDraft";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
  type UiThemeId,
} from "../../constants/homeThemes";
import { COLORS, RADII, TYPOGRAPHY } from "../../theme";
import type { SlashCommandItem, TerminalTabInfo } from "../../types/protocol";

interface WebViewMessageEvent {
  nativeEvent: { data: string };
}

interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}

interface WebViewComponentProps {
  source: { html: string };
  originWhitelist?: string[];
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  scrollEnabled?: boolean;
  bounces?: boolean;
  overScrollMode?: "always" | "content" | "never";
  keyboardDisplayRequiresUserAction?: boolean;
  hideKeyboardAccessoryView?: boolean;
  style?: object;
  onMessage?: (event: WebViewMessageEvent) => void;
  ref?: (instance: WebViewHandle | null) => void;
}

function loadWebViewComponent(): ComponentType<WebViewComponentProps> | null {
  try {
    // Lazy-load so Node Jest tests and Expo Go do not crash when the native module is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-webview") as {
      WebView?: ComponentType<WebViewComponentProps>;
      default?: ComponentType<WebViewComponentProps>;
    };
    return mod.WebView ?? mod.default ?? null;
  } catch {
    return null;
  }
}

function escapeInlineAsset(asset: string, tagName: "script" | "style"): string {
  return asset.replace(new RegExp(`</${tagName}`, "gi"), `<\\/${tagName}`);
}

function buildXtermHtml(): string {
  const safeCss = escapeInlineAsset(XTERM_CSS, "style");
  const safeXtermJs = escapeInlineAsset(XTERM_JS, "script");
  const safeFitJs = escapeInlineAsset(XTERM_FIT_JS, "script");

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
${safeCss}
html, body, #terminal {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: ${COLORS.bgCode};
  overflow: hidden;
  -webkit-touch-callout: none;
}
#terminal {
  position: relative;
}
.xterm-screen {
  margin: 0 auto;
  touch-action: none;
}
.xterm .xterm-viewport {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}
#tap-flash {
  position: absolute;
  left: 0;
  right: 0;
  background: rgba(140, 179, 29, 0.28);
  pointer-events: none;
  opacity: 0;
  transition: opacity 160ms ease-out;
  z-index: 20;
}
</style>
</head>
<body>
<div id="terminal"><div id="tap-flash"></div></div>
<script>${safeXtermJs}</script>
<script>${safeFitJs}</script>
<script>
(function () {
  var post = function (payload) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  };

  var TerminalCtor = window.Terminal || (typeof Terminal !== "undefined" ? Terminal : null);
  var FitAddonNs = window.FitAddon || (typeof FitAddon !== "undefined" ? FitAddon : null);
  var FitAddonCtor = FitAddonNs && FitAddonNs.FitAddon ? FitAddonNs.FitAddon : null;

  var container = document.getElementById("terminal");
  var flashEl = document.getElementById("tap-flash");
  var lastUrlTapAt = 0;
  var URL_MATCH_SOURCE = ${JSON.stringify(TERMINAL_URL_MATCH_RE.source)};
  var URL_OPEN_END_RE = new RegExp(${JSON.stringify(TERMINAL_URL_OPEN_END_RE.source)}, "i");
  var URL_CHAR_START_RE = new RegExp(${JSON.stringify(TERMINAL_URL_CHAR_START_RE.source)});
  var URL_CHAR_END_RE = new RegExp(${JSON.stringify(TERMINAL_URL_CHAR_END_RE.source)});
  var URL_SCHEME_START_RE = new RegExp(${JSON.stringify(TERMINAL_URL_SCHEME_START_RE.source)}, "i");
  var URL_PROMPT_START_RE = new RegExp(${JSON.stringify(TERMINAL_URL_PROMPT_START_RE.source)});
  var URL_EDGE_TRIM_RE = new RegExp(${JSON.stringify(TERMINAL_URL_EDGE_TRIM_RE.source)}, "g");
  var URL_TRAILING_PUNCT_RE = new RegExp(${JSON.stringify(TERMINAL_URL_TRAILING_PUNCT_RE.source)});
  var URL_TAP_MARGIN = ${URL_TAP_COL_MARGIN};
  var URL_SCAN_WINDOW = ${URL_SCAN_WINDOW_ROWS};

  function countCh(str, ch) {
    var c = 0;
    for (var i = 0; i < str.length; i++) {
      if (str.charAt(i) === ch) c++;
    }
    return c;
  }

  function trimTerminalUrl(raw) {
    var cleaned = raw.replace(URL_EDGE_TRIM_RE, "");
    var prev = "";
    while (cleaned !== prev) {
      prev = cleaned;
      cleaned = cleaned.replace(URL_TRAILING_PUNCT_RE, "");
      while (cleaned.charAt(cleaned.length - 1) === ")" && countCh(cleaned, ")") > countCh(cleaned, "(")) {
        cleaned = cleaned.slice(0, -1);
      }
      while (cleaned.charAt(cleaned.length - 1) === "]" && countCh(cleaned, "]") > countCh(cleaned, "[")) {
        cleaned = cleaned.slice(0, -1);
      }
      while (cleaned.charAt(cleaned.length - 1) === "}" && countCh(cleaned, "}") > countCh(cleaned, "{")) {
        cleaned = cleaned.slice(0, -1);
      }
    }
    return cleaned;
  }

  function isHardWrapCandidate(prevText, nextText, cols) {
    var prevTrimmed = prevText.replace(/[ \\t]+$/, "");
    if (prevTrimmed.length < Math.max(1, cols - 1)) return false;
    if (!URL_CHAR_END_RE.test(prevTrimmed)) return false;
    if (!URL_CHAR_START_RE.test(nextText)) return false;
    if (URL_SCHEME_START_RE.test(nextText) || URL_PROMPT_START_RE.test(nextText)) return false;
    return true;
  }

  function buildStitchedWindow(rows, cols, startRow, maxRow) {
    var stitched = "";
    var segments = [];
    for (var r = startRow; r <= maxRow; r++) {
      var rawText = rows[r].text;
      var hasNext = r < maxRow;
      var softNext = hasNext && rows[r + 1].isWrapped;
      var trimmedCurrent = rawText.replace(/[ \\t]+$/, "");
      var hardNext =
        hasNext &&
        !softNext &&
        isHardWrapCandidate(rawText, rows[r + 1].text, cols) &&
        URL_OPEN_END_RE.test(stitched + trimmedCurrent);
      var rowText = hardNext ? trimmedCurrent : rawText;
      var startOffset = stitched.length;
      stitched += rowText;
      segments.push({ row: r, text: rowText, startOffset: startOffset, endOffset: stitched.length });
      if (!softNext && !hardNext) break;
    }
    return { stitched: stitched, segments: segments };
  }

  function locateOffset(segments, offset) {
    var last = segments[segments.length - 1];
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      if (offset >= seg.startOffset && offset < seg.endOffset) {
        return { row: seg.row, col: offset - seg.startOffset };
      }
    }
    return { row: last.row, col: Math.max(0, last.text.length - 1) };
  }

  function resolveUrlTap(rows, cols, clickedRow, clickedCol) {
    if (clickedRow < 0 || clickedRow >= rows.length || cols <= 0) return null;
    var minRow = Math.max(0, clickedRow - URL_SCAN_WINDOW);
    var maxRow = Math.min(rows.length - 1, clickedRow + URL_SCAN_WINDOW);
    var startRow = clickedRow;
    while (startRow > minRow) {
      if (rows[startRow].isWrapped || isHardWrapCandidate(rows[startRow - 1].text, rows[startRow].text, cols)) {
        startRow--;
      } else {
        break;
      }
    }
    var win = buildStitchedWindow(rows, cols, startRow, maxRow);
    var clickedSeg = null;
    for (var i = 0; i < win.segments.length; i++) {
      if (win.segments[i].row === clickedRow) { clickedSeg = win.segments[i]; break; }
    }
    if (!clickedSeg) {
      win = buildStitchedWindow(rows, cols, clickedRow, maxRow);
      for (var j = 0; j < win.segments.length; j++) {
        if (win.segments[j].row === clickedRow) { clickedSeg = win.segments[j]; break; }
      }
    }
    if (!clickedSeg) return null;
    var clampedCol = Math.max(0, Math.min(clickedCol, clickedSeg.text.length));
    var clickedOffset = clickedSeg.startOffset + clampedCol;
    var matcher = new RegExp(URL_MATCH_SOURCE, "gi");
    var exactHit = null;
    var nearHit = null;
    var m;
    while ((m = matcher.exec(win.stitched)) !== null) {
      var url = trimTerminalUrl(m[0]);
      if (!url || !URL_SCHEME_START_RE.test(url)) continue;
      var cleanStart = m.index;
      var cleanEnd = cleanStart + url.length;
      if (clickedOffset >= cleanStart && clickedOffset < cleanEnd) {
        exactHit = { url: url, start: cleanStart, end: cleanEnd };
        break;
      }
      if (clickedOffset >= cleanStart - URL_TAP_MARGIN && clickedOffset <= cleanEnd + URL_TAP_MARGIN) {
        var dist = clickedOffset < cleanStart ? cleanStart - clickedOffset : clickedOffset - (cleanEnd - 1);
        if (!nearHit || dist < nearHit.dist) {
          nearHit = { url: url, start: cleanStart, end: cleanEnd, dist: dist };
        }
      }
    }
    var hit = exactHit || nearHit;
    if (!hit) return null;
    var startPos = locateOffset(win.segments, hit.start);
    var endPos = locateOffset(win.segments, hit.end - 1);
    return { url: hit.url, startRow: startPos.row, endRow: endPos.row };
  }

  var suppressFocusUntil = 0;
  var suppressFocusTimer = null;

  function suppressKeyboardForTap() {
    suppressFocusUntil = Date.now() + 600;
    var ta = (term && term.textarea) || container.querySelector(".xterm-helper-textarea");
    if (ta) {
      ta.setAttribute("readonly", "readonly");
      ta.setAttribute("inputmode", "none");
      ta.blur();
    }
    if (term && term.blur) {
      term.blur();
    }
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
    if (suppressFocusTimer) {
      clearTimeout(suppressFocusTimer);
    }
    suppressFocusTimer = setTimeout(function () {
      suppressFocusTimer = null;
      syncTextareaMode();
    }, 600);
  }

  function clearKeyboardSuppression() {
    suppressFocusUntil = 0;
    if (suppressFocusTimer) {
      clearTimeout(suppressFocusTimer);
      suppressFocusTimer = null;
    }
    syncTextareaMode();
  }

  var term = new TerminalCtor({
    fontSize: 11,
    fontFamily: "monospace",
    scrollback: 5000,
    cursorBlink: false,
    convertEol: false,
    linkHandler: {
      activate: function (_event, text) {
        if (!text || !URL_SCHEME_START_RE.test(text)) return;
        var now = Date.now();
        if (now - lastUrlTapAt < 350) return;
        lastUrlTapAt = now;
        suppressKeyboardForTap();
        post({ type: "url_tap", url: text });
      }
    },
    theme: {
      background: "${COLORS.bgCode}",
      foreground: "${COLORS.textBody}",
      cursor: "${COLORS.accent}",
      selectionBackground: "rgba(140, 179, 29, 0.35)"
    }
  });
  var fitAddon = FitAddonCtor ? new FitAddonCtor() : null;
  if (fitAddon) {
    term.loadAddon(fitAddon);
  }
  term.open(container);

  var directKeys = true;
  var lastCols = 0;
  var lastRows = 0;
  var lastContainerW = 0;
  var lastContainerH = 0;
  var resizeTimer = null;
  var RESIZE_DEBOUNCE_MS = ${TERMINAL_RESIZE_DEBOUNCE_MS};
  var MIN_CONTAINER_DELTA_PX = ${TERMINAL_MIN_CONTAINER_DELTA_PX};

  function syncTextareaMode() {
    var ta = term.textarea || container.querySelector(".xterm-helper-textarea");
    if (!ta) return;
    // Disable Gboard autocorrect/predictive composition inside the PTY textarea.
    ta.setAttribute("autocomplete", "off");
    ta.setAttribute("autocorrect", "off");
    ta.setAttribute("autocapitalize", "off");
    ta.setAttribute("spellcheck", "false");
    if (directKeys && Date.now() >= suppressFocusUntil) {
      ta.removeAttribute("readonly");
      ta.removeAttribute("inputmode");
    } else {
      ta.setAttribute("readonly", "readonly");
      ta.setAttribute("inputmode", "none");
      if (document.activeElement === ta) {
        ta.blur();
      }
    }
  }
  syncTextareaMode();
  if (term.textarea) {
    term.textarea.addEventListener("focus", function () {
      if (!directKeys || Date.now() < suppressFocusUntil) {
        term.textarea.blur();
      }
    });
  }

  function reportSize(force) {
    if (!fitAddon) return;
    var cRect = container.getBoundingClientRect();
    if (!cRect || cRect.width <= 0 || cRect.height <= 0) return;
    var w = Math.round(cRect.width);
    var h = Math.round(cRect.height);
    if (
      !force &&
      lastContainerW > 0 &&
      lastContainerH > 0 &&
      Math.abs(w - lastContainerW) < MIN_CONTAINER_DELTA_PX &&
      Math.abs(h - lastContainerH) < MIN_CONTAINER_DELTA_PX
    ) {
      return;
    }
    lastContainerW = w;
    lastContainerH = h;
    var buf = term.buffer && term.buffer.active;
    var wasAtBottom = !buf || buf.viewportY >= buf.baseY;
    try {
      fitAddon.fit();
    } catch (e) {
      return;
    }
    if (wasAtBottom && term.scrollToBottom) {
      term.scrollToBottom();
    }
    var cols = Math.max(10, Math.min(500, term.cols || 80));
    var rows = Math.max(2, Math.min(200, term.rows || 24));
    if (cols !== lastCols || rows !== lastRows) {
      lastCols = cols;
      lastRows = rows;
      post({ type: "resize", cols: cols, rows: rows });
    }
  }

  function scheduleResize() {
    var cRect = container.getBoundingClientRect();
    if (!cRect || cRect.width <= 0 || cRect.height <= 0) return;
    var w = Math.round(cRect.width);
    var h = Math.round(cRect.height);
    if (
      lastContainerW > 0 &&
      lastContainerH > 0 &&
      Math.abs(w - lastContainerW) < MIN_CONTAINER_DELTA_PX &&
      Math.abs(h - lastContainerH) < MIN_CONTAINER_DELTA_PX
    ) {
      return;
    }
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      reportSize(false);
    }, RESIZE_DEBOUNCE_MS);
  }

  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(scheduleResize).observe(container);
  }
  window.addEventListener("resize", scheduleResize);

  var AUTO_REPLY_RE = new RegExp(${JSON.stringify(TERMINAL_AUTO_REPLY_RE.source)});
  var REPLAY_REPLY_RE = new RegExp(${JSON.stringify(TERMINAL_REPLAY_REPLY_RE.source)});
  var replayToken = 0;
  var isReplaying = false;

  term.onData(function (data) {
    if (!directKeys || !data) return;
    if (AUTO_REPLY_RE.test(data) || (isReplaying && REPLAY_REPLY_RE.test(data))) return;
    post({ type: "input", data: data });
  });

  var CURSOR_ROW_RE = new RegExp(${JSON.stringify(CURSOR_ROW_RE.source)});
  var NUMBERED_ROW_RE = new RegExp(${JSON.stringify(NUMBERED_ROW_RE.source)});
  var CURSOR_NUMBERED_ROW_RE = new RegExp(${JSON.stringify(CURSOR_NUMBERED_ROW_RE.source)});
  var ALPHA_ROW_RE = new RegExp(${JSON.stringify(ALPHA_ROW_RE.source)});
  var BULLET_ROW_RE = new RegExp(${JSON.stringify(BULLET_ROW_RE.source)});
  var DIVIDER_LINE_RE = new RegExp(${JSON.stringify(DIVIDER_LINE_RE.source)});
  var OVERFLOW_ROW_RE = new RegExp(${JSON.stringify(OVERFLOW_ROW_RE.source)}, "i");
  var TAB_COMPLETE_HINT_RE = new RegExp(${JSON.stringify(TAB_COMPLETE_HINT_RE.source)}, "i");
  var MENU_FOOTER_RE = new RegExp(${JSON.stringify(MENU_FOOTER_RE.source)}, "i");

  function isMenuBoundary(row) {
    if (!row) return true;
    if (row.isWrapped) return false;
    return !row.text || !row.text.trim() || DIVIDER_LINE_RE.test(row.text);
  }

  function resolveMenuTap(rows, clickedRow) {
    if (clickedRow < 0 || clickedRow >= rows.length) return null;
    var clicked = rows[clickedRow];
    if (
      isMenuBoundary(clicked) ||
      (!clicked.isWrapped && (OVERFLOW_ROW_RE.test(clicked.text) || MENU_FOOTER_RE.test(clicked.text)))
    ) {
      return null;
    }

    var blockStart = clickedRow;
    while (blockStart > 0 && !isMenuBoundary(rows[blockStart - 1])) blockStart--;
    var blockEnd = clickedRow;
    while (blockEnd < rows.length - 1 && !isMenuBoundary(rows[blockEnd + 1])) blockEnd++;

    var cursors = [];
    for (var r = blockStart; r <= blockEnd; r++) {
      if (rows[r].isWrapped) continue;
      var m = rows[r].text.match(CURSOR_ROW_RE);
      if (m) {
        var end = rows[r].text.indexOf(m[2], m[1].length) + 1;
        var rest = rows[r].text.slice(end);
        var gap = rest.length - rest.trimStart().length;
        cursors.push({ row: r, indent: end + gap });
      }
    }

    if (cursors.length === 1) {
      var cur = cursors[0];
      var cursorIsNumbered = CURSOR_NUMBERED_ROW_RE.test(rows[cur.row].text);
      var items = [];
      for (var ir = blockStart; ir <= blockEnd; ir++) {
        var irow = rows[ir];
        var itext = irow.text;
        if (!irow.isWrapped && (OVERFLOW_ROW_RE.test(itext) || MENU_FOOTER_RE.test(itext))) {
          if (items.length > 0) break;
          continue;
        }
        var lead = itext.length - itext.trimStart().length;
        var isStart =
          !irow.isWrapped &&
          (CURSOR_ROW_RE.test(itext) ||
            NUMBERED_ROW_RE.test(itext) ||
            ALPHA_ROW_RE.test(itext) ||
            BULLET_ROW_RE.test(itext) ||
            (!cursorIsNumbered && lead >= Math.max(2, cur.indent)));
        if (isStart) {
          items.push({ startRow: ir, endRow: ir, isCursor: ir === cur.row });
        } else if (
          items.length > 0 &&
          (irow.isWrapped || cursorIsNumbered || lead >= Math.max(2, cur.indent))
        ) {
          items[items.length - 1].endRow = ir;
        }
      }
      var curIdx = -1;
      var clickIdx = -1;
      for (var ii = 0; ii < items.length; ii++) {
        if (items[ii].isCursor) curIdx = ii;
        if (clickedRow >= items[ii].startRow && clickedRow <= items[ii].endRow) clickIdx = ii;
      }
      if (items.length >= 2 && curIdx >= 0 && clickIdx >= 0) {
        var lastEnd = items[items.length - 1].endRow;
        var hasTabComplete = false;
        var scanLimit = Math.min(rows.length - 1, lastEnd + 6);
        for (var k = lastEnd + 1; k <= scanLimit; k++) {
          if (TAB_COMPLETE_HINT_RE.test(rows[k].text)) {
            hasTabComplete = true;
            break;
          }
        }
        var confirmKey = hasTabComplete ? "\\t" : "\\r";
        var delta = clickIdx - curIdx;
        var seq = [];
        if (delta !== 0) {
          var arrow = delta > 0 ? "\\x1b[B" : "\\x1b[A";
          for (var si = 0; si < Math.abs(delta); si++) seq.push(arrow);
        }
        seq.push(confirmKey);
        return { sequences: seq, startRow: items[clickIdx].startRow, endRow: items[clickIdx].endRow };
      }
    }

    var numberedItems = [];
    for (var nr = blockStart; nr <= blockEnd; nr++) {
      var nrow = rows[nr];
      if (!nrow.isWrapped && (OVERFLOW_ROW_RE.test(nrow.text) || MENU_FOOTER_RE.test(nrow.text))) {
        if (numberedItems.length > 0) break;
        continue;
      }
      var nm = !nrow.isWrapped ? nrow.text.match(NUMBERED_ROW_RE) : null;
      if (nm) {
        numberedItems.push({ startRow: nr, endRow: nr, num: nm[1] });
      } else if (numberedItems.length > 0) {
        numberedItems[numberedItems.length - 1].endRow = nr;
      }
    }
    var nClickIdx = -1;
    for (var ni = 0; ni < numberedItems.length; ni++) {
      if (clickedRow >= numberedItems[ni].startRow && clickedRow <= numberedItems[ni].endRow) {
        nClickIdx = ni;
        break;
      }
    }
    if (numberedItems.length >= 2 && nClickIdx >= 0) {
      var nhit = numberedItems[nClickIdx];
      return { sequences: [nhit.num + "\\r"], startRow: nhit.startRow, endRow: nhit.endRow };
    }
    return null;
  }

  function flashRow(viewportRow, rowHeight, rowSpan) {
    var span = Math.max(1, rowSpan || 1);
    flashEl.style.top = Math.max(0, viewportRow * rowHeight) + "px";
    flashEl.style.height = Math.max(12, rowHeight * span) + "px";
    flashEl.style.opacity = "1";
    setTimeout(function () { flashEl.style.opacity = "0"; }, 180);
  }

  var touchStartX = 0;
  var touchStartY = 0;
  var lastTouchY = 0;
  var scrollAccumPx = 0;
  var touchMoved = false;
  var isVerticalScroll = false;

  function getRowHeightPx() {
    var screen = term.element && term.element.querySelector(".xterm-screen");
    if (screen && term.rows > 0) {
      var h = screen.getBoundingClientRect().height;
      if (h > 0) return h / term.rows;
    }
    return 14;
  }

  container.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    lastTouchY = touchStartY;
    scrollAccumPx = 0;
    touchMoved = false;
    isVerticalScroll = false;
  }, { passive: true });

  container.addEventListener("touchmove", function (e) {
    if (e.touches.length !== 1) return;
    var curX = e.touches[0].clientX;
    var curY = e.touches[0].clientY;
    var totalDx = curX - touchStartX;
    var totalDy = curY - touchStartY;
    if (!touchMoved && Math.hypot(totalDx, totalDy) >= 10) {
      touchMoved = true;
      isVerticalScroll = Math.abs(totalDy) >= Math.abs(totalDx);
    }
    var deltaY = lastTouchY - curY;
    lastTouchY = curY;
    if (touchMoved && isVerticalScroll) {
      e.preventDefault();
      var rowHeight = getRowHeightPx();
      scrollAccumPx += deltaY;
      var linesToScroll = Math.trunc(scrollAccumPx / rowHeight);
      if (linesToScroll !== 0) {
        scrollAccumPx -= linesToScroll * rowHeight;
        term.scrollLines(linesToScroll);
      }
    }
  }, { passive: false });

  container.addEventListener("touchend", function (e) {
    if (touchMoved || !e.changedTouches || e.changedTouches.length !== 1) return;
    if (Date.now() - lastUrlTapAt < 350) return;
    var screen = term.element && term.element.querySelector(".xterm-screen");
    if (!screen) return;
    var rect = screen.getBoundingClientRect();
    if (!rect.height || !term.rows) return;
    var relY = e.changedTouches[0].clientY - rect.top;
    if (relY < 0 || relY > rect.height) return;
    var relX = e.changedTouches[0].clientX - rect.left;
    var rowHeight = rect.height / term.rows;
    var cols = term.cols || 80;
    var colWidth = rect.width > 0 ? rect.width / cols : 7;
    var viewportRow = Math.floor(relY / rowHeight);
    var clickedCol = Math.max(0, Math.min(cols - 1, Math.floor(relX / colWidth)));
    var buf = term.buffer && term.buffer.active;
    if (!buf) return;
    var clickedRow = buf.viewportY + viewportRow;

    var winStart = Math.max(0, clickedRow - URL_SCAN_WINDOW);
    var winEnd = Math.min(buf.length - 1, clickedRow + URL_SCAN_WINDOW);
    var winRows = [];
    for (var wr = winStart; wr <= winEnd; wr++) {
      var wln = buf.getLine(wr);
      winRows.push({ text: wln ? wln.translateToString(false) : "", isWrapped: !!(wln && wln.isWrapped) });
    }
    var urlHit = resolveUrlTap(winRows, cols, clickedRow - winStart, clickedCol);
    if (urlHit) {
      var startVp = Math.max(0, (winStart + urlHit.startRow) - buf.viewportY);
      var endVp = Math.min(term.rows - 1, (winStart + urlHit.endRow) - buf.viewportY);
      flashRow(startVp, rowHeight, endVp - startVp + 1);
      lastUrlTapAt = Date.now();
      e.preventDefault();
      suppressKeyboardForTap();
      post({ type: "url_tap", url: urlHit.url });
      return;
    }

    var bufRows = [];
    for (var i = 0; i < buf.length; i++) {
      var ln = buf.getLine(i);
      bufRows.push({ text: ln ? ln.translateToString(true) : "", isWrapped: !!(ln && ln.isWrapped) });
    }
    var menuHit = resolveMenuTap(bufRows, clickedRow);
    if (menuHit) {
      var mStartVp = Math.max(0, menuHit.startRow - buf.viewportY);
      var mEndVp = Math.min(term.rows - 1, menuHit.endRow - buf.viewportY);
      flashRow(mStartVp, rowHeight, mEndVp - mStartVp + 1);
      e.preventDefault();
      suppressKeyboardForTap();
      post({ type: "menu_select", sequences: menuHit.sequences });
    } else if (directKeys) {
      clearKeyboardSuppression();
      term.focus();
    }
  }, { passive: false });

  window.__broTerm = {
    resetAndWrite: function (data) {
      term.reset();
      if (data) {
        var token = ++replayToken;
        isReplaying = true;
        term.write(data, function () {
          if (token === replayToken) {
            isReplaying = false;
          }
        });
      } else {
        replayToken++;
        isReplaying = false;
      }
    },
    write: function (data) {
      if (data) term.write(data);
    },
    setBackground: function (bg) {
      if (!bg) return;
      document.documentElement.style.background = bg;
      document.body.style.background = bg;
      container.style.background = bg;
      if (term && term.options) {
        term.options.theme = Object.assign({}, term.options.theme || {}, { background: bg });
      }
    },
    setVisible: function (visible) {
      var show = !!visible;
      if (term && term.options) {
        term.options.cursorBlink = show;
      }
      if (show && term) {
        var buf = term.buffer && term.buffer.active;
        if ((!buf || buf.viewportY >= buf.baseY) && term.scrollToBottom) {
          term.scrollToBottom();
        }
      }
    },
    setDirectKeys: function (enabled) {
      directKeys = !!enabled;
      syncTextareaMode();
      if (directKeys) {
        term.focus();
      } else {
        term.blur();
      }
    },
    focus: function () {
      term.focus();
    },
    scrollToBottom: function () {
      if (term && term.scrollToBottom) {
        term.scrollToBottom();
      }
    }
  };

  setTimeout(function () {
    reportSize(true);
    post({ type: "ready" });
  }, 30);
})();
</script>
</body>
</html>`;
}

export interface XtermViewProps {
  activeTab: TerminalTabInfo | null;
  getBufferSnapshot: (tabId: string) => TerminalBufferSnapshot;
  subscribeBuffer: (tabId: string, listener: TerminalBufferListener) => () => void;
  hostIp?: string;
  hidden?: boolean;
  backgroundColor?: string;
  onSendInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
  onRestartTab: (tabId: string) => void;
  onCreateTab: () => void;
  bottomInset?: number;
  micSlot?: ReactNode;
  noticeSlot?: ReactNode;
  liveDockSlot?: ReactNode;
  liveVoiceActive?: boolean;
  focusSignal?: number;
  commandsByProvider?: Partial<Record<AiCliProvider, readonly SlashCommandItem[]>>;
  commandsError?: string | null;
  contextFiles?: readonly string[];
  recentBangCommands?: readonly string[];
  onOpenSlashCommandsModal?: () => void;
  onOpenFileTreeModal?: () => void;
  scrollToBottomSignal?: number;
  uiTheme?: UiThemeId;
}

const MENU_SEQUENCE_DELAY_MS = 20;
const WRITE_BATCH_MS = 16;

/** Offline xterm.js terminal surface with direct typing, menu taps, banners, and quick keys. */
export const XtermView = memo(function XtermView({
  activeTab,
  getBufferSnapshot,
  subscribeBuffer,
  hostIp,
  hidden = false,
  backgroundColor,
  onSendInput,
  onResize,
  onRestartTab,
  onCreateTab,
  bottomInset = 0,
  micSlot,
  noticeSlot,
  liveDockSlot,
  liveVoiceActive = false,
  focusSignal = 0,
  commandsByProvider,
  commandsError = null,
  contextFiles = [],
  recentBangCommands = [],
  onOpenSlashCommandsModal,
  onOpenFileTreeModal,
  scrollToBottomSignal = 0,
  uiTheme = DEFAULT_UI_THEME,
}: XtermViewProps) {
  const palette = resolveHomeTheme(uiTheme);
  const WebViewComponent = useMemo(() => loadWebViewComponent(), []);
  const html = useMemo(() => buildXtermHtml(), []);
  const webViewRef = useRef<WebViewHandle | null>(null);
  const webReadyRef = useRef(false);
  const syncedRef = useRef<WebViewSyncState>({
    tabId: null,
    generation: 0,
    totalAppended: 0,
  });
  const pendingDeltaRef = useRef("");
  const pendingSyncedRef = useRef<WebViewSyncState | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReportedSizeRef = useRef<{ cols: number; rows: number } | null>(null);
  const pendingTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [tappedUrl, setTappedUrl] = useState<string | null>(null);
  const [terminalDraft, setTerminalDraft] = useState("");
  const [fallbackText, setFallbackText] = useState("");
  const terminalDraftRef = useRef("");
  const draftScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const tabId = activeTab?.tab_id ?? null;
  const activeCols = activeTab?.cols ?? null;
  const activeRows = activeTab?.rows ?? null;
  const activeProvider = activeTab?.provider ?? "shell";
  const isTabExited = activeTab?.status === "exited";
  const directKeys = activeTab?.status === "running" && !hidden && !liveVoiceActive;
  const surfaceBg = backgroundColor ?? COLORS.bgCode;

  const tabIdRef = useRef(tabId);
  tabIdRef.current = tabId;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const surfaceBgRef = useRef(surfaceBg);
  surfaceBgRef.current = surfaceBg;
  const directKeysRef = useRef(directKeys);
  directKeysRef.current = directKeys;
  const activeColsRef = useRef(activeCols);
  activeColsRef.current = activeCols;
  const activeRowsRef = useRef(activeRows);
  activeRowsRef.current = activeRows;

  const clearPendingBatch = useCallback(() => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    pendingDeltaRef.current = "";
    pendingSyncedRef.current = null;
  }, []);

  const flushPendingBatch = useCallback(() => {
    flushTimerRef.current = null;
    const delta = pendingDeltaRef.current;
    const nextSynced = pendingSyncedRef.current;
    pendingDeltaRef.current = "";
    pendingSyncedRef.current = null;
    if (!delta || !nextSynced || hiddenRef.current || !webReadyRef.current || !webViewRef.current) {
      return;
    }
    syncedRef.current = nextSynced;
    webViewRef.current.injectJavaScript(
      `window.__broTerm && window.__broTerm.write(${JSON.stringify(delta)}); true;`,
    );
  }, []);

  const setTrackedDraft = useCallback((next: string) => {
    terminalDraftRef.current = next;
    setTerminalDraft(next);
  }, []);

  useEffect(() => {
    setTappedUrl(null);
    setTrackedDraft("");
  }, [tabId, setTrackedDraft]);

  useEffect(() => {
    if (hidden || isTabExited) {
      setTrackedDraft("");
    }
  }, [hidden, isTabExited, setTrackedDraft]);

  useEffect(() => {
    if (liveVoiceActive) {
      Keyboard.dismiss();
    }
  }, [liveVoiceActive]);

  useEffect(() => {
    return () => {
      clearPendingBatch();
      for (const timer of pendingTimersRef.current) {
        clearTimeout(timer);
      }
      pendingTimersRef.current = [];
    };
  }, [clearPendingBatch]);

  const syncVisibleBuffer = useCallback(
    (nextTabId: string | null, forceReset: boolean) => {
      const webView = webViewRef.current;
      if (!webView || !webReadyRef.current) {
        return;
      }
      clearPendingBatch();
      const snapshot = nextTabId
        ? getBufferSnapshot(nextTabId)
        : { text: "", generation: 0, totalAppended: 0 };
      const action = resolveWebViewSyncAction(syncedRef.current, nextTabId, snapshot, forceReset);
      if (action.kind === "noop") {
        return;
      }
      syncedRef.current = action.nextSynced;
      if (action.kind === "reset") {
        webView.injectJavaScript(
          `window.__broTerm && window.__broTerm.resetAndWrite(${JSON.stringify(action.data)}); true;`,
        );
      } else {
        webView.injectJavaScript(
          `window.__broTerm && window.__broTerm.write(${JSON.stringify(action.data)}); true;`,
        );
      }
    },
    [clearPendingBatch, getBufferSnapshot],
  );

  // Suspend live buffer sync, JS injection, and cursorBlink while hidden; catch up once on reveal.
  useEffect(() => {
    if (hidden) {
      clearPendingBatch();
      if (webViewRef.current && webReadyRef.current) {
        webViewRef.current.injectJavaScript(
          "window.__broTerm && window.__broTerm.setVisible(false); window.__broTerm && window.__broTerm.setDirectKeys(false); true;",
        );
      }
      return;
    }

    if (WebViewComponent && webViewRef.current && webReadyRef.current) {
      webViewRef.current.injectJavaScript(
        `window.__broTerm && window.__broTerm.setVisible(true); window.__broTerm && window.__broTerm.setBackground(${JSON.stringify(surfaceBgRef.current)}); window.__broTerm && window.__broTerm.setDirectKeys(${directKeysRef.current ? "true" : "false"}); true;`,
      );
      syncVisibleBuffer(tabId, false);
    }

    if (!tabId) {
      return;
    }

    if (!WebViewComponent) {
      setFallbackText(getBufferSnapshot(tabId).text);
      return subscribeBuffer(tabId, () => {
        setFallbackText(getBufferSnapshot(tabId).text);
      });
    }

    return subscribeBuffer(tabId, (event) => {
      if (hiddenRef.current || !webReadyRef.current || !webViewRef.current) {
        return;
      }
      if (event.kind === "replace") {
        clearPendingBatch();
        syncedRef.current = {
          tabId,
          generation: event.generation,
          totalAppended: event.totalAppended,
        };
        webViewRef.current.injectJavaScript(
          `window.__broTerm && window.__broTerm.resetAndWrite(${JSON.stringify(event.data)}); true;`,
        );
        return;
      }
      pendingDeltaRef.current += event.data;
      pendingSyncedRef.current = {
        tabId,
        generation: event.generation,
        totalAppended: event.totalAppended,
      };
      if (flushTimerRef.current === null) {
        flushTimerRef.current = setTimeout(flushPendingBatch, WRITE_BATCH_MS);
      }
    });
  }, [
    hidden,
    tabId,
    WebViewComponent,
    getBufferSnapshot,
    subscribeBuffer,
    clearPendingBatch,
    flushPendingBatch,
    syncVisibleBuffer,
  ]);

  useEffect(() => {
    if (hidden || !webViewRef.current || !webReadyRef.current) {
      return;
    }
    webViewRef.current.injectJavaScript(
      `window.__broTerm && window.__broTerm.setDirectKeys(${directKeys ? "true" : "false"}); true;`,
    );
  }, [hidden, directKeys, tabId]);

  useEffect(() => {
    if (hidden || !webViewRef.current || !webReadyRef.current) {
      return;
    }
    webViewRef.current.injectJavaScript(
      `window.__broTerm && window.__broTerm.setBackground(${JSON.stringify(surfaceBg)}); true;`,
    );
  }, [hidden, surfaceBg]);

  useEffect(() => {
    if (focusSignal <= 0 || !directKeys || !webViewRef.current || !webReadyRef.current) {
      return;
    }
    webViewRef.current.injectJavaScript(
      "window.__broTerm && window.__broTerm.focus(); true;",
    );
  }, [focusSignal, directKeys]);

  useEffect(() => {
    if (scrollToBottomSignal <= 0 || hidden || !webReadyRef.current || !webViewRef.current) {
      return;
    }
    webViewRef.current.injectJavaScript(
      "window.__broTerm && window.__broTerm.scrollToBottom(); true;",
    );
  }, [scrollToBottomSignal, hidden]);

  // Re-sync the phone's fitted dimensions when switching to or restarting a tab whose size differs.
  useEffect(() => {
    const measured = lastReportedSizeRef.current;
    if (!webReadyRef.current || !tabId || !measured) {
      return;
    }
    if (shouldForwardTerminalResize(hidden, measured, activeCols, activeRows)) {
      onResize(measured.cols, measured.rows);
    }
  }, [tabId, activeCols, activeRows, hidden, onResize]);

  const sendMenuSequences = useCallback(
    (sequences: string[]) => {
      sequences.forEach((seq, index) => {
        if (index === 0) {
          onSendInput(seq);
          return;
        }
        const timer = setTimeout(() => {
          pendingTimersRef.current = pendingTimersRef.current.filter((t) => t !== timer);
          onSendInput(seq);
        }, index * MENU_SEQUENCE_DELAY_MS);
        pendingTimersRef.current.push(timer);
      });
    },
    [onSendInput],
  );

  const handleWebMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let parsed: {
        type?: string;
        data?: string;
        url?: string;
        cols?: number;
        rows?: number;
        sequences?: string[];
      };
      try {
        parsed = JSON.parse(event.nativeEvent.data) as typeof parsed;
      } catch {
        return;
      }
      if (parsed.type === "ready") {
        webReadyRef.current = true;
        const isHidden = hiddenRef.current;
        webViewRef.current?.injectJavaScript(
          `window.__broTerm && window.__broTerm.setVisible(${isHidden ? "false" : "true"}); window.__broTerm && window.__broTerm.setBackground(${JSON.stringify(surfaceBgRef.current)}); window.__broTerm && window.__broTerm.setDirectKeys(${directKeysRef.current ? "true" : "false"}); true;`,
        );
        if (!isHidden) {
          syncVisibleBuffer(tabIdRef.current, true);
        }
        const measured = lastReportedSizeRef.current;
        if (
          measured &&
          tabIdRef.current &&
          shouldForwardTerminalResize(isHidden, measured, activeColsRef.current, activeRowsRef.current)
        ) {
          onResize(measured.cols, measured.rows);
        }
        return;
      }
      if (parsed.type === "url_tap" && typeof parsed.url === "string") {
        const safeUrl = normalizeTerminalUrl(parsed.url);
        if (safeUrl) {
          Keyboard.dismiss();
          const timer = setTimeout(() => {
            pendingTimersRef.current = pendingTimersRef.current.filter((t) => t !== timer);
            Keyboard.dismiss();
          }, 120);
          pendingTimersRef.current.push(timer);
          setTappedUrl(safeUrl);
        }
        return;
      }
      if (parsed.type === "input" && typeof parsed.data === "string") {
        if (!isSuppressedTerminalReply(parsed.data, false)) {
          setTrackedDraft(applyTerminalInputChunk(terminalDraftRef.current, parsed.data));
          onSendInput(parsed.data);
        }
        return;
      }
      if (
        parsed.type === "resize" &&
        typeof parsed.cols === "number" &&
        typeof parsed.rows === "number"
      ) {
        const measured = { cols: parsed.cols, rows: parsed.rows };
        lastReportedSizeRef.current = measured;
        if (
          tabIdRef.current &&
          shouldForwardTerminalResize(
            hiddenRef.current,
            measured,
            activeColsRef.current,
            activeRowsRef.current,
          )
        ) {
          onResize(measured.cols, measured.rows);
        }
        return;
      }
      if (parsed.type === "menu_select" && Array.isArray(parsed.sequences)) {
        const cleanSeqs = parsed.sequences.filter((s): s is string => typeof s === "string");
        if (cleanSeqs.length > 0) {
          Keyboard.dismiss();
          setTrackedDraft("");
          sendMenuSequences(cleanSeqs);
        }
      }
    },
    [onResize, onSendInput, sendMenuSequences, setTrackedDraft, syncVisibleBuffer],
  );

  const suggestionResolution = useMemo(() => {
    if (hidden || isTabExited || !activeTab) {
      return null;
    }
    return resolveChatSuggestions({
      draft: terminalDraft,
      provider: activeProvider,
      providerCommands: commandsByProvider,
      commandsError,
      contextFiles,
      recentBangCommands,
    });
  }, [
    hidden,
    isTabExited,
    activeTab,
    terminalDraft,
    activeProvider,
    commandsByProvider,
    commandsError,
    contextFiles,
    recentBangCommands,
  ]);

  const suggestionFooter: SuggestionTrayFooterAction | undefined = useMemo(() => {
    if (!suggestionResolution) {
      return undefined;
    }
    if (suggestionResolution.footerKind === "commands" && onOpenSlashCommandsModal) {
      return {
        label: "Browse all commands",
        icon: "terminal-outline",
        accessibilityLabel: "Browse all slash commands",
        onPress: onOpenSlashCommandsModal,
      };
    }
    if (suggestionResolution.footerKind === "files" && onOpenFileTreeModal) {
      return {
        label: "Browse all files",
        icon: "folder-open-outline",
        accessibilityLabel: "Browse all project files",
        onPress: onOpenFileTreeModal,
      };
    }
    return undefined;
  }, [suggestionResolution, onOpenSlashCommandsModal, onOpenFileTreeModal]);

  const handleSelectSuggestion = useCallback(
    (action: "draft" | "submit", value: string) => {
      const current = terminalDraftRef.current;
      const replacement = buildTerminalReplacementPayload(current, value);
      if (action === "submit") {
        setTrackedDraft("");
        onSendInput(`${replacement}\r`);
        if (webReadyRef.current && webViewRef.current) {
          webViewRef.current.injectJavaScript(
            "window.__broTerm && window.__broTerm.scrollToBottom(); true;",
          );
        }
      } else {
        setTrackedDraft(value);
        if (replacement) {
          onSendInput(replacement);
        }
      }
      if (directKeys) {
        webViewRef.current?.injectJavaScript(
          "window.__broTerm && window.__broTerm.focus(); true;",
        );
      }
    },
    [directKeys, onSendInput, setTrackedDraft],
  );

  if (!activeTab) {
    return (
      <View style={[styles.emptyContainer, { backgroundColor: palette.canvas }]}>
        <Ionicons name="terminal-outline" size={32} color={palette.textMuted} />
        <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>No open terminals</Text>
        <Pressable
          style={[styles.emptyBtn, { backgroundColor: palette.accent }]}
          accessibilityRole="button"
          accessibilityLabel="Open new shell terminal"
          onPress={onCreateTab}
        >
          <Ionicons name="add" size={16} color={palette.onAccent} />
          <Text style={[styles.emptyBtnText, { color: palette.onAccent }]}>NEW SHELL</Text>
        </Pressable>
      </View>
    );
  }

  const isExited = activeTab.status === "exited";
  const exitCodeLabel = activeTab.exit_code ?? 0;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: surfaceBg },
        hidden ? styles.hiddenContainer : undefined,
      ]}
      pointerEvents={hidden ? "none" : "auto"}
    >
      {!noticeDismissed ? (
        <View
          style={[
            styles.noticeBanner,
            {
              backgroundColor: palette.warningMuted,
              borderBottomColor: palette.warning,
            },
          ]}
        >
          <Text style={[styles.noticeText, { color: palette.warningText }]}>
            Direct terminal mode sends keystrokes straight to your shell on this host.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss terminal notice"
            onPress={() => setNoticeDismissed(true)}
            hitSlop={6}
          >
            <Ionicons name="close" size={16} color={palette.warningText} />
          </Pressable>
        </View>
      ) : null}

      {isExited ? (
        <View
          style={[
            styles.exitedBanner,
            {
              backgroundColor: palette.dangerMuted,
              borderBottomColor: palette.dangerBorder,
            },
          ]}
        >
          <Text style={[styles.exitedText, { color: palette.dangerText }]}>
            {`Exited (code ${exitCodeLabel})`}
          </Text>
          <Pressable
            style={[
              styles.restartBtn,
              {
                backgroundColor: palette.elevated,
                borderColor: palette.borderDefault,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Restart terminal"
            onPress={() => onRestartTab(activeTab.tab_id)}
          >
            <Text style={[styles.restartBtnText, { color: palette.textPrimary }]}>RESTART</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.terminalSurface, { backgroundColor: surfaceBg }]}>
        {WebViewComponent ? (
          <WebViewComponent
            ref={(instance) => {
              webViewRef.current = instance;
            }}
            source={{ html }}
            originWhitelist={["*"]}
            javaScriptEnabled
            domStorageEnabled={false}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            keyboardDisplayRequiresUserAction={false}
            hideKeyboardAccessoryView
            style={[styles.webView, { backgroundColor: surfaceBg }]}
            onMessage={handleWebMessage}
          />
        ) : (
          <ScrollView style={styles.fallbackScroll} contentContainerStyle={styles.fallbackContent}>
            <Text selectable style={styles.fallbackText}>
              {fallbackText || "Terminal WebView unavailable in this runtime."}
            </Text>
          </ScrollView>
        )}
        {suggestionResolution ? (
          <View style={styles.suggestionOverlay}>
            <SuggestionTray
              uiTheme={uiTheme}
              items={suggestionResolution.items.map((item) => ({
                key: item.key,
                label: item.label,
                description: item.description,
                meta: item.meta,
                accessibilityLabel:
                  item.action === "submit" ? item.label : `Insert ${item.label}`,
                onPress: () => handleSelectSuggestion(item.action, item.value),
              }))}
              highlightQuery={suggestionResolution.query}
              highlightPrefix={suggestionResolution.highlightPrefix}
              emptyText={suggestionResolution.emptyText}
              errorText={suggestionResolution.errorText}
              footerAction={suggestionFooter}
              maxHeight={150}
            />
            {terminalDraft.length > 0 ? (
              <ScrollView
                ref={draftScrollRef}
                style={[
                  styles.draftScroll,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.borderDefault,
                  },
                ]}
                contentContainerStyle={styles.draftScrollContent}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
                onContentSizeChange={() => {
                  draftScrollRef.current?.scrollToEnd({ animated: false });
                }}
              >
                <Text style={[styles.draftText, { color: palette.textPrimary }]}>
                  <Text style={[styles.draftPrompt, { color: palette.accentText }]}>{"> "}</Text>
                  {terminalDraft}
                </Text>
              </ScrollView>
            ) : null}
          </View>
        ) : null}
        <TerminalUrlPopup
          url={tappedUrl}
          hostIp={hostIp}
          uiTheme={uiTheme}
          onClose={() => setTappedUrl(null)}
        />
      </View>

      {noticeSlot}

      {liveDockSlot ? (
        liveDockSlot
      ) : (
        <View
          style={[
            styles.quickKeyBar,
            {
              backgroundColor: palette.chatDockBg,
              borderTopColor: palette.borderSubtle,
              paddingBottom: Math.max(8, bottomInset + 8),
            },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.quickKeyScroll}
            contentContainerStyle={styles.quickKeyContent}
          >
            {QUICK_KEYS.map((key) => (
              <Pressable
                key={key.id}
                style={({ pressed }) => [
                  styles.quickKeyBtn,
                  {
                    backgroundColor: pressed && !isExited ? palette.card : palette.well,
                    borderColor: palette.borderDefault,
                  },
                  isExited ? styles.quickKeyDisabled : undefined,
                ]}
                accessibilityRole="button"
                accessibilityLabel={key.accessibilityLabel}
                disabled={isExited}
                onPress={() => {
                  setTrackedDraft(applyTerminalInputChunk(terminalDraftRef.current, key.data));
                  onSendInput(key.data);
                  if (key.data.includes("\r") && webReadyRef.current && webViewRef.current) {
                    webViewRef.current.injectJavaScript(
                      "window.__broTerm && window.__broTerm.scrollToBottom(); true;",
                    );
                  }
                }}
              >
                <Text style={[styles.quickKeyText, { color: palette.textPrimary }]}>
                  {key.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {micSlot ? <View style={styles.micSlot}>{micSlot}</View> : null}
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgCode,
  },
  hiddenContainer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
    zIndex: 0,
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: COLORS.bgCode,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 15,
  },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 4,
  },
  emptyBtnText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: {
    flex: 1,
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 11.5,
    lineHeight: 16,
  },
  exitedBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  exitedText: {
    fontFamily: HOME_FONTS.sansSemiBold,
    fontSize: 11,
  },
  restartBtn: {
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  restartBtnText: {
    fontFamily: HOME_FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  terminalSurface: {
    flex: 1,
    position: "relative",
    marginHorizontal: 2,
    marginTop: 6,
    marginBottom: 4,
    backgroundColor: COLORS.bgCode,
  },
  webView: {
    flex: 1,
    backgroundColor: COLORS.bgCode,
  },
  fallbackScroll: {
    flex: 1,
    backgroundColor: COLORS.bgCode,
  },
  fallbackContent: {
    padding: 12,
  },
  fallbackText: {
    color: COLORS.textBody,
    fontFamily: TYPOGRAPHY.mono,
    fontSize: 12,
    lineHeight: 17,
  },
  suggestionOverlay: {
    position: "absolute",
    top: 6,
    left: 6,
    right: 6,
    zIndex: 20,
    elevation: 4,
    gap: 6,
  },
  draftScroll: {
    maxHeight: 96,
    borderRadius: 4,
    borderWidth: 1,
  },
  draftScrollContent: {
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  draftPrompt: {
    fontFamily: HOME_FONTS.monoBold,
  },
  draftText: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12.5,
    lineHeight: 18,
  },
  quickKeyBar: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 10,
    gap: 8,
  },
  quickKeyScroll: {
    flex: 1,
  },
  micSlot: {
    flexShrink: 0,
  },
  quickKeyContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  quickKeyBtn: {
    height: 36,
    minWidth: 42,
    paddingHorizontal: 10,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  quickKeyDisabled: {
    opacity: 0.42,
  },
  quickKeyText: {
    fontSize: 11.5,
    fontFamily: HOME_FONTS.monoSemiBold,
  },
});
