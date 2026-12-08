import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PALETTE = {
  bgDeep: "#081448",
  bgMid: "#121C5A",
  bgLight: "#1D266B",
  silhouetteDark: "#101B54",
  silhouetteMid: "#162364",
  silhouetteLight: "#1D2D7A",
  floorBase: "#0E1747",
  floorTop: "#1C2A72",
  floorHighlight: "#26388C",
  cyan: "#19B5D8",
  cyanBright: "#6CEAFF",
  emeraldDark: "#0D5558",
  emeraldMid: "#229F74",
  emeraldBright: "#48B88C",
  mintTip: "#7DF2A6",
  mintGlow: "#BAFCC5",
  stemShadow: "#2C8E6D",
  stemBase: "#8FE089",
  stemHighlight: "#CCF7A4",
  crimsonDark: "#C71D55",
  crimson: "#FF3B6B",
  coral: "#FF6B5B",
  peach: "#FFB067",
  gold: "#FFD644",
  goldLight: "#FFE782",
  plateDark: "#243073",
  plateMid: "#3E50A6",
  plateLight: "#697EE0",
  barMid: "#8AA2E2",
  barLight: "#C7D6FA",
  white: "#FFFFFF",
  textSub: "#C8D7FF",
  pillBg: "#132266",
  pillHighlight: "#1D3185",
};

