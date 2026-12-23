import {
  MAX_TERMINAL_URL_LENGTH,
  normalizeTerminalUrl,
  resolveTerminalUrlTap,
  rewriteLocalhostUrlForHost,
  type TerminalUrlBufferRow,
} from "../services/session/terminalUrls";

function row(text: string, isWrapped = false): TerminalUrlBufferRow {
  return { text, isWrapped };
}

describe("terminalUrls", () => {
  it("detects single-line http and https URLs with +/-2 col forgiveness", () => {
    const line = "Visit https://claude.ai/login now";
    const rows = [row(line)];
    const start = line.indexOf("https://");
    const end = start + "https://claude.ai/login".length;

    expect(resolveTerminalUrlTap(rows, 80, 0, start)).toEqual({
      url: "https://claude.ai/login",
      startRow: 0,
      endRow: 0,
      startCol: start,
      endCol: end,
    });
    expect(resolveTerminalUrlTap(rows, 80, 0, start + 10)?.url).toBe("https://claude.ai/login");
    expect(resolveTerminalUrlTap(rows, 80, 0, end - 1)?.url).toBe("https://claude.ai/login");
    // Within +/-2 column margin.
    expect(resolveTerminalUrlTap(rows, 80, 0, start - 2)?.url).toBe("https://claude.ai/login");
    expect(resolveTerminalUrlTap(rows, 80, 0, end + 2)?.url).toBe("https://claude.ai/login");
    // Outside forgiveness margin.
    expect(resolveTerminalUrlTap(rows, 80, 0, 0)).toBeNull();
    expect(resolveTerminalUrlTap(rows, 80, 0, line.length)).toBeNull();
  });

  it("joins soft-wrapped 2-line and 3-line OAuth URLs regardless of tapped row", () => {
    const p1 = "https://claude.ai/oauth/authorize?z-m4BDwy4R6MNDWi7";
    const p2 = "87hCKzOjN_Q3c1x05PNtlABd8mAw&state=abc1234567890xyz";
    const p3 = "&code_challenge=xyz";
    const full = p1 + p2 + p3;
    const rows = [row(p1, false), row(p2, true), row(p3, true)];

    for (const r of [0, 1, 2]) {
      const hit = resolveTerminalUrlTap(rows, 51, r, 4);
      expect(hit).toEqual({
        url: full,
        startRow: 0,
        endRow: 2,
        startCol: 0,
        endCol: p3.length,
      });
    }
  });

  it("joins ConPTY hard-wrapped URLs (isWrapped=false) and ignores wrapped prose", () => {
    const p1 = "https://claude.ai/oauth/authorize?z-m4BDwy4R6MNDWi7";
    const p2 = "87hCKzOjN_Q3c1x05PNtlABd8mAw";
    const cols = p1.length; // exact fill
    const rows = [row(p1, false), row(p2, false)];

    expect(resolveTerminalUrlTap(rows, cols, 0, 10)).toEqual({
      url: p1 + p2,
      startRow: 0,
      endRow: 1,
      startCol: 0,
      endCol: p2.length,
    });
    expect(resolveTerminalUrlTap(rows, cols, 1, 5)?.url).toBe(p1 + p2);

    // Trailing single space margin (cols - 1 fill).
    const rowsWithMargin = [row(`${p1} `, false), row(p2, false)];
    expect(resolveTerminalUrlTap(rowsWithMargin, cols + 1, 1, 5)?.url).toBe(p1 + p2);

    // Unrelated hard-wrapped prose above must not hide a URL on the clicked row.
    const prose1 = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWX";
    const prose2 = "Visit https://example.com/ok";
    expect(resolveTerminalUrlTap([row(prose1, false), row(prose2, false)], prose1.length, 1, 10)?.url).toBe(
      "https://example.com/ok",
    );
    expect(resolveTerminalUrlTap([row(prose1, false), row("continuingprose", false)], prose1.length, 0, 5)).toBeNull();
  });

  it("picks the exact URL when multiple URLs share a line", () => {
    const line = "Local: http://localhost:3000  Network: http://192.168.1.5:3000";
    const rows = [row(line)];
    expect(resolveTerminalUrlTap(rows, 80, 0, line.indexOf("localhost"))?.url).toBe(
      "http://localhost:3000",
    );
    expect(resolveTerminalUrlTap(rows, 80, 0, line.indexOf("192.168"))?.url).toBe(
      "http://192.168.1.5:3000",
    );
  });

  it("preserves balanced parens and strips surrounding punctuation and box borders", () => {
    expect(normalizeTerminalUrl("https://en.wikipedia.org/wiki/Foo_(bar)")).toBe(
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    );
    expect(normalizeTerminalUrl("https://example.com/a_(b)).")).toBe(
      "https://example.com/a_(b)",
    );
    expect(normalizeTerminalUrl("│https://example.com/path│")).toBe(
      "https://example.com/path",
    );
    expect(normalizeTerminalUrl("https://example.com/docs,")).toBe("https://example.com/docs");
    expect(normalizeTerminalUrl("https://example.com/docs'\"`>")).toBe(
      "https://example.com/docs",
    );

    const wrappedLine = '(see <https://example.com/a_(b)>, "https://two.test", `https://three.test`)';
    const rows = [row(wrappedLine)];
    expect(resolveTerminalUrlTap(rows, 100, 0, wrappedLine.indexOf("example.com"))?.url).toBe(
      "https://example.com/a_(b)",
    );
    expect(resolveTerminalUrlTap(rows, 100, 0, wrappedLine.indexOf("two.test"))?.url).toBe(
      "https://two.test",
    );
    expect(resolveTerminalUrlTap(rows, 100, 0, wrappedLine.indexOf("three.test"))?.url).toBe(
      "https://three.test",
    );
  });

  it("accepts localhost, IPv4, and IPv6 URLs and rejects unsafe or oversized URLs", () => {
    expect(normalizeTerminalUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeTerminalUrl("http://127.0.0.1:8080/api?x=1#top")).toBe(
      "http://127.0.0.1:8080/api?x=1#top",
    );
    expect(normalizeTerminalUrl("http://0.0.0.0:5173/")).toBe("http://0.0.0.0:5173/");
    expect(normalizeTerminalUrl("http://[::1]:5173/app")).toBe("http://[::1]:5173/app");

    expect(normalizeTerminalUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeTerminalUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeTerminalUrl("data:text/html,hi")).toBeNull();
    expect(normalizeTerminalUrl("intent://scan/#Intent;end")).toBeNull();

    const tooLong = `https://example.com/${"a".repeat(MAX_TERMINAL_URL_LENGTH)}`;
    expect(normalizeTerminalUrl(tooLong)).toBeNull();
  });

  it("rewrites loopback hosts to the paired PC LAN IP only when appropriate", () => {
    expect(rewriteLocalhostUrlForHost("http://localhost:3000/app?foo=bar", "192.168.1.42")).toBe(
      "http://192.168.1.42:3000/app?foo=bar",
    );
    expect(rewriteLocalhostUrlForHost("http://127.0.0.1:5173", "10.0.0.8")).toBe(
      "http://10.0.0.8:5173/",
    );
    expect(rewriteLocalhostUrlForHost("http://0.0.0.0:8000/docs", "192.168.0.5")).toBe(
      "http://192.168.0.5:8000/docs",
    );
    expect(rewriteLocalhostUrlForHost("http://[::1]:5173/app", "192.168.1.42")).toBe(
      "http://192.168.1.42:5173/app",
    );

    expect(rewriteLocalhostUrlForHost("https://claude.ai/oauth/authorize", "192.168.1.42")).toBeNull();
    expect(rewriteLocalhostUrlForHost("http://localhost:3000", undefined)).toBeNull();
    expect(rewriteLocalhostUrlForHost("http://localhost:3000", "")).toBeNull();
    expect(rewriteLocalhostUrlForHost("http://localhost:3000", "127.0.0.1")).toBeNull();
  });
});
