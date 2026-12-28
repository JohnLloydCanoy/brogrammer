import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Exact Ink Grid & Kong Grid tokens from bro-mobile/src/components/ui/tokens.ts
const THEMES = {
  inkGrid: {
    id: "inkGrid",
    canvas: "#111111",
    well: "#191919",
    card: "#1F1F1F",
    borderSubtle: "#2B2B2B",
    borderDefault: "#3D3D3D",
    borderAccent: "#EFEFEF",
    gridLine: "rgba(239, 239, 239, 0.035)",
    textPrimary: "#F0F0F0",
    textSecondary: "#C7C7C7",
    textMuted: "#9E9E9E",
    accent: "#EFEFEF",
    focus: "#60A5FA",
    success: "#22C55E",
    warning: "#F5B73B",
  },
  kongGrid: {
    id: "kongGrid",
    canvas: "#0B0C0B",
    well: "#131513",
    card: "#1B1E1B",
    borderSubtle: "#262A26",
    borderDefault: "#383E38",
    borderAccent: "#9CF55B",
    gridLine: "rgba(156, 245, 91, 0.065)",
    textPrimary: "#F2F2EE",
    textSecondary: "#C8CCC6",
    textMuted: "#9EA49C",
    accent: "#9CF55B",
    focus: "#5CE1E6",
    success: "#9CF55B",
    warning: "#F5B73B",
  },
};

// Measured on 2026-12-28 (Windows NT 10.0.26200.0, Python 3.11.9, 127.0.0.1 loopback)
const KPIS = [
  { value: "0.89 ms", label: "WS COMMAND ACK", sub: "median · n=5", accentKey: "focus" },
  { value: "2.51 ms", label: "CONTEXT MAP WARM", sub: "296 files · 12.2 KB", accentKey: "accent" },
  { value: "807.4 KB/s", label: "ACTIVE STREAM", sub: "10 frames · ~4.3% overhead", accentKey: "success" },
  { value: "6.23 ms", label: "RECONNECT REPLAY", sub: "10 missed frames · n=5", accentKey: "accent" },
];

const STEPS = [
  {
    num: "01",
    colorKey: "focus",
    title: "COMPACT REST SETUP",
    line1: "Pairing + context-map.json",
    line2: "72 B – 12.2 KB JSON payloads",
  },
  {
    num: "02",
    colorKey: "success",
    title: "LIVE WEBSOCKET STREAM",
    line1: "Persistent /ws · ack ~0.9 ms",
    line2: "Batched output_chunk frames",
  },
  {
    num: "03",
    colorKey: "accent",
    title: "REPLAY RECOVERY",
    line1: "resume_stream + last_seq",
    line2: "500-event in-memory buffer",
  },
];

const ROWS = [
  { stage: "Health check (GET /health)", payload: "72 B JSON", ms: 1.64, median: "1.64 ms", detail: "1.40–3.47 ms · n=20", kind: "transport" },
  { stage: "Pairing (POST /pair/verify)", payload: "175 B JSON", ms: 3.65, median: "3.65 ms", detail: "3.05–9.38 ms · n=10", kind: "transport" },
  { stage: "Context map (cold scan)", payload: "296 files · 12.2 KB", ms: 18.06, median: "18.06 ms", detail: "n=1", kind: "transport" },
  { stage: "Context map (warm fetch)", payload: "296 files · 12.2 KB", ms: 2.51, median: "2.51 ms", detail: "2.17–3.78 ms · n=10", kind: "transport" },
  { stage: "WebSocket handshake", payload: "Upgrade + Bearer", ms: 2.97, median: "2.97 ms", detail: "2.14–19.08 ms · n=5", kind: "transport" },
  { stage: "Command ack (WS)", payload: "command → ack", ms: 0.89, median: "0.89 ms", detail: "0.60–1.01 ms · n=5", kind: "transport" },
  { stage: "First shell output (echo)", payload: "first output_chunk", ms: 426.02, median: "426.02 ms", detail: "412–504 ms · n=5", kind: "spawn" },
  { stage: "Full short command (echo)", payload: "command → done", ms: 459.87, median: "459.87 ms", detail: "444–536 ms · n=5", kind: "spawn" },
  { stage: "500-line output burst", payload: "39.6 KB · 10 frames", ms: 493.57, median: "493.57 ms", detail: "807.4 KB/s · ~51.2 ms stream", kind: "spawn" },
  { stage: "Reconnect + replay (10)", payload: "resume_stream", ms: 6.23, median: "6.23 ms", detail: "10 frames restored · n=5", kind: "transport" },
  { stage: "Shutdown ack (end_session)", payload: "session_ended", ms: 1.46, median: "1.46 ms", detail: "full stop: 960.3 ms", kind: "transport" },
];

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

// Log scale from 0.5 ms to 1000 ms mapped onto barWidth
function logRatio(ms) {
  const minLog = Math.log10(0.5);
  const maxLog = Math.log10(1000);
  return Math.max(0.02, Math.min(1, (Math.log10(ms) - minLog) / (maxLog - minLog)));
}

