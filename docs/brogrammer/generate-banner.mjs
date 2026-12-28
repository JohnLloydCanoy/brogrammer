import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Exact palette tokens from bro-mobile/src/components/ui/tokens.ts & constants/homeThemes.ts
const THEMES = {
  inkGrid: {
    id: "inkGrid",
    label: "INK GRID",
    canvas: "#111111",
    well: "#191919",
    card: "#1F1F1F",
    borderSubtle: "#2B2B2B",
    borderDefault: "#3D3D3D",
    borderStrong: "#7A7A7A",
    borderAccent: "#EFEFEF",
    gridLine: "rgba(239, 239, 239, 0.045)",
    textPrimary: "#F0F0F0",
    textSecondary: "#C7C7C7",
    textMuted: "#9E9E9E",
    accent: "#EFEFEF",
    onAccent: "#111111",
    gorillaFill: "#EFEFEF",
    focus: "#60A5FA",
    success: "#22C55E",
    successText: "#86EFAC",
    vapor: "#7A7A7A",
  },
  kongGrid: {
    id: "kongGrid",
    label: "KONG GRID",
    canvas: "#0B0C0B",
    well: "#131513",
    card: "#1B1E1B",
    borderSubtle: "#262A26",
    borderDefault: "#383E38",
    borderStrong: "#747C73",
    borderAccent: "#9CF55B",
    gridLine: "rgba(156, 245, 91, 0.075)",
    textPrimary: "#F2F2EE",
    textSecondary: "#C8CCC6",
    textMuted: "#9EA49C",
    accent: "#9CF55B",
    onAccent: "#0B1206",
    gorillaFill: "#9CF55B",
    focus: "#5CE1E6",
    success: "#9CF55B",
    successText: "#B8FA85",
    vapor: "#747C73",
  },
};

// Exact 16x18 Pixel Gorilla trace from bro-mobile/src/services/ui/homeHeroLoop.ts
const LOOK_OUTLINE_RECTS = [
  [5, 0, 6, 1],
  [4, 1, 1, 1],
  [11, 1, 1, 1],
  [3, 2, 1, 1],
  [12, 2, 1, 1],
  [2, 3, 1, 1],
  [13, 3, 1, 1],
  [1, 4, 1, 3],
  [14, 4, 1, 3],
  [0, 7, 2, 4],
  [14, 7, 2, 4],
  [1, 11, 1, 4],
  [14, 11, 1, 4],
  [2, 15, 1, 1],
  [13, 15, 1, 1],
  [3, 16, 1, 1],
  [12, 16, 1, 1],
  [4, 17, 8, 1],
];

const LOOK_FACE_RECTS = [
  [4, 6, 2, 1],
  [10, 6, 2, 1],
  [3, 7, 10, 1],
  [3, 8, 1, 1],
  [12, 8, 1, 1],
  [3, 9, 2, 1],
  [7, 9, 2, 1],
  [11, 9, 2, 1],
  [4, 10, 8, 1],
  [5, 11, 1, 1],
  [7, 11, 2, 1],
  [10, 11, 1, 1],
  [4, 12, 8, 2],
  [5, 15, 6, 1],
];

// Stepped skyline heights from bro-mobile/src/services/ui/homeWaveSkyline.ts
const STATIC_HEIGHTS = [
  1, 2, 2, 3, 4, 3, 1, 2, 3, 4, 4, 5, 5, 4, 3, 1, 2, 3, 4, 4, 3, 3, 1, 2, 2, 3, 3, 2, 1,
];

