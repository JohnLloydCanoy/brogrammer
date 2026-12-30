import { Buffer } from "buffer";
import { DEFAULT_UI_THEME, resolveHomeTheme } from "../constants/homeThemes";
import {
  MAX_EMBEDDED_MD_ASSETS,
  buildMarkdownPreviewHtml,
  encodeAssetDataUri,
  extractRelativeMarkdownImagePaths,
  renderMarkdownToSafeHtml,
  resolveRelativeMarkdownAssetPath,
} from "../services/session/markdownPreview";

describe("markdownPreview", () => {
  test("resolves relative asset paths safely and rejects external or escaping paths", () => {
    expect(resolveRelativeMarkdownAssetPath("README.md", "assets/Banner/hero.svg")).toBe(
      "assets/Banner/hero.svg",
    );
    expect(resolveRelativeMarkdownAssetPath("docs/README.md", "../assets/my%20logo.png?raw=true#top")).toBe(
      "assets/my logo.png",
    );
    expect(resolveRelativeMarkdownAssetPath("docs/README.md", "./img.webp")).toBe("docs/img.webp");

    expect(resolveRelativeMarkdownAssetPath("docs/README.md", "../../outside.png")).toBeNull();
    expect(resolveRelativeMarkdownAssetPath("README.md", "/abs.png")).toBeNull();
    expect(resolveRelativeMarkdownAssetPath("README.md", "C:\\win\\a.png")).toBeNull();
    expect(resolveRelativeMarkdownAssetPath("README.md", "https://img.shields.io/badge/a-b")).toBeNull();
    expect(resolveRelativeMarkdownAssetPath("README.md", "data:image/png;base64,abc")).toBeNull();
    expect(resolveRelativeMarkdownAssetPath("README.md", "javascript:alert(1)")).toBeNull();
  });

  test("extracts deduplicated relative image paths while skipping code blocks and capping count", () => {
    const md = [
      "![Hero](assets/hero.png)",
      "![Hero dup](assets/hero.png)",
      '<img src="./assets/banner.svg" alt="Banner" />',
      '<picture><source srcset="assets/dark.png 2x, assets/light.png 1x" /></picture>',
      '<img src="https://img.shields.io/badge/ok-green" />',
      "```md",
      "![Ignore me](assets/ignored.png)",
      '<img src="assets/ignored2.svg" />',
      "```",
      "`![Inline ignored](assets/inline.png)`",
    ].join("\n");

    expect(extractRelativeMarkdownImagePaths(md, "README.md")).toEqual([
      "assets/hero.png",
      "assets/banner.svg",
      "assets/dark.png",
      "assets/light.png",
    ]);

    const many = Array.from({ length: MAX_EMBEDDED_MD_ASSETS + 10 }, (_, i) => `![${i}](img${i}.png)`).join("\n");
    expect(extractRelativeMarkdownImagePaths(many, "README.md")).toHaveLength(MAX_EMBEDDED_MD_ASSETS);
  });

  test("encodes raster base64 and sanitized SVG data URIs and rejects unsafe/text files", () => {
    expect(
      encodeAssetDataUri({
        path: "a.png",
        content: "iVBORw0KGgo=",
        mime_type: "image/png",
        size_bytes: 8,
        encoding: "base64",
      }),
    ).toBe("data:image/png;base64,iVBORw0KGgo=");

    const svgUri = encodeAssetDataUri({
      path: "b.svg",
      content: '<svg viewBox="0 0 10 10" onload="alert(1)"><script>x()</script><rect width="10" height="10"/></svg>',
      mime_type: "image/svg+xml",
      size_bytes: 90,
      encoding: "utf-8",
    });
    expect(svgUri).not.toBeNull();
    expect(svgUri?.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const decoded = Buffer.from(svgUri!.split(",", 2)[1], "base64").toString("utf-8");
    expect(decoded).not.toContain("<script");
    expect(decoded).not.toContain("onload=");
    expect(decoded).toContain("<rect");

    expect(
      encodeAssetDataUri({
        path: "notes.txt",
        content: "hello",
        mime_type: "text/plain",
        size_bytes: 5,
        encoding: "utf-8",
      }),
    ).toBeNull();
    expect(
      encodeAssetDataUri({
        path: "bad.svg",
        content: "<div>not svg</div>",
        mime_type: "image/svg+xml",
        size_bytes: 18,
      }),
    ).toBeNull();
  });

  test("renders GitHub profile README HTML, local SVG, remote badges, tables, and _italic_ safely", () => {
    const readme = [
      '<p align="center">',
      '  <img src="assets/Banner/banner.svg" alt="Banner" width="600" />',
      "</p>",
      "",
      '<p align="center">',
      '  <a href="https://github.com/example"><img src="https://img.shields.io/badge/ok-green" alt="Badge" /></a>',
      "</p>",
      "",
      "<table>",
      "  <thead><tr><th>Project</th><th>Status</th></tr></thead>",
      "  <tbody><tr><td>Brogrammer</td><td>_Coming soon._ Use snake_case_id</td></tr></tbody>",
      "</table>",
      "",
      "<details><summary>More info</summary>",
      "",
      "Inside _details_ text.",
      "</details>",
      "",
      "| Col A | Col B |",
      "| :--- | ---: |",
      "| `code_val` | ~~old~~ _new_ |",
      "",
      '<script>alert("xss")</script>',
      '<iframe src="https://evil.test"></iframe>',
      '<p onclick="evil()" style="color:red"><a href="javascript:alert(1)">Bad Link</a></p>',
      '<img src="http://insecure.test/a.png" alt="Insecure" />',
      '<img src="missing/local.png" alt="Missing" />',
    ].join("\n");

    const assets = {
      "assets/Banner/banner.svg": "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    };
    const html = renderMarkdownToSafeHtml(readme, "README.md", assets);

    // Embedded HTML renders as elements, not escaped text.
    expect(html).toContain('<p align="center">');
    expect(html).toContain('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="Banner" width="600" />');
    expect(html).toContain('<a href="https://github.com/example"><img src="https://img.shields.io/badge/ok-green" alt="Badge" /></a>');
    expect(html).toContain('<div class="table-wrap"><table>');
    expect(html).toContain("<th>Project</th>");
    expect(html).toContain("<em>Coming soon.</em>");
    expect(html).toContain("snake_case_id");
    expect(html).toContain("<details><summary>More info</summary>");
    expect(html).toContain('<td align="left"><code>code_val</code></td>');
    expect(html).toContain('<td align="right"><del>old</del> <em>new</em></td>');

    // XSS vectors and disallowed schemes/attrs stripped.
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<iframe/i);
    expect(html).not.toContain("onclick=");
    expect(html).not.toContain("style=");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("http://insecure.test");
    expect(html).not.toContain("missing/local.png");
    expect(html).toContain('alt="Missing"');
  });

  test("builds CSP-locked themed HTML honoring allowRemoteImages flag", () => {
    const palette = resolveHomeTheme(DEFAULT_UI_THEME);
    const remoteHtml = buildMarkdownPreviewHtml({
      markdown: "# Hello\n\n_World_",
      mdFilePath: "README.md",
      palette,
      allowRemoteImages: true,
      bottomPaddingPx: 40,
    });
    expect(remoteHtml).toContain("default-src 'none'; style-src 'unsafe-inline'; img-src data: https:;");
    expect(remoteHtml).toContain(palette.canvas);
    expect(remoteHtml).toContain("<h1>Hello</h1>");
    expect(remoteHtml).toContain("<em>World</em>");
    expect(remoteHtml).toContain("40px");

    const localOnlyHtml = buildMarkdownPreviewHtml({
      markdown: "# Local",
      mdFilePath: "README.md",
      palette,
      allowRemoteImages: false,
    });
    expect(localOnlyHtml).toContain("default-src 'none'; style-src 'unsafe-inline'; img-src data:;");
  });
});