function renderThemeLayer(T, W, H, barX, barW) {
  const kpiCards = KPIS.map((k, i) => {
    const x = 40 + i * (268 + 16);
    const y = 104;
    return `
    <g>
      <rect x="${x}" y="${y}" width="268" height="82" rx="2" fill="${T.well}" stroke="${T.borderDefault}" stroke-width="1"/>
      <rect x="${x}" y="${y}" width="268" height="2" fill="${T[k.accentKey]}"/>
      <text x="${x + 16}" y="${y + 34}" fill="${T.textPrimary}" font-size="24" font-weight="700" class="mono">${escapeXml(k.value)}</text>
      <text x="${x + 16}" y="${y + 54}" fill="${T.textSecondary}" font-size="11" font-weight="600" letter-spacing="0.8" class="mono">${escapeXml(k.label)}</text>
      <text x="${x + 16}" y="${y + 70}" fill="${T.textMuted}" font-size="10.5" class="mono">${escapeXml(k.sub)}</text>
    </g>`;
  }).join("");

  const stepCards = STEPS.map((s, i) => {
    const x = 40 + i * (344 + 44);
    const y = 226;
    const arrow =
      i < STEPS.length - 1
        ? `
    <g>
      <line x1="${x + 344}" y1="${y + 39}" x2="${x + 344 + 34}" y2="${y + 39}" stroke="${T.borderAccent}" stroke-width="2" stroke-dasharray="5 5" class="flow-line"/>
      <polygon points="${x + 344 + 32},${y + 33} ${x + 344 + 42},${y + 39} ${x + 344 + 32},${y + 45}" fill="${T.borderAccent}"/>
    </g>`
        : "";
    return `
    <g>
      <rect x="${x}" y="${y}" width="344" height="78" rx="2" fill="${T.well}" stroke="${T.borderDefault}" stroke-width="1"/>
      <rect x="${x + 14}" y="${y + 14}" width="28" height="20" rx="2" fill="${T[s.colorKey]}"/>
      <text x="${x + 28}" y="${y + 28}" text-anchor="middle" fill="${T.canvas}" font-size="11" font-weight="700" class="mono">${s.num}</text>
      <text x="${x + 50}" y="${y + 28}" fill="${T.textPrimary}" font-size="12" font-weight="700" letter-spacing="0.6" class="mono">${escapeXml(s.title)}</text>
      <text x="${x + 14}" y="${y + 49}" fill="${T.textSecondary}" font-size="12" class="sans">${escapeXml(s.line1)}</text>
      <text x="${x + 14}" y="${y + 66}" fill="${T.textMuted}" font-size="11" class="mono">${escapeXml(s.line2)}</text>
    </g>${arrow}`;
  }).join("");

  const gridTicks = [1, 10, 100, 1000]
    .map((tick) => {
      const tx = barX + logRatio(tick) * barW;
      const label = tick === 1000 ? "1s" : `${tick}ms`;
      return `
      <line x1="${tx.toFixed(1)}" y1="364" x2="${tx.toFixed(1)}" y2="641" stroke="${T.borderSubtle}" stroke-width="1" stroke-dasharray="2 3"/>
      <text x="${tx.toFixed(1)}" y="355" text-anchor="middle" fill="${T.textMuted}" font-size="9.5" class="mono">${label}</text>`;
    })
    .join("");

  const tableRows = ROWS.map((r, i) => {
    const ry = 368 + i * 25;
    const fillW = Math.max(4, logRatio(r.ms) * barW);
    const barColor = r.kind === "transport" ? T.focus : T.warning;
    const rowBg = i % 2 === 1 ? `<rect x="40" y="${ry}" width="1120" height="25" fill="${T.well}" opacity="0.45"/>` : "";
    return `
    <g>
      ${rowBg}
      <text x="46" y="${ry + 16.5}" fill="${T.textPrimary}" font-size="12" class="sans">${escapeXml(r.stage)}</text>
      <text x="305" y="${ry + 16.5}" fill="${T.textMuted}" font-size="11" class="mono">${escapeXml(r.payload)}</text>
      <rect x="${barX}" y="${ry + 8}" width="${barW}" height="9" rx="1" fill="${T.card}"/>
      <rect x="${barX}" y="${ry + 8}" width="${fillW.toFixed(1)}" height="9" rx="1" fill="${barColor}"/>
      <text x="942" y="${ry + 16.5}" text-anchor="end" fill="${T.textPrimary}" font-size="11.5" font-weight="600" class="mono">${escapeXml(r.median)}</text>
      <text x="960" y="${ry + 16.5}" fill="${T.textMuted}" font-size="10.5" class="mono">${escapeXml(r.detail)}</text>
    </g>`;
  }).join("");

  return `
  <g class="theme-${T.id}">
    <g clip-path="url(#bro-stats-clip)">
      <rect x="0" y="0" width="${W}" height="${H}" fill="${T.canvas}"/>
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#bro-stats-grid-${T.id})"/>
      <rect x="0" y="0" width="${W}" height="3" fill="${T.borderAccent}"/>

      <!-- Header -->
      <rect x="40" y="42" width="10" height="10" fill="${T.success}"/>
      <text x="58" y="53" fill="${T.textPrimary}" font-size="18" font-weight="700" letter-spacing="1.2" class="sans">TEST &amp; RESULTS</text>
      <text x="40" y="72" fill="${T.textMuted}" font-size="11" font-weight="600" letter-spacing="0.8" class="mono">DATA FLOW &amp; MEASURED LOOPBACK BENCHMARK</text>
      <line x1="40" y1="86" x2="1160" y2="86" stroke="${T.borderSubtle}" stroke-width="1"/>

      ${kpiCards}

      <text x="40" y="214" fill="${T.textMuted}" font-size="11" font-weight="700" letter-spacing="1" class="mono">HOW DATA TRAVELS</text>
      ${stepCards}

      <text x="40" y="332" fill="${T.textMuted}" font-size="11" font-weight="700" letter-spacing="1" class="mono">MEASURED SPEED &amp; PAYLOAD SIZES</text>
      <rect x="862" y="323" width="8" height="8" fill="${T.focus}"/>
      <text x="875" y="331" fill="${T.textSecondary}" font-size="10" class="mono">DAEMON TRANSPORT</text>
      <rect x="1008" y="323" width="8" height="8" fill="${T.warning}"/>
      <text x="1021" y="331" fill="${T.textSecondary}" font-size="10" class="mono">PROCESS SPAWN / BURST</text>

      <text x="46" y="355" fill="${T.textMuted}" font-size="10" font-weight="600" letter-spacing="0.6" class="mono">STAGE</text>
      <text x="305" y="355" fill="${T.textMuted}" font-size="10" font-weight="600" letter-spacing="0.6" class="mono">PAYLOAD</text>
      <text x="942" y="355" text-anchor="end" fill="${T.textMuted}" font-size="10" font-weight="600" letter-spacing="0.6" class="mono">MEDIAN</text>
      <text x="960" y="355" fill="${T.textMuted}" font-size="10" font-weight="600" letter-spacing="0.6" class="mono">RANGE / DETAIL</text>
      <line x1="40" y1="362" x2="1160" y2="362" stroke="${T.borderDefault}" stroke-width="1"/>
      ${gridTicks}
      ${tableRows}

      <!-- Takeaway Footer -->
      <rect x="40" y="656" width="1120" height="40" rx="2" fill="${T.well}" stroke="${T.borderSubtle}" stroke-width="1"/>
      <rect x="40" y="656" width="3" height="40" fill="${T.focus}"/>
      <text x="56" y="680" fill="${T.textSecondary}" font-size="11.5" class="mono">
        <tspan fill="${T.focus}" font-weight="700">NOTE:</tspan> Loopback daemon transport is sub-4 ms. The ~426 ms echo start is Windows PowerShell spawning a process; real Wi-Fi adds router LAN RTT.
      </text>
    </g>
    <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="4" ry="4" fill="none" stroke="${T.borderDefault}" stroke-width="1"/>
  </g>`;
}

