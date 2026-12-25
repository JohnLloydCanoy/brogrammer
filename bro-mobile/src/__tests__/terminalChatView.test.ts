import {
  TERMINAL_MIN_CONTAINER_DELTA_PX,
  TERMINAL_RESIZE_DEBOUNCE_MS,
  extractUrlsFromText,
  hasSignificantContainerResize,
  shouldAutoSwitchToTerminalOnAlternate,
  shouldForwardTerminalResize,
} from "../services/session/terminalChatView";

describe("terminalChatView helpers", () => {
  it("extracts deduplicated normalized URLs in order", () => {
    const text =
      "Local: http://localhost:3000, Docs: (https://example.com/a_(b)). Again http://localhost:3000";
    expect(extractUrlsFromText(text)).toEqual([
      "http://localhost:3000",
      "https://example.com/a_(b)",
    ]);
    expect(extractUrlsFromText("javascript:alert(1) no links here")).toEqual([]);
  });

  it("forwards row-only terminal resizes only when XtermView is visible", () => {
    expect(shouldForwardTerminalResize(true, { cols: 48, rows: 16 }, 48, 30)).toBe(false);
    expect(shouldForwardTerminalResize(true, { cols: 52, rows: 16 }, 48, 30)).toBe(true);
    expect(shouldForwardTerminalResize(false, { cols: 48, rows: 16 }, 48, 30)).toBe(true);
    expect(shouldForwardTerminalResize(false, { cols: 48, rows: 30 }, 48, 30)).toBe(false);
  });

  it("auto-switches to Terminal on alternate buffer only for plain shell tabs", () => {
    expect(shouldAutoSwitchToTerminalOnAlternate("shell")).toBe(true);
    expect(shouldAutoSwitchToTerminalOnAlternate("agy")).toBe(false);
    expect(shouldAutoSwitchToTerminalOnAlternate("claude")).toBe(false);
    expect(shouldAutoSwitchToTerminalOnAlternate("codex")).toBe(false);
  });

  it("exposes settled resize constants and ignores sub-threshold container jitter", () => {
    expect(TERMINAL_RESIZE_DEBOUNCE_MS).toBeGreaterThanOrEqual(200);
    expect(TERMINAL_MIN_CONTAINER_DELTA_PX).toBe(2);

    expect(hasSignificantContainerResize(360, 420, 0, 420)).toBe(false);
    expect(hasSignificantContainerResize(360, 420, 360, 0)).toBe(false);
    expect(hasSignificantContainerResize(0, 0, 360, 420)).toBe(true);
    expect(hasSignificantContainerResize(360, 0, 360, 420)).toBe(true);
    expect(hasSignificantContainerResize(360, 420, 361, 421)).toBe(false);
    expect(hasSignificantContainerResize(360, 420, 362, 420)).toBe(true);
    expect(hasSignificantContainerResize(360, 420, 360, 418)).toBe(true);
  });
});