function parseArgs(argv) {
  const opts = {
    version: "v0.4.0a",
    date: "2026-12-16",
    title: "BROGRAMMER",
    description: "Voice-controlled mobile-to-laptop coding bridge over local Wi-Fi.",
    theme: "inkGrid",
    out: path.join(__dirname, "banner.svg"),
    preview: false,
    previewOut: path.join(__dirname, "preview.html"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--version" && argv[i + 1]) opts.version = argv[++i];
    else if (arg === "--date" && argv[i + 1]) opts.date = argv[++i];
    else if (arg === "--title" && argv[i + 1]) opts.title = argv[++i];
    else if (arg === "--description" && argv[i + 1]) opts.description = argv[++i];
    else if (arg === "--theme" && argv[i + 1]) opts.theme = argv[++i];
    else if (arg === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (arg === "--preview") opts.preview = true;
    else if (arg === "--preview-out" && argv[i + 1]) opts.previewOut = path.resolve(argv[++i]);
  }
  if (!Object.hasOwn(THEMES, opts.theme)) {
    throw new Error(`Unknown theme "${opts.theme}". Expected one of: ${Object.keys(THEMES).join(", ")}`);
  }
  return opts;
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function renderPixelRects(rects, offsetX, offsetY, cell) {
  return rects
    .map(
      ([x, y, w, h]) =>
        `<rect x="${offsetX + x * cell}" y="${offsetY + y * cell}" width="${w * cell}" height="${h * cell}"/>`,
    )
    .join("");
}

function buildDefs(idPrefix, t) {
  return `
  <defs>
    <clipPath id="${idPrefix}-clip">
      <rect x="0" y="0" width="1200" height="360" rx="4" ry="4"/>
    </clipPath>
    <pattern id="${idPrefix}-grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${t.gridLine}" stroke-width="1"/>
    </pattern>
  </defs>`;
}

function buildStyles(idPrefix) {
  return `
  <style>
    .${idPrefix}-sans {
      font-family: "IBM Plex Sans", "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .${idPrefix}-mono {
      font-family: "JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, ui-monospace, monospace;
    }
    .${idPrefix}-face {
      animation: ${idPrefix}-look 4.4s steps(1, end) infinite;
    }
    .${idPrefix}-cursor {
      animation: ${idPrefix}-blink 1.1s steps(1, end) infinite;
    }
    .${idPrefix}-spark {
      animation: ${idPrefix}-pulse 3.2s steps(1, end) infinite;
    }
    @keyframes ${idPrefix}-look {
      0%, 19% { transform: translateX(0px); }
      20%, 44% { transform: translateX(9px); }
      45%, 64% { transform: translateX(0px); }
      65%, 84% { transform: translateX(-9px); }
      85%, 100% { transform: translateX(0px); }
    }
    @keyframes ${idPrefix}-blink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0.15; }
    }
    @keyframes ${idPrefix}-pulse {
      0%, 49% { opacity: 0.85; }
      50%, 100% { opacity: 0.28; }
    }
    @media (prefers-reduced-motion: reduce) {
      .${idPrefix}-face, .${idPrefix}-cursor, .${idPrefix}-spark {
        animation: none;
      }
    }
  </style>`;
}

function buildBackground(idPrefix, t) {
  const cols = 60;
  const colW = 20;
  const baseY = 342;
  const stepH = 7;

  const skylineCells = [];
  for (let i = 0; i < cols; i += 1) {
    const h = STATIC_HEIGHTS[i % STATIC_HEIGHTS.length];
    const x = i * colW;
    const y = baseY - h * stepH;
    skylineCells.push(
      `<rect x="${x}" y="${y}" width="${colW}" height="${stepH}" fill="${t.borderDefault}"/>`,
    );
    if (h >= 4 && i % 2 === 0) {
      skylineCells.push(
        `<rect x="${x + 4}" y="${y - stepH}" width="${colW - 8}" height="${stepH}" fill="${t.borderSubtle}" opacity="0.9"/>`,
      );
    }
  }

  // Sparse vapor squares above the horizon echoing PixelWaveDock
  const vapor = [
    [104, 294, 5, 0.32],
    [164, 282, 4, 0.22],
    [252, 298, 6, 0.3],
    [438, 296, 5, 0.24],
    [682, 290, 4, 0.2],
    [872, 294, 6, 0.32],
    [1036, 284, 5, 0.26],
    [1128, 296, 4, 0.22],
  ]
    .map(
      ([x, y, s, op]) =>
        `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${t.vapor}" opacity="${op}"/>`,
    )
    .join("");

  return `
  <g id="${idPrefix}-bg">
    <rect x="0" y="0" width="1200" height="360" fill="${t.canvas}"/>
    <rect x="0" y="0" width="1200" height="360" fill="url(#${idPrefix}-grid)"/>

    <!-- Recessed bottom horizon floor -->
    <rect x="0" y="342" width="1200" height="18" fill="${t.well}"/>

    <!-- Subtle top hairline accents & corner registration ticks -->
    <rect x="0" y="0" width="1200" height="3" fill="${t.borderAccent}"/>
    <g fill="${t.borderStrong}" opacity="0.55">
      <rect x="24" y="24" width="10" height="2"/>
      <rect x="24" y="24" width="2" height="10"/>
      <rect x="1166" y="24" width="10" height="2"/>
      <rect x="1174" y="24" width="2" height="10"/>
    </g>

    <!-- Stepped pixel horizon matching PixelWaveDock -->
    <g shape-rendering="crispEdges">
      <g class="${idPrefix}-spark">${vapor}</g>
      ${skylineCells.join("")}
    </g>
  </g>`;
}

function buildMascotStage(idPrefix, t) {
  const frameX = 88;
  const frameY = 58;
  const frameW = 244;
  const frameH = 224;
  const cell = 9;
  const gorillaW = 16 * cell;
  const gorillaH = 18 * cell;
  const gorillaX = frameX + (frameW - gorillaW) / 2;
  const gorillaY = frameY + 28 + (frameH - 28 - gorillaH) / 2;

  return `
  <g id="${idPrefix}-mascot">
    <!-- Hard 6px pixel offset shadow (zero blur, per DESIGN.md) -->
    <rect x="${frameX + 6}" y="${frameY + 6}" width="${frameW}" height="${frameH}" rx="2" fill="${t.borderAccent}"/>

    <!-- Single 1px framed matte well stage -->
    <rect x="${frameX}" y="${frameY}" width="${frameW}" height="${frameH}" rx="2" fill="${t.well}" stroke="${t.borderDefault}" stroke-width="1"/>

    <!-- Minimalist top strip inside stage -->
    <rect x="${frameX + 12}" y="${frameY + 12}" width="6" height="6" fill="${t.success}"/>
    <rect x="${frameX + 22}" y="${frameY + 12}" width="6" height="6" fill="${t.focus}"/>
    <rect x="${frameX + 32}" y="${frameY + 12}" width="6" height="6" fill="${t.borderDefault}"/>
    <text x="${frameX + frameW - 12}" y="${frameY + 19}" text-anchor="end" fill="${t.textMuted}" font-size="10.5" font-weight="600" letter-spacing="0.8" class="${idPrefix}-mono">UNIT://01</text>
    <line x1="${frameX}" y1="${frameY + 28}" x2="${frameX + frameW}" y2="${frameY + 28}" stroke="${t.borderSubtle}" stroke-width="1"/>

    <!-- Official 16x18 Pixel Gorilla mascot -->
    <g fill="${t.gorillaFill}" shape-rendering="crispEdges">
      ${renderPixelRects(LOOK_OUTLINE_RECTS, gorillaX, gorillaY, cell)}
      <g class="${idPrefix}-face">
        ${renderPixelRects(LOOK_FACE_RECTS, gorillaX, gorillaY, cell)}
      </g>
    </g>

    <!-- Crisp focus pixel corner marker -->
    <rect x="${frameX - 3}" y="${frameY - 3}" width="6" height="6" fill="${t.focus}"/>
    <rect x="${frameX + frameW - 3}" y="${frameY + frameH - 3}" width="6" height="6" fill="${t.focus}"/>
  </g>`;
}

function buildTypography(idPrefix, t, { title, description, version, date }) {
  const x = 404;
  const safeTitle = escapeXml(title);
  const safeDesc = escapeXml(description);
  const safeVersion = escapeXml(version);
  const safeDate = escapeXml(date);

  const kickerText = "OFFLINE VOICE  //  LOCAL WI-FI";
  const kickerW = 296;
  const versionLabel = `[ ${safeVersion} ]`;
  const versionW = Math.max(122, 46 + version.length * 10.5);
  const dateX = x + versionW + 12;
  const dateLabel = `// ${safeDate}`;
  const dateW = Math.max(152, 48 + date.length * 9.8);

  return `
  <g id="${idPrefix}-copy">
    <!-- Top-right technical delimiter motif -->
    <text x="1116" y="76" text-anchor="end" fill="${t.textMuted}" font-size="12" font-weight="600" letter-spacing="2" class="${idPrefix}-mono">× × ×</text>

    <!-- Vertical architectural divider -->
    <line x1="368" y1="58" x2="368" y2="282" stroke="${t.borderSubtle}" stroke-width="1"/>

    <!-- Bracketed kicker badge -->
    <rect x="${x}" y="58" width="${kickerW}" height="28" rx="2" fill="${t.well}" stroke="${t.borderDefault}" stroke-width="1"/>
    <rect x="${x + 12}" y="68" width="8" height="8" fill="${t.success}"/>
    <text x="${x + 28}" y="76.5" fill="${t.textSecondary}" font-size="11.5" font-weight="600" letter-spacing="1.2" class="${idPrefix}-mono">${kickerText}</text>

    <!-- Main wordmark -->
    <text x="${x - 2}" y="160" fill="${t.textPrimary}" font-size="74" font-weight="800" letter-spacing="4" class="${idPrefix}-sans">${safeTitle}</text>

    <!-- Restrained accent rule + single focus pixel + terminal cursor -->
    <rect x="${x}" y="182" width="160" height="6" fill="${t.accent}"/>
    <rect x="${x + 168}" y="182" width="18" height="6" fill="${t.focus}"/>
    <rect x="${x + 194}" y="182" width="8" height="6" fill="${t.borderStrong}" class="${idPrefix}-cursor"/>

    <!-- Description -->
    <text x="${x}" y="224" fill="${t.textSecondary}" font-size="20" font-weight="400" class="${idPrefix}-sans">${safeDesc}</text>

    <!-- Version tag (inverted high-contrast primary block) -->
    <rect x="${x}" y="246" width="${versionW}" height="36" rx="2" fill="${t.accent}"/>
    <text x="${x + versionW / 2}" y="269.5" text-anchor="middle" fill="${t.onAccent}" font-size="14" font-weight="700" letter-spacing="0.6" class="${idPrefix}-mono">${versionLabel}</text>

    <!-- Date tag -->
    <rect x="${dateX}" y="246" width="${dateW}" height="36" rx="2" fill="${t.well}" stroke="${t.borderDefault}" stroke-width="1"/>
    <text x="${dateX + dateW / 2}" y="269.5" text-anchor="middle" fill="${t.textSecondary}" font-size="14" font-weight="600" letter-spacing="0.4" class="${idPrefix}-mono">${dateLabel}</text>

    <!-- Right-aligned theme label -->
    <text x="1116" y="269.5" text-anchor="end" fill="${t.textMuted}" font-size="11.5" font-weight="600" letter-spacing="1.2" class="${idPrefix}-mono">THEME: ${t.label}</text>
  </g>`;
}

export function renderBannerSvg(opts, idSuffix = "") {
  const themeKey = opts.theme && Object.hasOwn(THEMES, opts.theme) ? opts.theme : "inkGrid";
  const t = THEMES[themeKey];
  const idPrefix = idSuffix ? `bro-${themeKey}-${idSuffix}` : `bro-${themeKey}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 360" width="1200" height="360" role="img" aria-label="${escapeXml(opts.title)} — ${escapeXml(opts.description)} (${escapeXml(opts.version)}, ${escapeXml(opts.date)}, ${t.label})">${buildDefs(idPrefix, t)}${buildStyles(idPrefix)}
  <g clip-path="url(#${idPrefix}-clip)">${buildBackground(idPrefix, t)}${buildMascotStage(idPrefix, t)}${buildTypography(idPrefix, t, opts)}
  </g>
  <rect x="0.5" y="0.5" width="1199" height="359" rx="4" ry="4" fill="none" stroke="${t.borderDefault}" stroke-width="1"/>
</svg>
`;
}

function renderPreviewHtml(opts) {
  const inkDarkSvg = renderBannerSvg({ ...opts, theme: "inkGrid" }, "dark");
  const inkLightSvg = renderBannerSvg({ ...opts, theme: "inkGrid" }, "light");
  const kongDarkSvg = renderBannerSvg({ ...opts, theme: "kongGrid" }, "dark");
  const kongLightSvg = renderBannerSvg({ ...opts, theme: "kongGrid" }, "light");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Brogrammer Banner Preview</title>
    <style>
      :root {
        color-scheme: dark;
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        font-family: "IBM Plex Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
        background: #0d1117;
        color: #e6edf3;
        padding: 28px 24px 48px;
      }
      .shell {
        max-width: 1088px;
        margin: 0 auto;
        display: grid;
        gap: 20px;
      }
      .topbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 16px;
        background: #161b22;
        border: 1px solid #30363d;
        border-radius: 6px;
      }
      .topbar h1 {
        margin: 0;
        font-size: 14px;
        font-family: "JetBrains Mono", Consolas, ui-monospace, monospace;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .controls {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .controls button {
        appearance: none;
        border: 1px solid #3d444d;
        background: #21262d;
        color: #e6edf3;
        padding: 6px 12px;
        border-radius: 4px;
        font: 600 12px/1.2 "JetBrains Mono", Consolas, ui-monospace, monospace;
        cursor: pointer;
      }
      .controls button[aria-pressed="true"] {
        background: #efefef;
        border-color: #efefef;
        color: #111111;
      }
      .card {
        padding: 24px;
        border-radius: 8px;
        display: grid;
        gap: 14px;
      }
      .dark {
        background: #0d1117;
        border: 1px solid #30363d;
      }
      .light {
        background: #ffffff;
        color: #1f2328;
        border: 1px solid #d0d7de;
      }
      .card h2 {
        margin: 0;
        font-size: 12px;
        font-family: "JetBrains Mono", Consolas, ui-monospace, monospace;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        opacity: 0.78;
      }
      .banner svg,
      .banner img {
        width: 100%;
        height: auto;
        display: block;
      }
      .hidden {
        display: none;
      }
      .note {
        margin: 0;
        font-size: 13px;
        color: #8b949e;
      }
      .note code {
        color: #e6edf3;
        background: #161b22;
        padding: 2px 6px;
        border-radius: 4px;
        border: 1px solid #30363d;
      }
    </style>
  </head>
  <body>
    <main class="shell">
      <header class="topbar">
        <h1>// Brogrammer Banner Preview (SVG unchanged)</h1>
        <div class="controls" role="group" aria-label="Theme switcher">
          <button type="button" data-theme="inkGrid" aria-pressed="true">Ink Grid (Default)</button>
          <button type="button" data-theme="kongGrid" aria-pressed="false">Kong Grid</button>
          <button type="button" data-theme="both" aria-pressed="false">Compare Both</button>
        </div>
      </header>

      <section class="card dark" data-group="inkGrid">
        <h2>New · Ink Grid — GitHub Dark Preview</h2>
        <div class="banner">${inkDarkSvg}</div>
      </section>

      <section class="card light" data-group="inkGrid">
        <h2>New · Ink Grid — GitHub Light Preview</h2>
        <div class="banner">${inkLightSvg}</div>
      </section>

      <section class="card dark hidden" data-group="kongGrid">
        <h2>New · Kong Grid — GitHub Dark Preview</h2>
        <div class="banner">${kongDarkSvg}</div>
      </section>

      <section class="card light hidden" data-group="kongGrid">
        <h2>New · Kong Grid — GitHub Light Preview</h2>
        <div class="banner">${kongLightSvg}</div>
      </section>

      <section class="card dark">
        <h2>Current banner.svg (Unchanged)</h2>
        <div class="banner">
          <img src="./banner.svg" alt="Current Brogrammer banner" />
        </div>
      </section>

      <p class="note">
        Once approved, update <code>docs/brogrammer/banner.svg</code> with:
        <code>node docs/brogrammer/generate-banner.mjs</code>
        (or add <code>--theme kongGrid</code>).
      </p>
    </main>

    <script>
      const buttons = document.querySelectorAll("[data-theme]");
      const groups = document.querySelectorAll("[data-group]");
      for (const btn of buttons) {
        btn.addEventListener("click", () => {
          const selected = btn.getAttribute("data-theme");
          for (const b of buttons) {
            b.setAttribute("aria-pressed", String(b === btn));
          }
          for (const g of groups) {
            const match = selected === "both" || g.getAttribute("data-group") === selected;
            g.classList.toggle("hidden", !match);
          }
        });
      }
    </script>
  </body>
</html>
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.preview) {
    const html = renderPreviewHtml(opts);
    fs.mkdirSync(path.dirname(opts.previewOut), { recursive: true });
    fs.writeFileSync(opts.previewOut, html, "utf8");
    process.stdout.write(`Generated preview ${opts.previewOut} (${Buffer.byteLength(html, "utf8")} bytes)\n`);
    return;
  }
  const svg = renderBannerSvg(opts);
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, svg, "utf8");
  process.stdout.write(`Generated ${opts.out} (${Buffer.byteLength(svg, "utf8")} bytes)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
