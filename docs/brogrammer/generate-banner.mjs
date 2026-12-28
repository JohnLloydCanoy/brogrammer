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
    dangerMuted: "#331414",
    dangerBorder: "#F87171",
    dangerText: "#FCA5A5",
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
    dangerMuted: "#341315",
    dangerBorder: "#F87171",
    dangerText: "#FCA5A5",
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

// Scene 2: 44x24 Typing at Desk + ERROR! Speech Bubble from homeHeroLoop.ts
const TYPE_GORILLA_RECTS = [
  [7, 3, 6, 1], [6, 4, 1, 1], [13, 4, 1, 1], [5, 5, 1, 1], [14, 5, 1, 1],
  [4, 6, 1, 2], [15, 6, 1, 2], [3, 8, 2, 3], [15, 8, 2, 3], [4, 11, 1, 3],
  [15, 11, 1, 3], [6, 7, 2, 1], [12, 7, 2, 1], [6, 8, 8, 1], [6, 9, 1, 1],
  [13, 9, 1, 1], [6, 10, 2, 1], [9, 10, 2, 1], [12, 10, 2, 1], [7, 11, 6, 1],
  [7, 12, 1, 1], [9, 12, 2, 1], [12, 12, 1, 1], [6, 13, 8, 2], [2, 14, 2, 4],
  [16, 14, 2, 4], [4, 15, 1, 3], [15, 15, 1, 3],
];
const TYPE_PAWS_A = [[6, 16, 3, 2], [11, 17, 3, 1]];
const TYPE_PAWS_B = [[6, 17, 3, 1], [11, 16, 3, 2]];
const TYPE_PAWS_SHOCK = [[5, 15, 3, 2], [12, 15, 3, 2]];
const TYPE_MONITOR_RECTS = [
  [25, 10, 15, 1], [24, 11, 1, 6], [40, 11, 1, 6],
  [25, 16, 15, 1], [30, 17, 5, 1], [28, 18, 9, 1],
];
const TYPE_SCREEN_ERR_RECTS = [
  [30, 12, 1, 1], [34, 12, 1, 1], [31, 13, 3, 1], [30, 14, 1, 1], [34, 14, 1, 1],
];
const TYPE_BUBBLE_BORDER_RECTS = [
  [20, 0, 23, 1], [19, 1, 1, 7], [43, 1, 1, 7],
  [20, 8, 23, 1], [21, 9, 2, 1], [20, 10, 1, 1],
];
const TYPE_BUBBLE_TEXT_RECTS = [
  [21, 2, 3, 1], [21, 3, 1, 1], [21, 4, 3, 1], [21, 5, 1, 1], [21, 6, 3, 1],
  [25, 2, 2, 1], [25, 3, 1, 1], [27, 3, 1, 1], [25, 4, 2, 1], [25, 5, 1, 1],
  [27, 5, 1, 1], [25, 6, 1, 1], [27, 6, 1, 1],
  [29, 2, 2, 1], [29, 3, 1, 1], [31, 3, 1, 1], [29, 4, 2, 1], [29, 5, 1, 1],
  [31, 5, 1, 1], [29, 6, 1, 1], [31, 6, 1, 1],
  [33, 2, 3, 1], [33, 3, 1, 3], [35, 3, 1, 3], [33, 6, 3, 1],
  [37, 2, 2, 1], [37, 3, 1, 1], [39, 3, 1, 1], [37, 4, 2, 1], [37, 5, 1, 1],
  [39, 5, 1, 1], [37, 6, 1, 1], [39, 6, 1, 1],
  [41, 2, 1, 3], [41, 6, 1, 1],
];

// Stepped skyline heights from bro-mobile/src/services/ui/homeWaveSkyline.ts
const STATIC_HEIGHTS = [
  1, 2, 2, 3, 4, 3, 1, 2, 3, 4, 4, 5, 5, 4, 3, 1, 2, 3, 4, 4, 3, 3, 1, 2, 2, 3, 3, 2, 1,
];