function parseArgs(argv) {
  const opts = {
    version: "v0.1.0",
    date: "2026-12-08",
    title: "Brogrammer",
    description: "Voice-controlled mobile-to-laptop dev bridge over local Wi-Fi",
    out: path.join(__dirname, "banner.svg"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--version" && argv[i + 1]) opts.version = argv[++i];
    else if (arg === "--date" && argv[i + 1]) opts.date = argv[++i];
    else if (arg === "--title" && argv[i + 1]) opts.title = argv[++i];
    else if (arg === "--description" && argv[i + 1]) opts.description = argv[++i];
    else if (arg === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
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

function starPath(cx, cy, rOuter, rInner) {
  const pts = [
    [cx, cy - rOuter],
    [cx + rInner, cy - rInner],
    [cx + rOuter, cy],
    [cx + rInner, cy + rInner],
    [cx, cy + rOuter],
    [cx - rInner, cy + rInner],
    [cx - rOuter, cy],
    [cx - rInner, cy - rInner],
  ];
  return `M ${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L ")} Z`;
}

function diamondPath(cx, cy, rx, ry) {
  return `M ${cx} ${cy - ry} L ${cx + rx} ${cy} L ${cx} ${cy + ry} L ${cx - rx} ${cy} Z`;
}

function buildDefs() {
  return `
  <defs>
    <clipPath id="banner-clip">
      <rect x="0" y="0" width="1200" height="360" rx="22" ry="22"/>
    </clipPath>

    <linearGradient id="sky-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${PALETTE.bgDeep}"/>
      <stop offset="52%" stop-color="${PALETTE.bgMid}"/>
      <stop offset="100%" stop-color="${PALETTE.bgLight}"/>
    </linearGradient>

    <radialGradient id="hero-aura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${PALETTE.cyan}" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="${PALETTE.emeraldBright}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${PALETTE.bgMid}" stop-opacity="0"/>
    </radialGradient>

    <radialGradient id="curl-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${PALETTE.gold}" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="${PALETTE.crimson}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${PALETTE.bgMid}" stop-opacity="0"/>
    </radialGradient>

    <linearGradient id="beam-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${PALETTE.cyanBright}" stop-opacity="0.28"/>
      <stop offset="65%" stop-color="${PALETTE.cyan}" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="${PALETTE.cyan}" stop-opacity="0"/>
    </linearGradient>

    <linearGradient id="beam-warm" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${PALETTE.gold}" stop-opacity="0.22"/>
      <stop offset="70%" stop-color="${PALETTE.peach}" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="${PALETTE.peach}" stop-opacity="0"/>
    </linearGradient>

    <linearGradient id="floor-sheen" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.floorTop}"/>
      <stop offset="30%" stop-color="${PALETTE.floorHighlight}"/>
      <stop offset="100%" stop-color="${PALETTE.floorTop}"/>
    </linearGradient>

    <clipPath id="stem-clip">
      <path d="M 208 164 C 204 202, 198 238, 204 268 C 208 282, 224 288, 248 288 C 272 288, 288 282, 292 268 C 298 238, 292 202, 288 164 Z"/>
    </clipPath>

    <clipPath id="mouth-clip">
      <path d="M 234 226 Q 248 242 262 226 Q 248 228 234 226 Z"/>
    </clipPath>

    <clipPath id="headband-clip">
      <path d="M 200 164 Q 248 152 296 164 L 294 182 Q 248 170 202 182 Z"/>
    </clipPath>
  </defs>`;
}

function buildStyles() {
  return `
  <style>
    .title {
      font-family: "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      font-weight: 800;
      letter-spacing: -1.5px;
    }
    .subtitle {
      font-family: "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      font-weight: 500;
    }
    .pill-text {
      font-family: "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      font-weight: 700;
      letter-spacing: 0.3px;
    }
    .kicker {
      font-family: "Segoe UI", "Inter", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      font-weight: 700;
      letter-spacing: 1.6px;
    }
    .curl-arm {
      transform-origin: 206px 206px;
      animation: bicepCurl 3.8s ease-in-out infinite;
    }
    .aura-pulse {
      transform-origin: 248px 185px;
      animation: softPulse 5s ease-in-out infinite;
    }
    .beam-sway {
      transform-origin: 110px 0px;
      animation: beamDrift 7.5s ease-in-out infinite;
    }
    .spark-float-a {
      animation: floatA 4.6s ease-in-out infinite;
    }
    .spark-float-b {
      animation: floatB 5.8s ease-in-out infinite;
    }
    .headband-tail {
      transform-origin: 292px 172px;
      animation: tailWave 3.8s ease-in-out infinite;
    }
    @keyframes bicepCurl {
      0%, 100% { transform: rotate(0deg); }
      50% { transform: rotate(8deg); }
    }
    @keyframes softPulse {
      0%, 100% { opacity: 0.85; transform: scale(1); }
      50% { opacity: 1; transform: scale(1.06); }
    }
    @keyframes beamDrift {
      0%, 100% { transform: rotate(0deg); opacity: 0.92; }
      50% { transform: rotate(1.6deg); opacity: 1; }
    }
    @keyframes floatA {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-6px); }
    }
    @keyframes floatB {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(5px); }
    }
    @keyframes tailWave {
      0%, 100% { transform: rotate(0deg); }
      50% { transform: rotate(-6deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .curl-arm, .aura-pulse, .beam-sway, .spark-float-a, .spark-float-b, .headband-tail {
        animation: none;
      }
    }
  </style>`;
}

function buildSky() {
  return `
  <g id="bg-sky">
    <rect x="0" y="0" width="1200" height="360" fill="url(#sky-grad)"/>
    <!-- Subtle cosmic twilight orbs in upper right -->
    <circle cx="1095" cy="68" r="140" fill="${PALETTE.cyan}" opacity="0.06"/>
    <circle cx="1095" cy="68" r="88" fill="${PALETTE.emeraldBright}" opacity="0.07"/>
    <circle cx="965" cy="325" r="120" fill="${PALETTE.crimson}" opacity="0.05"/>
  </g>`;
}

function buildGymSilhouettes() {
  return `
  <g id="bg-silhouettes">
    <!-- Far wall arched gym windows (low-contrast monochromatic silhouettes) -->
    <rect x="44" y="42" width="62" height="128" rx="31" fill="${PALETTE.silhouetteMid}" opacity="0.72"/>
    <rect x="128" y="42" width="62" height="128" rx="31" fill="${PALETTE.silhouetteMid}" opacity="0.58"/>
    <rect x="336" y="42" width="62" height="128" rx="31" fill="${PALETTE.silhouetteMid}" opacity="0.5"/>

    <!-- Background squat rack silhouette on far left -->
    <rect x="36" y="132" width="12" height="162" rx="6" fill="${PALETTE.silhouetteDark}"/>
    <rect x="108" y="132" width="12" height="162" rx="6" fill="${PALETTE.silhouetteDark}"/>
    <rect x="28" y="148" width="102" height="10" rx="5" fill="${PALETTE.silhouetteDark}"/>
    <rect x="16" y="176" width="126" height="7" rx="3.5" fill="${PALETTE.silhouetteLight}" opacity="0.65"/>
    <rect x="20" y="160" width="10" height="38" rx="5" fill="${PALETTE.silhouetteLight}" opacity="0.72"/>
    <rect x="128" y="160" width="10" height="38" rx="5" fill="${PALETTE.silhouetteLight}" opacity="0.72"/>

    <!-- Background weight rack & kettlebells behind right side of character -->
    <rect x="348" y="216" width="76" height="10" rx="5" fill="${PALETTE.silhouetteDark}"/>
    <rect x="348" y="254" width="76" height="10" rx="5" fill="${PALETTE.silhouetteDark}"/>
    <rect x="354" y="216" width="9" height="78" rx="4.5" fill="${PALETTE.silhouetteDark}"/>
    <rect x="409" y="216" width="9" height="78" rx="4.5" fill="${PALETTE.silhouetteDark}"/>
    <!-- Silhouette kettlebells on shelf -->
    <circle cx="374" cy="208" r="10" fill="${PALETTE.silhouetteLight}" opacity="0.68"/>
    <rect x="369" y="193" width="10" height="7" rx="3.5" fill="${PALETTE.silhouetteLight}" opacity="0.68"/>
    <circle cx="401" cy="206" r="12" fill="${PALETTE.silhouetteLight}" opacity="0.68"/>
    <rect x="395" y="189" width="12" height="8" rx="4" fill="${PALETTE.silhouetteLight}" opacity="0.68"/>

    <!-- Subtle circular weight-plate motif behind typography right edge -->
    <circle cx="1115" cy="296" r="78" fill="${PALETTE.silhouetteMid}" opacity="0.45"/>
    <circle cx="1115" cy="296" r="52" fill="${PALETTE.bgMid}" opacity="0.5"/>
    <circle cx="1115" cy="296" r="20" fill="${PALETTE.silhouetteLight}" opacity="0.45"/>
  </g>`;
}

function buildAtmosphere() {
  return `
  <g id="atmosphere">
    <!-- Concentric radial glow halo behind broccoli character -->
    <g class="aura-pulse">
      <circle cx="248" cy="186" r="168" fill="url(#hero-aura)"/>
      <circle cx="248" cy="186" r="118" fill="${PALETTE.cyan}" opacity="0.06"/>
      <circle cx="132" cy="148" r="74" fill="url(#curl-glow)"/>
    </g>

    <!-- Diagonal gym spotlight beams -->
    <g class="beam-sway">
      <polygon points="34,0 162,0 356,310 156,310" fill="url(#beam-grad)"/>
      <polygon points="184,0 248,0 412,310 318,310" fill="url(#beam-warm)"/>
    </g>
  </g>`;
}

function buildMidground() {
  return `
  <g id="midground">
    <!-- Gym floor plane with crisp cel-shaded lip -->
    <rect x="0" y="294" width="1200" height="66" fill="${PALETTE.floorBase}"/>
    <rect x="0" y="294" width="1200" height="9" fill="url(#floor-sheen)"/>

    <!-- Rounded rubber gym mat under the broccoli -->
    <rect x="116" y="296" width="268" height="16" rx="8" fill="${PALETTE.silhouetteLight}"/>
    <rect x="122" y="296" width="256" height="6" rx="3" fill="${PALETTE.cyan}" opacity="0.22"/>

    <!-- Ground contact shadow beneath broccoli -->
    <ellipse cx="248" cy="304" rx="72" ry="9" fill="${PALETTE.bgDeep}" opacity="0.72"/>
  </g>`;
}

function buildDumbbell() {
  return `
    <!-- Chunky Kurzgesagt Dumbbell in right hand -->
    <g transform="translate(128 144) rotate(-18)">
      <!-- Center steel grip bar -->
      <rect x="-42" y="-7" width="84" height="14" rx="7" fill="${PALETTE.barMid}"/>
      <rect x="-40" y="-6" width="80" height="4.5" rx="2.2" fill="${PALETTE.barLight}"/>

      <!-- Left outer & inner weight plates (hard-edged cel planes) -->
      <rect x="-60" y="-26" width="18" height="52" rx="9" fill="${PALETTE.plateDark}"/>
      <rect x="-60" y="-26" width="13" height="46" rx="6.5" fill="${PALETTE.plateMid}"/>
      <rect x="-58" y="-22" width="5" height="24" rx="2.5" fill="${PALETTE.plateLight}"/>
      <rect x="-56" y="-8" width="10" height="16" rx="4" fill="${PALETTE.crimson}"/>

      <rect x="-42" y="-33" width="17" height="66" rx="8.5" fill="${PALETTE.plateDark}"/>
      <rect x="-42" y="-33" width="12" height="58" rx="6" fill="${PALETTE.plateMid}"/>
      <rect x="-40" y="-28" width="5" height="28" rx="2.5" fill="${PALETTE.plateLight}"/>
      <rect x="-38" y="-26" width="9" height="7" rx="3.5" fill="${PALETTE.gold}"/>

      <!-- Right inner & outer weight plates -->
      <rect x="25" y="-33" width="17" height="66" rx="8.5" fill="${PALETTE.plateDark}"/>
      <rect x="25" y="-33" width="12" height="58" rx="6" fill="${PALETTE.plateMid}"/>
      <rect x="27" y="-28" width="5" height="28" rx="2.5" fill="${PALETTE.plateLight}"/>
      <rect x="29" y="-26" width="9" height="7" rx="3.5" fill="${PALETTE.gold}"/>

      <rect x="42" y="-26" width="18" height="52" rx="9" fill="${PALETTE.plateDark}"/>
      <rect x="42" y="-26" width="13" height="46" rx="6.5" fill="${PALETTE.plateMid}"/>
      <rect x="44" y="-22" width="5" height="24" rx="2.5" fill="${PALETTE.plateLight}"/>
      <rect x="46" y="-8" width="10" height="16" rx="4" fill="${PALETTE.crimson}"/>

      <!-- Glossy white specular highlights on plates -->
      <rect x="-39" y="-29" width="3" height="10" rx="1.5" fill="${PALETTE.white}" opacity="0.65"/>
      <rect x="28" y="-29" width="3" height="10" rx="1.5" fill="${PALETTE.white}" opacity="0.65"/>
    </g>`;
}

function buildBroccoliCharacter() {
  return `
  <g id="foreground">
    <!-- Stubby legs & crimson gym sneakers -->
    <g id="broccoli-legs">
      <!-- Right leg (viewer's left) -->
      <rect x="214" y="264" width="22" height="32" rx="11" fill="${PALETTE.stemShadow}"/>
      <rect x="214" y="264" width="15" height="29" rx="7.5" fill="${PALETTE.stemBase}"/>
      <path d="M 203 295 C 203 286, 214 282, 232 284 C 240 285, 241 292, 241 299 L 204 299 Z" fill="${PALETTE.crimsonDark}"/>
      <path d="M 205 294 C 206 287, 215 284, 229 285 C 235 286, 236 291, 236 295 Z" fill="${PALETTE.crimson}"/>
      <rect x="202" y="297" width="40" height="6" rx="3" fill="${PALETTE.white}"/>

      <!-- Left leg (viewer's right) -->
      <rect x="260" y="264" width="22" height="32" rx="11" fill="${PALETTE.stemShadow}"/>
      <rect x="260" y="264" width="15" height="29" rx="7.5" fill="${PALETTE.stemBase}"/>
      <path d="M 255 299 C 255 292, 256 285, 264 284 C 282 282, 293 286, 293 295 L 292 299 Z" fill="${PALETTE.crimsonDark}"/>
      <path d="M 260 295 C 260 291, 261 286, 267 285 C 281 284, 290 287, 291 294 Z" fill="${PALETTE.crimson}"/>
      <rect x="254" y="297" width="40" height="6" rx="3" fill="${PALETTE.white}"/>
    </g>

    <!-- Left arm (viewer's right) resting confidently on hip -->
    <g id="broccoli-left-arm">
      <path d="M 284 202 C 322 204, 336 232, 316 254 C 306 264, 292 264, 284 256 C 279 250, 282 241, 290 241 C 299 241, 304 236, 302 228 C 300 220, 290 218, 282 218 Z" fill="${PALETTE.stemShadow}"/>
      <path d="M 284 202 C 318 204, 330 228, 314 246 C 306 254, 296 254, 292 248 C 302 245, 308 236, 304 226 C 300 218, 290 216, 282 215 Z" fill="${PALETTE.stemBase}"/>
      <!-- Wristband on left wrist -->
      <rect x="285" y="242" width="13" height="17" rx="6.5" transform="rotate(-14 291 250)" fill="${PALETTE.crimson}"/>
    </g>

    <!-- Plump geometric broccoli-stem torso with hard-edged cel shading -->
    <g id="broccoli-torso" clip-path="url(#stem-clip)">
      <rect x="192" y="160" width="114" height="134" fill="${PALETTE.stemBase}"/>
      <!-- Crisp cel highlight on spotlight-facing left rim -->
      <path d="M 196 162 L 228 162 C 220 206, 218 248, 228 288 L 196 288 Z" fill="${PALETTE.stemHighlight}"/>
      <!-- Crisp cel shadow plane on lower-right side -->
      <path d="M 268 162 L 304 162 L 304 288 L 244 288 C 264 260, 272 212, 268 162 Z" fill="${PALETTE.stemShadow}"/>
      <!-- Under-headband cast shadow -->
      <path d="M 198 176 Q 248 166 298 176 L 298 188 Q 248 178 198 188 Z" fill="${PALETTE.emeraldDark}" opacity="0.24"/>
      <!-- Subtle geometric stalk-ridge accents -->
      <rect x="218" y="252" width="8" height="22" rx="4" fill="${PALETTE.stemHighlight}" opacity="0.65"/>
      <rect x="266" y="248" width="8" height="24" rx="4" fill="${PALETTE.emeraldDark}" opacity="0.22"/>
    </g>

    <!-- Minimalist Kurzgesagt face -->
    <g id="broccoli-face">
      <!-- Rosy coral cheeks -->
      <ellipse cx="218" cy="222" rx="9" ry="5.5" fill="${PALETTE.coral}" opacity="0.48"/>
      <ellipse cx="278" cy="222" rx="9" ry="5.5" fill="${PALETTE.coral}" opacity="0.48"/>

      <!-- Large glossy circular eyes -->
      <circle cx="232" cy="209" r="10.5" fill="${PALETTE.bgDeep}"/>
      <circle cx="228.5" cy="205.5" r="3.8" fill="${PALETTE.white}"/>
      <circle cx="235.5" cy="212.5" r="1.6" fill="${PALETTE.white}" opacity="0.8"/>

      <circle cx="264" cy="209" r="10.5" fill="${PALETTE.bgDeep}"/>
      <circle cx="260.5" cy="205.5" r="3.8" fill="${PALETTE.white}"/>
      <circle cx="267.5" cy="212.5" r="1.6" fill="${PALETTE.white}" opacity="0.8"/>

      <!-- Confident determined eyebrows (lineless capsules) -->
      <rect x="220" y="191" width="22" height="5.5" rx="2.75" transform="rotate(11 231 194)" fill="${PALETTE.emeraldDark}"/>
      <rect x="254" y="191" width="22" height="5.5" rx="2.75" transform="rotate(-11 265 194)" fill="${PALETTE.emeraldDark}"/>

      <!-- Cheerful confident grin -->
      <path d="M 234 226 Q 248 242 262 226 Q 248 228 234 226 Z" fill="${PALETTE.bgDeep}"/>
      <g clip-path="url(#mouth-clip)">
        <rect x="234" y="224" width="28" height="5.5" rx="2" fill="${PALETTE.white}"/>
        <ellipse cx="248" cy="240" rx="11" ry="6.5" fill="${PALETTE.coral}"/>
      </g>
    </g>

    <!-- Scalloped Broccoli Crown (layered cloud clusters: shadow -> midtone -> neon mint tips) -->
    <g id="broccoli-crown">
      <!-- Shadow base florets -->
      <circle cx="178" cy="146" r="32" fill="${PALETTE.emeraldDark}"/>
      <circle cx="204" cy="112" r="36" fill="${PALETTE.emeraldDark}"/>
      <circle cx="248" cy="96" r="42" fill="${PALETTE.emeraldDark}"/>
      <circle cx="294" cy="112" r="36" fill="${PALETTE.emeraldDark}"/>
      <circle cx="318" cy="146" r="32" fill="${PALETTE.emeraldDark}"/>
      <ellipse cx="248" cy="150" rx="74" ry="26" fill="${PALETTE.emeraldDark}"/>

      <!-- Midtone vibrant emerald floret clusters -->
      <circle cx="176" cy="140" r="27" fill="${PALETTE.emeraldMid}"/>
      <circle cx="202" cy="106" r="33" fill="${PALETTE.emeraldMid}"/>
      <circle cx="248" cy="90" r="39" fill="${PALETTE.emeraldMid}"/>
      <circle cx="292" cy="108" r="32" fill="${PALETTE.emeraldMid}"/>
      <circle cx="314" cy="140" r="26" fill="${PALETTE.emeraldMid}"/>
      <circle cx="216" cy="138" r="28" fill="${PALETTE.emeraldBright}"/>
      <circle cx="256" cy="128" r="32" fill="${PALETTE.emeraldBright}"/>
      <circle cx="286" cy="138" r="25" fill="${PALETTE.emeraldBright}"/>

      <!-- Upper-left cel-shaded luminous mint highlight caps -->
      <circle cx="172" cy="132" r="14" fill="${PALETTE.mintTip}"/>
      <circle cx="195" cy="96" r="21" fill="${PALETTE.emeraldBright}"/>
      <circle cx="190" cy="91" r="13" fill="${PALETTE.mintTip}"/>
      <circle cx="240" cy="80" r="25" fill="${PALETTE.emeraldBright}"/>
      <circle cx="234" cy="74" r="15" fill="${PALETTE.mintTip}"/>
      <circle cx="230" cy="70" r="7" fill="${PALETTE.mintGlow}"/>
      <circle cx="284" cy="96" r="15" fill="${PALETTE.emeraldBright}"/>
      <circle cx="280" cy="91" r="8" fill="${PALETTE.mintTip}"/>
      <circle cx="214" cy="126" r="11" fill="${PALETTE.mintTip}"/>

      <!-- Small crisp diamond leaf/highlight micro-accents on crown -->
      <path d="${diamondPath(206, 114, 4, 6)}" fill="${PALETTE.mintGlow}" opacity="0.85"/>
      <path d="${diamondPath(264, 96, 4.5, 6.5)}" fill="${PALETTE.mintTip}" opacity="0.9"/>
      <path d="${diamondPath(176, 146, 3.5, 5)}" fill="${PALETTE.emeraldDark}" opacity="0.45"/>
      <path d="${diamondPath(298, 128, 4, 5.5)}" fill="${PALETTE.emeraldDark}" opacity="0.4"/>
    </g>

    <!-- Crimson gym sweatband + fluttering tails -->
    <g id="broccoli-headband">
      <g class="headband-tail">
        <path d="M 290 166 C 308 162, 322 154, 332 162 C 322 172, 308 175, 290 176 Z" fill="${PALETTE.crimsonDark}"/>
        <path d="M 290 171 C 310 172, 326 174, 334 185 C 320 189, 304 184, 289 180 Z" fill="${PALETTE.crimson}"/>
      </g>
      <g clip-path="url(#headband-clip)">
        <rect x="196" y="150" width="104" height="36" fill="${PALETTE.crimson}"/>
        <rect x="262" y="150" width="40" height="36" fill="${PALETTE.crimsonDark}"/>
        <path d="M 198 170 Q 248 159 298 170 L 298 176 Q 248 165 198 176 Z" fill="${PALETTE.peach}"/>
      </g>
    </g>

    <!-- Anatomical RIGHT ARM (viewer's left) doing the dumbbell bicep curl -->
    <g class="curl-arm" id="broccoli-right-arm">
      <!-- Dumbbell behind fingers -->
      ${buildDumbbell()}

      <!-- Upper arm + flexed bicep bulge -->
      <path d="M 208 198 C 186 196, 166 200, 148 212 C 136 220, 134 234, 148 238 C 166 242, 188 232, 208 224 Z" fill="${PALETTE.stemShadow}"/>
      <path d="M 208 196 C 194 186, 174 184, 162 198 C 154 206, 144 214, 142 224 C 158 228, 184 222, 208 216 Z" fill="${PALETTE.stemBase}"/>
      <!-- Luminous cel highlight on flexed bicep peak -->
      <path d="M 194 192 C 184 187, 172 188, 166 198 C 176 196, 186 196, 194 200 Z" fill="${PALETTE.stemHighlight}"/>

      <!-- Forearm curling sharply upward to hand -->
      <path d="M 148 236 C 134 234, 124 222, 122 204 L 118 156 C 118 144, 136 142, 142 154 L 154 206 C 156 220, 158 234, 148 236 Z" fill="${PALETTE.stemShadow}"/>
      <path d="M 142 228 C 132 226, 124 214, 123 198 L 119 156 C 119 146, 132 145, 136 155 L 145 204 C 147 216, 147 226, 142 228 Z" fill="${PALETTE.stemBase}"/>
      <path d="M 128 206 L 122 158 C 122 152, 127 150, 129 156 L 134 204 Z" fill="${PALETTE.stemHighlight}" opacity="0.8"/>

      <!-- Crimson wristband on curling wrist -->
      <rect x="115" y="160" width="26" height="14" rx="7" transform="rotate(-14 128 167)" fill="${PALETTE.crimsonDark}"/>
      <rect x="115" y="160" width="20" height="12" rx="6" transform="rotate(-14 125 166)" fill="${PALETTE.crimson}"/>
      <rect x="118" y="164" width="16" height="3.5" rx="1.75" transform="rotate(-14 126 165)" fill="${PALETTE.peach}"/>

      <!-- Clenched fist wrapping over the dumbbell bar -->
      <g transform="translate(128 144) rotate(-18)">
        <rect x="-15" y="-12" width="30" height="24" rx="11" fill="${PALETTE.stemBase}"/>
        <rect x="-13" y="-11" width="9" height="18" rx="4.5" fill="${PALETTE.stemHighlight}"/>
        <rect x="-3" y="-12" width="9" height="19" rx="4.5" fill="${PALETTE.stemBase}"/>
        <rect x="7" y="-11" width="8" height="18" rx="4" fill="${PALETTE.stemShadow}"/>
        <!-- Thumb locking over knuckles -->
        <rect x="-12" y="3" width="18" height="9" rx="4.5" fill="${PALETTE.stemHighlight}"/>
      </g>

      <!-- Flex power sparks popping around the bicep & dumbbell -->
      <path d="M 164 176 L 176 162 L 170 179 Z" fill="${PALETTE.gold}"/>
      <path d="M 182 174 L 194 166 L 185 180 Z" fill="${PALETTE.coral}"/>
      <path d="M 76 122 L 90 112 L 86 126 Z" fill="${PALETTE.gold}"/>
    </g>
  </g>`;
}

function buildParticles() {
  return `
  <g id="particles">
    <!-- Floating 4-point stars & luminous micro-accents -->
    <g class="spark-float-a">
      <path d="${starPath(94, 78, 10, 2.8)}" fill="${PALETTE.gold}"/>
      <path d="${starPath(372, 92, 8.5, 2.4)}" fill="${PALETTE.cyanBright}"/>
      <path d="${starPath(1124, 72, 11, 3)}" fill="${PALETTE.gold}"/>
      <circle cx="148" cy="70" r="3.5" fill="${PALETTE.coral}"/>
      <circle cx="348" cy="144" r="3" fill="${PALETTE.mintTip}"/>
    </g>

    <g class="spark-float-b">
      <path d="${starPath(64, 232, 7.5, 2.2)}" fill="${PALETTE.cyanBright}" opacity="0.85"/>
      <path d="${starPath(406, 252, 7, 2)}" fill="${PALETTE.gold}" opacity="0.9"/>
      <path d="${starPath(1060, 286, 8, 2.3)}" fill="${PALETTE.mintTip}" opacity="0.85"/>
      <circle cx="388" cy="176" r="4" fill="${PALETTE.crimson}" opacity="0.85"/>
      <circle cx="1146" cy="144" r="3.5" fill="${PALETTE.coral}" opacity="0.8"/>
      <circle cx="1020" cy="64" r="3" fill="${PALETTE.cyanBright}" opacity="0.75"/>
    </g>

    <!-- Stylized geometric voice-wave bars floating near broccoli (nod to voice control) -->
    <g id="voice-waves" opacity="0.9">
      <rect x="348" y="114" width="6" height="16" rx="3" fill="${PALETTE.cyan}"/>
      <rect x="359" y="106" width="6" height="32" rx="3" fill="${PALETTE.cyanBright}"/>
      <rect x="370" y="111" width="6" height="22" rx="3" fill="${PALETTE.emeraldBright}"/>
      <rect x="381" y="117" width="6" height="10" rx="3" fill="${PALETTE.mintTip}"/>
    </g>
  </g>`;
}

function buildTypography({ title, description, version, date }) {
  const safeTitle = escapeXml(title);
  const safeDesc = escapeXml(description);
  const safeVersion = escapeXml(version);
  const safeDate = escapeXml(date);

  const versionWidth = Math.max(96, 46 + version.length * 10);
  const dateX = 468 + versionWidth + 14;
  const dateWidth = Math.max(132, 48 + date.length * 9.5);

  return `
  <g id="typography">
    <!-- Subtle luminous vertical separator between illustration and copy -->
    <rect x="434" y="64" width="3" height="214" rx="1.5" fill="${PALETTE.cyan}" opacity="0.22"/>

    <!-- Kicker pill -->
    <rect x="468" y="60" width="264" height="28" rx="14" fill="${PALETTE.pillBg}"/>
    <rect x="468" y="60" width="264" height="10" rx="5" fill="${PALETTE.pillHighlight}" opacity="0.45"/>
    <circle cx="486" cy="74" r="5" fill="${PALETTE.mintTip}"/>
    <text x="500" y="78.5" fill="${PALETTE.cyanBright}" font-size="11.5" class="kicker">OFFLINE VOICE • LOCAL WI-FI</text>

    <!-- Main title -->
    <text x="466" y="160" fill="${PALETTE.white}" font-size="70" class="title">${safeTitle}</text>

    <!-- Two-tone geometric accent underline -->
    <rect x="468" y="189" width="112" height="7" rx="3.5" fill="${PALETTE.emeraldBright}"/>
    <rect x="588" y="189" width="44" height="7" rx="3.5" fill="${PALETTE.cyan}"/>
    <circle cx="644" cy="192.5" r="3.5" fill="${PALETTE.gold}"/>

    <!-- Short description -->
    <text x="468" y="232" fill="${PALETTE.textSub}" font-size="20.5" class="subtitle">${safeDesc}</text>

    <!-- Version badge pill -->
    <g id="badge-version">
      <rect x="468" y="254" width="${versionWidth}" height="36" rx="18" fill="${PALETTE.pillBg}"/>
      <rect x="468" y="254" width="${versionWidth}" height="12" rx="6" fill="${PALETTE.pillHighlight}" opacity="0.45"/>
      <circle cx="488" cy="272" r="5.5" fill="${PALETTE.emeraldBright}"/>
      <circle cx="486.5" cy="270.5" r="2" fill="${PALETTE.mintGlow}"/>
      <text x="504" y="277.5" fill="${PALETTE.cyanBright}" font-size="15.5" class="pill-text">${safeVersion}</text>
    </g>

    <!-- Date badge pill -->
    <g id="badge-date">
      <rect x="${dateX}" y="254" width="${dateWidth}" height="36" rx="18" fill="${PALETTE.pillBg}"/>
      <rect x="${dateX}" y="254" width="${dateWidth}" height="12" rx="6" fill="${PALETTE.pillHighlight}" opacity="0.45"/>
      <path d="${starPath(dateX + 20, 272, 6.5, 2.2)}" fill="${PALETTE.gold}"/>
      <text x="${dateX + 36}" y="277.5" fill="${PALETTE.goldLight}" font-size="15.5" class="pill-text">${safeDate}</text>
    </g>
  </g>`;
}

export function renderBannerSvg(opts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 360" width="1200" height="360" role="img" aria-label="${escapeXml(opts.title)} — ${escapeXml(opts.description)} (${escapeXml(opts.version)}, ${escapeXml(opts.date)})">${buildDefs()}${buildStyles()}
  <g clip-path="url(#banner-clip)">${buildSky()}${buildGymSilhouettes()}${buildAtmosphere()}${buildMidground()}${buildBroccoliCharacter()}${buildParticles()}${buildTypography(opts)}
  </g>
</svg>
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const svg = renderBannerSvg(opts);
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, svg, "utf8");
  process.stdout.write(`Generated ${opts.out} (${Buffer.byteLength(svg, "utf8")} bytes)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
