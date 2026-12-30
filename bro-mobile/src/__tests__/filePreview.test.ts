jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  buildSvgPreviewHtml,
  canToggleFilePreview,
  cycleSvgBackdrop,
  detectFilePreviewKind,
  formatFileByteSize,
  formatRawCodeLines,
  getDefaultFileViewMode,
  parseSvgDimensions,
  sanitizeSvgMarkup,
  shouldReloadPreviewForProjectUpdate,
  splitParentAndFileName,
} from "../services/session/filePreview";
import { fetchFileContent } from "../services/network/api";
import type { PairingQR, ProjectFilesUpdatedMessage } from "../types/protocol";

describe("filePreview helpers", () => {
  test("detects preview kinds and defaults by extension or mime type", () => {
    expect(detectFilePreviewKind("docs/README.md")).toBe("markdown");
    expect(detectFilePreviewKind("NOTES.MARKDOWN")).toBe("markdown");
    expect(detectFilePreviewKind("doc", "text/markdown; charset=utf-8")).toBe("markdown");
    expect(detectFilePreviewKind("assets/logo.svg")).toBe("svg");
    expect(detectFilePreviewKind("icon", "image/svg+xml")).toBe("svg");
    expect(detectFilePreviewKind("src/index.ts", "text/typescript")).toBe("text");

    expect(getDefaultFileViewMode("markdown")).toBe("preview");
    expect(getDefaultFileViewMode("svg")).toBe("preview");
    expect(getDefaultFileViewMode("text")).toBe("raw");
    expect(canToggleFilePreview("markdown")).toBe(true);
    expect(canToggleFilePreview("svg")).toBe(true);
    expect(canToggleFilePreview("text")).toBe(false);
  });

  test("cycles SVG backdrop and formats byte sizes and paths", () => {
    expect(cycleSvgBackdrop("dark")).toBe("light");
    expect(cycleSvgBackdrop("light")).toBe("checkerboard");
    expect(cycleSvgBackdrop("checkerboard")).toBe("dark");

    expect(formatFileByteSize(512)).toBe("512 B");
    expect(formatFileByteSize(2048)).toBe("2.0 KB");
    expect(formatFileByteSize(15360)).toBe("15 KB");
    expect(formatFileByteSize(-5)).toBe("0 B");

    expect(splitParentAndFileName("README.md")).toEqual({
      fileName: "README.md",
      parentDir: "",
    });
    expect(splitParentAndFileName("bro-mobile/assets/icon.svg")).toEqual({
      fileName: "icon.svg",
      parentDir: "bro-mobile/assets",
    });
  });

  test("sanitizes valid SVG and strips XSS vectors", () => {
    const dirty = `<?xml version="1.0"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg viewBox="0 0 128 64" onload="alert(1)" onclick='evil()'>
  <style>@import url(https://evil.test/x.css); .a { fill: red; background: url(https://evil.test/bg.png); }</style>
  <script>alert("xss")</script>
  <foreignObject width="10" height="10"><div>hi</div></foreignObject>
  <iframe src="https://evil.test"></iframe>
  <a xlink:href="javascript:alert(1)"><circle cx="10" cy="10" r="8" class="a" /></a>
</svg>`;

    const result = sanitizeSvgMarkup(dirty);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.svg).not.toMatch(/<script/i);
    expect(result.svg).not.toMatch(/<foreignObject/i);
    expect(result.svg).not.toMatch(/<iframe/i);
    expect(result.svg).not.toMatch(/onload=/i);
    expect(result.svg).not.toMatch(/onclick=/i);
    expect(result.svg).not.toMatch(/javascript:/i);
    expect(result.svg).not.toMatch(/@import/i);
    expect(result.svg).not.toMatch(/https:\/\/evil\.test/i);
    expect(result.svg).toContain("<circle");
    expect(result.dimensions).toEqual({
      viewBox: "0 0 128 64",
      label: "128 × 64",
    });
  });

  test("rejects empty or malformed SVG with explicit errors", () => {
    expect(sanitizeSvgMarkup("").ok).toBe(false);
    expect(sanitizeSvgMarkup("<div>not an svg</div>").ok).toBe(false);
    expect(sanitizeSvgMarkup('<svg viewBox="0 0 10 10"><rect />').ok).toBe(false);
    expect(parseSvgDimensions('<svg width="48px" height="24px"></svg>').label).toBe("48px × 24px");
  });

  test("builds CSP-locked zoomable HTML for each backdrop", () => {
    const svg = '<svg viewBox="0 0 32 32"><rect width="32" height="32"/></svg>';
    const darkHtml = buildSvgPreviewHtml(svg, "dark");
    const lightHtml = buildSvgPreviewHtml(svg, "light");
    const gridHtml = buildSvgPreviewHtml(svg, "checkerboard");

    expect(darkHtml).toContain("Content-Security-Policy");
    expect(darkHtml).toContain("default-src 'none'");
    expect(darkHtml).toContain("user-scalable=yes");
    expect(darkHtml).toContain("#0f1115");
    expect(darkHtml).toContain("width: 100%; height: auto;");
    expect(lightHtml).toContain("#f8fafc");
    expect(gridHtml).toContain("linear-gradient(45deg");
  });

  test("formats raw lines with CRLF normalization and gutter digits", () => {
    const formatted = formatRawCodeLines("a\r\nbb\r\nccc");
    expect(formatted).toEqual({
      lines: ["a", "bb", "ccc"],
      gutterDigits: 2,
      maxLineLength: 3,
    });
    expect(formatRawCodeLines("").lines).toEqual([""]);
  });

  test("fetchFileContent encodes path, attaches Bearer auth, and propagates errors", async () => {
    const qr: PairingQR = {
      ip: "192.168.1.10",
      port: 8765,
      key: "a".repeat(64),
    };
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        path: "docs/a b.md",
        content: "# Hi\n",
        mime_type: "text/markdown",
        size_bytes: 5,
      }),
    }) as unknown as typeof fetch;

    const data = await fetchFileContent(qr, "docs/a b.md", 5000, mockFetch);
    expect(data.path).toBe("docs/a b.md");
    expect(mockFetch).toHaveBeenCalledWith(
      "http://192.168.1.10:8765/file?path=docs%2Fa%20b.md",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: `Bearer ${qr.key}`,
        }),
      }),
    );

    const failFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 413,
      json: async () => ({ detail: "File exceeds 512 KiB preview limit." }),
    }) as unknown as typeof fetch;
    await expect(fetchFileContent(qr, "big.log", 5000, failFetch)).rejects.toThrow(
      "File exceeds 512 KiB preview limit.",
    );

    const imgFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        path: "assets/img.png",
        content: "aGVsbG8=",
        mime_type: "image/png",
        size_bytes: 5,
        encoding: "base64",
      }),
    }) as unknown as typeof fetch;
    const imgData = await fetchFileContent(qr, "assets/img.png", {
      allowImages: true,
      fetchFn: imgFetch,
    });
    expect(imgData.encoding).toBe("base64");
    expect(imgFetch).toHaveBeenCalledWith(
      "http://192.168.1.10:8765/file?path=assets%2Fimg.png&allow_images=true",
      expect.objectContaining({ method: "GET" }),
    );
  });

  test("shouldReloadPreviewForProjectUpdate handles normalization, assets, and truncation", () => {
    const baseUpdate: ProjectFilesUpdatedMessage = {
      type: "project_files_updated",
      seq: 5,
      project: "brogrammer",
      changed_paths: ["src\\app.ts", "./docs/diagram.png"],
      changed_count: 2,
      timestamp: "2026-12-30T10:30:00Z",
    };

    expect(shouldReloadPreviewForProjectUpdate("src/app.ts", null)).toBe(false);
    expect(shouldReloadPreviewForProjectUpdate("./src/app.ts", baseUpdate)).toBe(true);
    expect(shouldReloadPreviewForProjectUpdate("README.md", baseUpdate)).toBe(false);
    expect(
      shouldReloadPreviewForProjectUpdate("docs/guide.md", baseUpdate, ["docs/diagram.png"]),
    ).toBe(true);

    const truncated: ProjectFilesUpdatedMessage = {
      ...baseUpdate,
      changed_paths: ["other.ts"],
      changed_count: 250,
    };
    expect(shouldReloadPreviewForProjectUpdate("README.md", truncated)).toBe(true);
  });
});