function parseArgs(argv) {
  const opts = {
    version: "v0.4.0",
    date: "2026-12-16",
    title: "BROGRAMMER",
    description: "Voice-controlled mobile-to-laptop coding bridge over local Wi-Fi.",
    theme: "loop",
    box: true,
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
    else if (arg === "--no-box") opts.box = false;
    else if (arg === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (arg === "--preview") opts.preview = true;
    else if (arg === "--preview-out" && argv[i + 1]) opts.previewOut = path.resolve(argv[++i]);
  }
  const allowed = ["loop", ...Object.keys(THEMES)];
  if (!allowed.includes(opts.theme)) {
    throw new Error(`Unknown theme "${opts.theme}". Expected one of: ${allowed.join(", ")}`);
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

function buildDefs(idPrefix, themeList) {
  const patterns = themeList
    .map(
      (t) => `
    <pattern id="${idPrefix}-grid-${t.id}" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${t.gridLine}" stroke-width="1"/>
    </pattern>`,
    )
    .join("");
  return `
  <defs>
    <clipPath id="${idPrefix}-clip">
      <rect x="0" y="0" width="1200" height="360" rx="4" ry="4"/>
    </clipPath>${patterns}
  </defs>`;
}

function buildStyles(idPrefix, isLoop) {
  const themeLoopRules = isLoop
    ? `
    .${idPrefix}-theme-inkGrid {
      animation: ${idPrefix}-show-ink 20s steps(1, end) infinite;
    }
    .${idPrefix}-theme-kongGrid {
      opacity: 0;
      animation: ${idPrefix}-show-kong 20s steps(1, end) infinite;
    }
    @keyframes ${idPrefix}-show-ink {
      0%, 49.9% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-show-kong {
      0%, 49.9% { opacity: 0; }
      50%, 100% { opacity: 1; }
    }`
    : "";
  const reducedThemeRules = isLoop
    ? `
      .${idPrefix}-theme-inkGrid, .${idPrefix}-theme-kongGrid { animation: none; }
      .${idPrefix}-theme-inkGrid { opacity: 1; }
      .${idPrefix}-theme-kongGrid { opacity: 0; }`
    : "";
  return `
  <style>${themeLoopRules}
    .${idPrefix}-sans {
      font-family: "IBM Plex Sans", "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .${idPrefix}-mono {
      font-family: "JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, ui-monospace, monospace;
    }
    .${idPrefix}-scene-look {
      animation: ${idPrefix}-show-look 10s steps(1, end) infinite;
    }
    .${idPrefix}-scene-type {
      opacity: 0;
      animation: ${idPrefix}-show-type 10s steps(1, end) infinite;
    }
    .${idPrefix}-face {
      animation: ${idPrefix}-look 10s steps(1, end) infinite;
    }
    .${idPrefix}-paws-a {
      animation: ${idPrefix}-paws-a 10s steps(1, end) infinite;
    }
    .${idPrefix}-paws-b {
      opacity: 0;
      animation: ${idPrefix}-paws-b 10s steps(1, end) infinite;
    }
    .${idPrefix}-code-layer {
      animation: ${idPrefix}-show-code 10s steps(1, end) infinite;
    }
    .${idPrefix}-code-line-1 {
      animation: ${idPrefix}-code-blink-1 0.64s steps(1, end) infinite;
    }
    .${idPrefix}-code-line-2 {
      animation: ${idPrefix}-code-blink-2 0.8s steps(1, end) infinite;
    }
    .${idPrefix}-error-layer {
      opacity: 0;
      animation: ${idPrefix}-show-error 10s steps(1, end) infinite;
    }
    .${idPrefix}-bubble-shake {
      animation: ${idPrefix}-bubble-shake 10s steps(1, end) infinite;
    }
    .${idPrefix}-cursor {
      animation: ${idPrefix}-blink 1.1s steps(1, end) infinite;
    }
    .${idPrefix}-wave {
      animation: ${idPrefix}-wave-right 4.6s steps(29, end) infinite;
    }
    .${idPrefix}-evap {
      transform-box: fill-box;
      transform-origin: center;
      opacity: 0;
    }
    .${idPrefix}-evap-a {
      animation: ${idPrefix}-evap-a 3.2s steps(10, end) infinite;
    }
    .${idPrefix}-evap-b {
      animation: ${idPrefix}-evap-b 4.1s steps(12, end) infinite;
    }
    .${idPrefix}-evap-c {
      animation: ${idPrefix}-evap-c 2.7s steps(8, end) infinite;
    }
    @keyframes ${idPrefix}-show-look {
      0%, 43.9% { opacity: 1; }
      44%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-show-type {
      0%, 45.4% { opacity: 0; }
      45.5%, 98.4% { opacity: 1; }
      98.5%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-show-code {
      0%, 77.9% { opacity: 0.78; }
      78%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-show-error {
      0%, 77.9% { opacity: 0; }
      78%, 98.4% { opacity: 1; }
      98.5%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-paws-a {
      0%, 48.9% { opacity: 1; }
      49%, 52.4% { opacity: 0; }
      52.5%, 55.9% { opacity: 1; }
      56%, 59.4% { opacity: 0; }
      59.5%, 62.9% { opacity: 1; }
      63%, 66.4% { opacity: 0; }
      66.5%, 69.9% { opacity: 1; }
      70%, 73.4% { opacity: 0; }
      73.5%, 77.9% { opacity: 1; }
      78%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-paws-b {
      0%, 48.9% { opacity: 0; }
      49%, 52.4% { opacity: 1; }
      52.5%, 55.9% { opacity: 0; }
      56%, 59.4% { opacity: 1; }
      59.5%, 62.9% { opacity: 0; }
      63%, 66.4% { opacity: 1; }
      66.5%, 69.9% { opacity: 0; }
      70%, 73.4% { opacity: 1; }
      73.5%, 100% { opacity: 0; }
    }
    @keyframes ${idPrefix}-code-blink-1 {
      0%, 49% { transform: scaleX(1); }
      50%, 100% { transform: scaleX(0.65); }
    }
    @keyframes ${idPrefix}-code-blink-2 {
      0%, 49% { transform: scaleX(0.55); }
      50%, 100% { transform: scaleX(1); }
    }
    @keyframes ${idPrefix}-bubble-shake {
      0%, 77.9% { transform: translateX(0px); }
      78%, 79.1% { transform: translateX(-5px); }
      79.2%, 80.3% { transform: translateX(5px); }
      80.4%, 100% { transform: translateX(0px); }
    }
    @keyframes ${idPrefix}-look {
      0%, 8.9% { transform: translateX(0px); }
      9%, 19.9% { transform: translateX(9px); }
      20%, 28.9% { transform: translateX(0px); }
      29%, 39.9% { transform: translateX(-9px); }
      40%, 100% { transform: translateX(0px); }
    }
    @keyframes ${idPrefix}-blink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0.15; }
    }
    @keyframes ${idPrefix}-wave-right {
      from { transform: translateX(0px); }
      to { transform: translateX(696px); }
    }
    @keyframes ${idPrefix}-evap-a {
      0% { opacity: 0; transform: translate(0px, 0px) scale(1); }
      15% { opacity: 0.58; transform: translate(2px, -8px) scale(0.9); }
      65% { opacity: 0.34; transform: translate(10px, -32px) scale(0.6); }
      100% { opacity: 0; transform: translate(16px, -46px) scale(0.35); }
    }
    @keyframes ${idPrefix}-evap-b {
      0% { opacity: 0; transform: translate(0px, 0px) scale(1); }
      18% { opacity: 0.52; transform: translate(-2px, -10px) scale(0.85); }
      68% { opacity: 0.28; transform: translate(6px, -38px) scale(0.55); }
      100% { opacity: 0; transform: translate(10px, -54px) scale(0.3); }
    }
    @keyframes ${idPrefix}-evap-c {
      0% { opacity: 0; transform: translate(0px, 0px) scale(1); }
      20% { opacity: 0.6; transform: translate(4px, -6px) scale(0.9); }
      70% { opacity: 0.32; transform: translate(12px, -28px) scale(0.58); }
      100% { opacity: 0; transform: translate(18px, -40px) scale(0.35); }
    }
    @media (prefers-reduced-motion: reduce) {
      .${idPrefix}-scene-look, .${idPrefix}-scene-type, .${idPrefix}-face,
      .${idPrefix}-paws-a, .${idPrefix}-paws-b, .${idPrefix}-code-layer,
      .${idPrefix}-code-line-1, .${idPrefix}-code-line-2,
      .${idPrefix}-error-layer, .${idPrefix}-bubble-shake,
      .${idPrefix}-cursor, .${idPrefix}-wave,
      .${idPrefix}-evap-a, .${idPrefix}-evap-b, .${idPrefix}-evap-c {
        animation: none;
      }
      .${idPrefix}-scene-look { opacity: 1; }
      .${idPrefix}-scene-type { opacity: 0; }
      .${idPrefix}-evap { opacity: 0.26; }${reducedThemeRules}
    }
  </style>`;
}

function buildBackground(idPrefix, t) {
  const colW = 24;
  const baseY = 358;
  const stepH = 7;
  const tileCols = STATIC_HEIGHTS.length; // 29 columns -> 696px seamless repeat

  // Tile copies at x = -696, 0, +696 keep [0, 1200] filled across the rightward loop
  const skylineCells = [];
  for (let copy = -1; copy <= 1; copy += 1) {
    const offsetX = copy * tileCols * colW;
    for (let i = 0; i < tileCols; i += 1) {
      const h = STATIC_HEIGHTS[i];
      const x = offsetX + i * colW;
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
  }

  // Rising pixel evaporation particles echoing PixelWaveDock vapor
  const evapSpecs = [
    [48, 326, 8, "a", -0.4],
    [104, 322, 6, "b", -1.9],
    [164, 328, 7, "c", -0.9],
    [224, 320, 9, "a", -2.5],
    [282, 326, 6, "b", -0.2],
    [340, 324, 8, "c", -1.4],
    [404, 328, 6, "a", -1.1],
    [468, 320, 8, "b", -2.9],
    [526, 326, 7, "c", -0.5],
    [588, 322, 8, "a", -2.1],
    [646, 328, 6, "b", -1.3],
    [704, 322, 9, "c", -2.3],
    [762, 326, 7, "a", -0.7],
    [820, 320, 8, "b", -3.4],
    [884, 328, 6, "c", -1.6],
    [942, 322, 8, "a", -1.8],
    [1002, 326, 7, "b", -0.8],
    [1060, 320, 9, "c", -2.0],
    [1116, 326, 6, "a", -2.8],
    [1160, 324, 7, "b", -1.1],
  ];
  const evapCells = evapSpecs
    .map(
      ([vx, vy, size, variant, delay]) =>
        `<rect x="${vx}" y="${vy}" width="${size}" height="${size}" fill="${t.vapor}" class="${idPrefix}-evap ${idPrefix}-evap-${variant}" style="animation-delay:${delay}s"/>`,
    )
    .join("");

  return `
  <g id="${idPrefix}-bg-${t.id}">
    <rect x="0" y="0" width="1200" height="360" fill="${t.canvas}"/>
    <rect x="0" y="0" width="1200" height="360" fill="url(#${idPrefix}-grid-${t.id})"/>

    <!-- Subtle top hairline accents & corner registration ticks -->
    <rect x="0" y="0" width="1200" height="3" fill="${t.borderAccent}"/>
    <g fill="${t.borderStrong}" opacity="0.55">
      <rect x="24" y="24" width="10" height="2"/>
      <rect x="24" y="24" width="2" height="10"/>
      <rect x="1166" y="24" width="10" height="2"/>
      <rect x="1174" y="24" width="2" height="10"/>
    </g>

    <!-- Evaporation mist rising from the wave crests -->
    <g shape-rendering="crispEdges">${evapCells}</g>

    <!-- Stepped pixel horizon matching PixelWaveDock (moving right) -->
    <g class="${idPrefix}-wave" shape-rendering="crispEdges">
      ${skylineCells.join("")}
    </g>
  </g>`;
}

function buildMascotStage(idPrefix, t, showBox = true) {
  const frameX = 88;
  const frameY = 58;
  const frameW = 244;
  const frameH = 224;
  const centerY = showBox ? frameY + 28 + (frameH - 28) / 2 : frameY + frameH / 2;

  const lookCell = 9;
  const lookX = frameX + (frameW - 16 * lookCell) / 2;
  const lookY = centerY - (18 * lookCell) / 2;

  const typeCell = 5;
  const typeX = frameX + (frameW - 44 * typeCell) / 2;
  const typeY = centerY - (24 * typeCell) / 2;

  const boxChrome = showBox
    ? `
    <g class="gorilla-box">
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

      <!-- Crisp focus pixel corner marker -->
      <rect x="${frameX - 3}" y="${frameY - 3}" width="6" height="6" fill="${t.focus}"/>
      <rect x="${frameX + frameW - 3}" y="${frameY + frameH - 3}" width="6" height="6" fill="${t.focus}"/>
    </g>`
    : "";

  return `
  <g id="${idPrefix}-mascot-${t.id}">${boxChrome}

    <!-- Looping Pixel Gorilla: Scene 1 (Look) -> Scene 2 (Coding + ERROR!) -->
    <g class="gorilla-art" shape-rendering="crispEdges">
      <g class="${idPrefix}-scene-look" fill="${t.gorillaFill}">
        ${renderPixelRects(LOOK_OUTLINE_RECTS, lookX, lookY, lookCell)}
        <g class="${idPrefix}-face">
          ${renderPixelRects(LOOK_FACE_RECTS, lookX, lookY, lookCell)}
        </g>
      </g>

      <g class="${idPrefix}-scene-type">
        <g fill="${t.gorillaFill}">
          ${renderPixelRects(TYPE_GORILLA_RECTS, typeX, typeY, typeCell)}
          <g class="${idPrefix}-paws-a">${renderPixelRects(TYPE_PAWS_A, typeX, typeY, typeCell)}</g>
          <g class="${idPrefix}-paws-b">${renderPixelRects(TYPE_PAWS_B, typeX, typeY, typeCell)}</g>
        </g>
        <!-- Desk & keyboard -->
        <rect x="${typeX + 5 * typeCell}" y="${typeY + 18 * typeCell}" width="${10 * typeCell}" height="${typeCell}" fill="${t.borderStrong}"/>
        <rect x="${typeX + typeCell}" y="${typeY + 19 * typeCell}" width="${42 * typeCell}" height="${typeCell}" fill="${t.gorillaFill}"/>
        <rect x="${typeX + 2 * typeCell}" y="${typeY + 20 * typeCell}" width="${40 * typeCell}" height="${typeCell}" fill="${t.borderDefault}"/>
        <rect x="${typeX + 2 * typeCell}" y="${typeY + 21 * typeCell}" width="${2 * typeCell}" height="${3 * typeCell}" fill="${t.gorillaFill}"/>
        <rect x="${typeX + 40 * typeCell}" y="${typeY + 21 * typeCell}" width="${2 * typeCell}" height="${3 * typeCell}" fill="${t.gorillaFill}"/>
        <!-- Monitor frame & screen -->
        <g fill="${t.gorillaFill}">${renderPixelRects(TYPE_MONITOR_RECTS, typeX, typeY, typeCell)}</g>
        <rect x="${typeX + 25 * typeCell}" y="${typeY + 11 * typeCell}" width="${15 * typeCell}" height="${5 * typeCell}" fill="${t.canvas}"/>
        <!-- Animated code bars during typing phase -->
        <g class="${idPrefix}-code-layer" fill="${t.gorillaFill}">
          <rect x="${typeX + 26 * typeCell}" y="${typeY + 12 * typeCell}" width="${11 * typeCell}" height="${typeCell}" class="${idPrefix}-code-line-1" style="transform-origin:${typeX + 26 * typeCell}px ${typeY + 12 * typeCell}px"/>
          <rect x="${typeX + 26 * typeCell}" y="${typeY + 14 * typeCell}" width="${10 * typeCell}" height="${typeCell}" class="${idPrefix}-code-line-2" style="transform-origin:${typeX + 26 * typeCell}px ${typeY + 14 * typeCell}px"/>
        </g>
        <!-- Shocked paws + ERROR! speech bubble -->
        <g class="${idPrefix}-error-layer">
          <g fill="${t.gorillaFill}">${renderPixelRects(TYPE_PAWS_SHOCK, typeX, typeY, typeCell)}</g>
          <g fill="${t.dangerBorder}">${renderPixelRects(TYPE_SCREEN_ERR_RECTS, typeX, typeY, typeCell)}</g>
          <g class="${idPrefix}-bubble-shake">
            <rect x="${typeX + 20 * typeCell}" y="${typeY + typeCell}" width="${23 * typeCell}" height="${7 * typeCell}" fill="${t.dangerMuted}"/>
            <g fill="${t.dangerBorder}">${renderPixelRects(TYPE_BUBBLE_BORDER_RECTS, typeX, typeY, typeCell)}</g>
            <g fill="${t.dangerText}">${renderPixelRects(TYPE_BUBBLE_TEXT_RECTS, typeX, typeY, typeCell)}</g>
          </g>
        </g>
      </g>
    </g>
  </g>`;
}

function buildTypography(idPrefix, t, { title, description, version, date }) {
  const x = 404;
  const safeTitle = escapeXml(title);
  const safeDesc = escapeXml(description);
  const safeVersion = escapeXml(version);
  const safeDate = escapeXml(date);

  const versionLabel = safeVersion;
  const versionW = Math.max(92, 34 + version.length * 10);
  const dateX = x + versionW + 12;
  const dateLabel = safeDate;
  const dateW = Math.max(126, 36 + date.length * 9.5);

  return `
  <g id="${idPrefix}-copy-${t.id}">
    <!-- Top-right technical delimiter motif -->
    <text x="1116" y="76" text-anchor="end" fill="${t.textMuted}" font-size="12" font-weight="600" letter-spacing="2" class="${idPrefix}-mono">× × ×</text>

    <!-- Vertical architectural divider -->
    <line x1="368" y1="58" x2="368" y2="282" stroke="${t.borderSubtle}" stroke-width="1"/>

    <!-- Main wordmark -->
    <text x="${x - 2}" y="148" fill="${t.textPrimary}" font-size="74" font-weight="800" letter-spacing="4" class="${idPrefix}-sans">${safeTitle}</text>

    <!-- Restrained accent rule + single focus pixel + terminal cursor -->
    <rect x="${x}" y="172" width="160" height="6" fill="${t.accent}"/>
    <rect x="${x + 168}" y="172" width="18" height="6" fill="${t.focus}"/>
    <rect x="${x + 194}" y="172" width="8" height="6" fill="${t.borderStrong}" class="${idPrefix}-cursor"/>

    <!-- Description -->
    <text x="${x}" y="214" fill="${t.textSecondary}" font-size="20" font-weight="400" class="${idPrefix}-sans">${safeDesc}</text>

    <!-- Version tag (inverted high-contrast primary block) -->
    <rect x="${x}" y="238" width="${versionW}" height="36" rx="2" fill="${t.accent}"/>
    <text x="${x + versionW / 2}" y="261.5" text-anchor="middle" fill="${t.onAccent}" font-size="14" font-weight="700" letter-spacing="0.6" class="${idPrefix}-mono">${versionLabel}</text>

    <!-- Date tag -->
    <rect x="${dateX}" y="238" width="${dateW}" height="36" rx="2" fill="${t.well}" stroke="${t.borderDefault}" stroke-width="1"/>
    <text x="${dateX + dateW / 2}" y="261.5" text-anchor="middle" fill="${t.textSecondary}" font-size="14" font-weight="600" letter-spacing="0.4" class="${idPrefix}-mono">${dateLabel}</text>
  </g>`;
}

function renderThemeLayer(idPrefix, t, opts, showBox) {
  return `
  <g class="${idPrefix}-theme-${t.id}">
    <g clip-path="url(#${idPrefix}-clip)">${buildBackground(idPrefix, t)}${buildMascotStage(idPrefix, t, showBox)}${buildTypography(idPrefix, t, opts)}
    </g>
    <rect x="0.5" y="0.5" width="1199" height="359" rx="4" ry="4" fill="none" stroke="${t.borderDefault}" stroke-width="1"/>
  </g>`;
}

export function renderBannerSvg(opts, idSuffix = "") {
  const mode = opts.theme || "loop";
  const isLoop = mode === "loop";
  const themeList = isLoop ? [THEMES.inkGrid, THEMES.kongGrid] : [THEMES[mode] ?? THEMES.inkGrid];
  const showBox = opts.box !== false;
  const idPrefix = idSuffix ? `bro-${mode}-${idSuffix}` : `bro-${mode}`;
  const themeLabel = isLoop ? "Ink Grid / Kong Grid" : themeList[0].label;
  const layers = themeList.map((t) => renderThemeLayer(idPrefix, t, opts, showBox)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 360" width="1200" height="360" role="img" aria-label="${escapeXml(opts.title)} — ${escapeXml(opts.description)} (${escapeXml(opts.version)}, ${escapeXml(opts.date)}, ${themeLabel})">${buildDefs(idPrefix, themeList)}${buildStyles(idPrefix, isLoop)}${layers}
</svg>
`;
}

function renderPreviewHtml(opts) {
  const loopDarkSvg = renderBannerSvg({ ...opts, theme: "loop" }, "dark");
  const loopLightSvg = renderBannerSvg({ ...opts, theme: "loop" }, "light");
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
      .no-box .gorilla-box {
        display: none;
      }
      .no-box .gorilla-art {
        transform: translateY(-14px);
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
    <main class="shell no-box">
      <header class="topbar">
        <h1>// Brogrammer Banner Preview (SVG unchanged)</h1>
        <div class="controls" role="group" aria-label="Theme switcher">
          <button type="button" data-theme="loop" aria-pressed="true">Loop (Ink ↔ Kong)</button>
          <button type="button" data-theme="inkGrid" aria-pressed="false">Ink Grid</button>
          <button type="button" data-theme="kongGrid" aria-pressed="false">Kong Grid</button>
          <button type="button" id="toggle-box" aria-pressed="false">Gorilla Box: OFF</button>
        </div>
      </header>

      <section class="card dark" data-group="loop">
        <h2>New · Loop (Ink Grid ↔ Kong Grid) — GitHub Dark Preview</h2>
        <div class="banner">${loopDarkSvg}</div>
      </section>

      <section class="card light" data-group="loop">
        <h2>New · Loop (Ink Grid ↔ Kong Grid) — GitHub Light Preview</h2>
        <div class="banner">${loopLightSvg}</div>
      </section>

      <section class="card dark hidden" data-group="inkGrid">
        <h2>New · Ink Grid — GitHub Dark Preview</h2>
        <div class="banner">${inkDarkSvg}</div>
      </section>

      <section class="card light hidden" data-group="inkGrid">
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
        <code id="apply-cmd">node docs/brogrammer/generate-banner.mjs --no-box</code>
      </p>
    </main>

    <script>
      const shell = document.querySelector(".shell");
      const buttons = document.querySelectorAll("[data-theme]");
      const groups = document.querySelectorAll("[data-group]");
      const toggleBox = document.getElementById("toggle-box");
      const applyCmd = document.getElementById("apply-cmd");
      let activeTheme = "loop";
      let showBox = false;

      function updateApplyCmd() {
        const parts = ["node docs/brogrammer/generate-banner.mjs"];
        if (activeTheme !== "loop") parts.push("--theme " + activeTheme);
        if (!showBox) parts.push("--no-box");
        applyCmd.textContent = parts.join(" ");
      }

      for (const btn of buttons) {
        btn.addEventListener("click", () => {
          activeTheme = btn.getAttribute("data-theme");
          for (const b of buttons) {
            b.setAttribute("aria-pressed", String(b === btn));
          }
          for (const g of groups) {
            g.classList.toggle("hidden", g.getAttribute("data-group") !== activeTheme);
          }
          updateApplyCmd();
        });
      }

      toggleBox.addEventListener("click", () => {
        showBox = !showBox;
        shell.classList.toggle("no-box", !showBox);
        toggleBox.setAttribute("aria-pressed", String(showBox));
        toggleBox.textContent = showBox ? "Gorilla Box: ON" : "Gorilla Box: OFF";
        updateApplyCmd();
      });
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