export function renderStatsSvg() {
  const W = 1200;
  const H = 720;
  const barX = 510;
  const barW = 330;
  const layers = [THEMES.inkGrid, THEMES.kongGrid]
    .map((t) => renderThemeLayer(t, W, H, barX, barW))
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Brogrammer data flow and measured speed benchmark (Ink Grid / Kong Grid)">
  <defs>
    <clipPath id="bro-stats-clip">
      <rect x="0" y="0" width="${W}" height="${H}" rx="4" ry="4"/>
    </clipPath>
    <pattern id="bro-stats-grid-inkGrid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${THEMES.inkGrid.gridLine}" stroke-width="1"/>
    </pattern>
    <pattern id="bro-stats-grid-kongGrid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${THEMES.kongGrid.gridLine}" stroke-width="1"/>
    </pattern>
  </defs>
  <style>
    .sans {
      font-family: "IBM Plex Sans", "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .mono {
      font-family: "JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, ui-monospace, monospace;
    }
    .flow-line {
      animation: bro-stats-dash 1.2s linear infinite;
    }
    .theme-inkGrid {
      animation: bro-stats-show-ink 20s steps(1, end) infinite;
    }
    .theme-kongGrid {
      opacity: 0;
      animation: bro-stats-show-kong 20s steps(1, end) infinite;
    }
    @keyframes bro-stats-dash {
      from { stroke-dashoffset: 10; }
      to { stroke-dashoffset: 0; }
    }
    @keyframes bro-stats-show-ink {
      0%, 49.9% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    @keyframes bro-stats-show-kong {
      0%, 49.9% { opacity: 0; }
      50%, 100% { opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      .flow-line, .theme-inkGrid, .theme-kongGrid { animation: none; }
      .theme-inkGrid { opacity: 1; }
      .theme-kongGrid { opacity: 0; }
    }
  </style>${layers}
</svg>
`;
}

function main() {
  const out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "data-flow.svg");
  const svg = renderStatsSvg();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, svg, "utf8");
  process.stdout.write(`Generated ${out} (${Buffer.byteLength(svg, "utf8")} bytes)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
