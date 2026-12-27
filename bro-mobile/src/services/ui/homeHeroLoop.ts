export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HeroSceneName = "look" | "type" | "boss";

export const HERO_CUT_MS = 120;
export const HERO_ORDER: readonly HeroSceneName[] = ["look", "type", "boss"];

export interface LookStep {
  offsetX: number;
  ms: number;
}

export const LOOK_STEPS: readonly LookStep[] = [
  { offsetX: 0, ms: 700 },
  { offsetX: 1, ms: 900 },
  { offsetX: 0, ms: 600 },
  { offsetX: -1, ms: 900 },
  { offsetX: 0, ms: 650 },
];

export type TypeStep =
  | { phase: "typing"; step: number; ms: number }
  | { phase: "error"; shake: number; ms: number };

export const TYPE_STEPS: readonly TypeStep[] = [
  ...Array.from({ length: 18 }, (_, step): TypeStep => ({ phase: "typing", step, ms: 160 })),
  { phase: "error", shake: -1, ms: 110 },
  { phase: "error", shake: 1, ms: 110 },
  { phase: "error", shake: 0, ms: 1900 },
];

export const BOSS_TICK_MS = 50;
export const BOSS_LOOP_TICKS = 160;
export const BOSS_CELL = 6;
export const BOSS_COLS = 40;
export const BOSS_ROWS = 20;
export const BOSS_SHIP_X = 18;
export const BOSS_SHIP_NOSE_X = 38;
export const BOSS_CANNON_PX = 46;
export const BOSS_CANNON_PY = 111;
export const BOSS_CANNON_LEN = 18;

// Scene 1: 16x18 Brogrammer Gorilla (exact trace from inverted-pixel-preview.jpg)
export const LOOK_OUTLINE_RECTS: readonly PixelRect[] = [
  { x: 5, y: 0, width: 6, height: 1 },
  { x: 4, y: 1, width: 1, height: 1 },
  { x: 11, y: 1, width: 1, height: 1 },
  { x: 3, y: 2, width: 1, height: 1 },
  { x: 12, y: 2, width: 1, height: 1 },
  { x: 2, y: 3, width: 1, height: 1 },
  { x: 13, y: 3, width: 1, height: 1 },
  { x: 1, y: 4, width: 1, height: 3 },
  { x: 14, y: 4, width: 1, height: 3 },
  { x: 0, y: 7, width: 2, height: 4 },
  { x: 14, y: 7, width: 2, height: 4 },
  { x: 1, y: 11, width: 1, height: 4 },
  { x: 14, y: 11, width: 1, height: 4 },
  { x: 2, y: 15, width: 1, height: 1 },
  { x: 13, y: 15, width: 1, height: 1 },
  { x: 3, y: 16, width: 1, height: 1 },
  { x: 12, y: 16, width: 1, height: 1 },
  { x: 4, y: 17, width: 8, height: 1 },
];

export const LOOK_FACE_RECTS: readonly PixelRect[] = [
  { x: 4, y: 6, width: 2, height: 1 },
  { x: 10, y: 6, width: 2, height: 1 },
  { x: 3, y: 7, width: 10, height: 1 },
  { x: 3, y: 8, width: 1, height: 1 },
  { x: 12, y: 8, width: 1, height: 1 },
  { x: 3, y: 9, width: 2, height: 1 },
  { x: 7, y: 9, width: 2, height: 1 },
  { x: 11, y: 9, width: 2, height: 1 },
  { x: 4, y: 10, width: 8, height: 1 },
  { x: 5, y: 11, width: 1, height: 1 },
  { x: 7, y: 11, width: 2, height: 1 },
  { x: 10, y: 11, width: 1, height: 1 },
  { x: 4, y: 12, width: 8, height: 2 },
  { x: 5, y: 15, width: 6, height: 1 },
];

// Scene 2: 44x24 Typing at Desk + ERROR! Speech Bubble
export const TYPE_GORILLA_RECTS: readonly PixelRect[] = [
  { x: 7, y: 3, width: 6, height: 1 },
  { x: 6, y: 4, width: 1, height: 1 },
  { x: 13, y: 4, width: 1, height: 1 },
  { x: 5, y: 5, width: 1, height: 1 },
  { x: 14, y: 5, width: 1, height: 1 },
  { x: 4, y: 6, width: 1, height: 2 },
  { x: 15, y: 6, width: 1, height: 2 },
  { x: 3, y: 8, width: 2, height: 3 },
  { x: 15, y: 8, width: 2, height: 3 },
  { x: 4, y: 11, width: 1, height: 3 },
  { x: 15, y: 11, width: 1, height: 3 },
  { x: 6, y: 7, width: 2, height: 1 },
  { x: 12, y: 7, width: 2, height: 1 },
  { x: 6, y: 8, width: 8, height: 1 },
  { x: 6, y: 9, width: 1, height: 1 },
  { x: 13, y: 9, width: 1, height: 1 },
  { x: 6, y: 10, width: 2, height: 1 },
  { x: 9, y: 10, width: 2, height: 1 },
  { x: 12, y: 10, width: 2, height: 1 },
  { x: 7, y: 11, width: 6, height: 1 },
  { x: 7, y: 12, width: 1, height: 1 },
  { x: 9, y: 12, width: 2, height: 1 },
  { x: 12, y: 12, width: 1, height: 1 },
  { x: 6, y: 13, width: 8, height: 2 },
  { x: 2, y: 14, width: 2, height: 4 },
  { x: 16, y: 14, width: 2, height: 4 },
  { x: 4, y: 15, width: 1, height: 3 },
  { x: 15, y: 15, width: 1, height: 3 },
];

export const TYPE_PAWS_A: readonly PixelRect[] = [
  { x: 6, y: 16, width: 3, height: 2 },
  { x: 11, y: 17, width: 3, height: 1 },
];

export const TYPE_PAWS_B: readonly PixelRect[] = [
  { x: 6, y: 17, width: 3, height: 1 },
  { x: 11, y: 16, width: 3, height: 2 },
];

export const TYPE_PAWS_SHOCK: readonly PixelRect[] = [
  { x: 5, y: 15, width: 3, height: 2 },
  { x: 12, y: 15, width: 3, height: 2 },
];

export const TYPE_MONITOR_RECTS: readonly PixelRect[] = [
  { x: 25, y: 10, width: 15, height: 1 },
  { x: 24, y: 11, width: 1, height: 6 },
  { x: 40, y: 11, width: 1, height: 6 },
  { x: 25, y: 16, width: 15, height: 1 },
  { x: 30, y: 17, width: 5, height: 1 },
  { x: 28, y: 18, width: 9, height: 1 },
];

export const TYPE_SCREEN_ERR_RECTS: readonly PixelRect[] = [
  { x: 30, y: 12, width: 1, height: 1 },
  { x: 34, y: 12, width: 1, height: 1 },
  { x: 31, y: 13, width: 3, height: 1 },
  { x: 30, y: 14, width: 1, height: 1 },
  { x: 34, y: 14, width: 1, height: 1 },
];

export const TYPE_BUBBLE_BORDER_RECTS: readonly PixelRect[] = [
  { x: 20, y: 0, width: 23, height: 1 },
  { x: 19, y: 1, width: 1, height: 7 },
  { x: 43, y: 1, width: 1, height: 7 },
  { x: 20, y: 8, width: 23, height: 1 },
  { x: 21, y: 9, width: 2, height: 1 },
  { x: 20, y: 10, width: 1, height: 1 },
];

export const TYPE_BUBBLE_TEXT_RECTS: readonly PixelRect[] = [
  // E
  { x: 21, y: 2, width: 3, height: 1 },
  { x: 21, y: 3, width: 1, height: 1 },
  { x: 21, y: 4, width: 3, height: 1 },
  { x: 21, y: 5, width: 1, height: 1 },
  { x: 21, y: 6, width: 3, height: 1 },
  // R
  { x: 25, y: 2, width: 2, height: 1 },
  { x: 25, y: 3, width: 1, height: 1 },
  { x: 27, y: 3, width: 1, height: 1 },
  { x: 25, y: 4, width: 2, height: 1 },
  { x: 25, y: 5, width: 1, height: 1 },
  { x: 27, y: 5, width: 1, height: 1 },
  { x: 25, y: 6, width: 1, height: 1 },
  { x: 27, y: 6, width: 1, height: 1 },
  // R
  { x: 29, y: 2, width: 2, height: 1 },
  { x: 29, y: 3, width: 1, height: 1 },
  { x: 31, y: 3, width: 1, height: 1 },
  { x: 29, y: 4, width: 2, height: 1 },
  { x: 29, y: 5, width: 1, height: 1 },
  { x: 31, y: 5, width: 1, height: 1 },
  { x: 29, y: 6, width: 1, height: 1 },
  { x: 31, y: 6, width: 1, height: 1 },
  // O
  { x: 33, y: 2, width: 3, height: 1 },
  { x: 33, y: 3, width: 1, height: 3 },
  { x: 35, y: 3, width: 1, height: 3 },
  { x: 33, y: 6, width: 3, height: 1 },
  // R
  { x: 37, y: 2, width: 2, height: 1 },
  { x: 37, y: 3, width: 1, height: 1 },
  { x: 39, y: 3, width: 1, height: 1 },
  { x: 37, y: 4, width: 2, height: 1 },
  { x: 37, y: 5, width: 1, height: 1 },
  { x: 39, y: 5, width: 1, height: 1 },
  { x: 37, y: 6, width: 1, height: 1 },
  { x: 39, y: 6, width: 1, height: 1 },
  // !
  { x: 41, y: 2, width: 1, height: 3 },
  { x: 41, y: 6, width: 1, height: 1 },
];

export function getTypeCodeRects(step: number): PixelRect[] {
  const a0 = 3 + (step % 3);
  const a1 = 2 + ((step + 1) % 4);
  const b0 = 2 + ((step + 2) % 3);
  const b1 = 3 + (step % 4);
  const rects: PixelRect[] = [
    { x: 26, y: 12, width: a0, height: 1 },
    { x: 26 + a0 + 1, y: 12, width: a1, height: 1 },
    { x: 26, y: 14, width: b0, height: 1 },
    { x: 26 + b0 + 1, y: 14, width: b1, height: 1 },
  ];
  if (step % 2 === 0) {
    rects.push({ x: 26 + b0 + 1 + b1 + 1, y: 14, width: 1, height: 1 });
  }
  return rects;
}

// Scene 3: Compact 1-bit pixel Boss Battle (40x20 grid, CELL=6 -> 240x120)
const BOSS_CORE_SPANS: Record<number, [number, number][]> = {
  2: [[38, 38]],
  3: [[36, 39]],
  4: [[36, 39]],
  5: [[36, 39]],
  6: [[35, 39]],
  7: [[35, 39]],
  8: [[35, 39]],
  9: [[35, 39]],
  10: [[35, 39]],
  11: [[35, 39]],
  12: [[35, 39]],
  13: [[36, 39]],
  14: [[36, 39]],
  15: [[37, 39]],
  16: [[37, 39]],
  17: [[38, 38]],
};

const BOSS_TENT_DEFS: [number, number, number][][] = [
  [[36, 3, 2], [33, 3, 2], [31, 2, 2], [28, 1, 1], [25, 2, 1], [23, 3, 1]],
  [[35, 6, 2], [32, 6, 2], [30, 7, 1], [27, 6, 1], [24, 7, 1], [22, 6, 1]],
  [[35, 10, 2], [32, 10, 2], [29, 11, 2], [26, 10, 1], [23, 11, 1], [20, 12, 1]],
  [[36, 14, 2], [33, 15, 2], [30, 16, 2], [27, 15, 1], [25, 17, 1], [23, 18, 1]],
];

function paintTentaclePath(waypoints: [number, number, number][]): Set<string> {
  const cells = new Set<string>();
  for (let i = 0; i < waypoints.length - 1; i++) {
    let [c, r, th0] = waypoints[i];
    const [c1, r1, th1] = waypoints[i + 1];
    const c0 = c;
    const r0 = r;
    while (c !== c1 || r !== r1) {
      const dc = c1 - c;
      const dr = r1 - r;
      const th = Math.abs(c - c0) + Math.abs(r - r0) < Math.abs(dc) + Math.abs(dr) ? th0 : th1;
      for (let dt = 0; dt < th; dt++) {
        const rr = r + dt;
        if (c >= 0 && c < BOSS_COLS && rr >= 0 && rr < BOSS_ROWS) {
          cells.add(`${c},${rr}`);
        }
      }
      if (dc !== 0 && Math.abs(dc) >= Math.abs(dr)) c += dc > 0 ? 1 : -1;
      else if (dr !== 0) r += dr > 0 ? 1 : -1;
    }
    for (let dt = 0; dt < th1; dt++) {
      const rr = r1 + dt;
      if (c1 >= 0 && c1 < BOSS_COLS && rr >= 0 && rr < BOSS_ROWS) {
        cells.add(`${c1},${rr}`);
      }
    }
  }
  return cells;
}

export const BOSS_CORE = new Set<string>();
for (const [rStr, spans] of Object.entries(BOSS_CORE_SPANS)) {
  const r = Number(rStr);
  for (const [c0, c1] of spans) {
    for (let c = c0; c <= c1; c++) {
      BOSS_CORE.add(`${c},${r}`);
    }
  }
}
BOSS_CORE.delete("37,3");

const BOSS_OWNER = new Map<string, number>();
export const BOSS_TENT_CELLS = new Set<string>();
BOSS_TENT_DEFS.forEach((wp, k) => {
  for (const key of paintTentaclePath(wp)) {
    if (!BOSS_CORE.has(key) && !BOSS_OWNER.has(key)) {
      BOSS_OWNER.set(key, k);
      BOSS_TENT_CELLS.add(key);
    }
  }
});

export const BOSS_ALL_WHITE = new Set<string>([...BOSS_CORE, ...BOSS_TENT_CELLS]);

export const BOSS_BFS_DIST = new Map<string, number>();
const bfsQueue: string[] = [];
for (const key of [...BOSS_CORE].sort()) {
  BOSS_BFS_DIST.set(key, 0);
  bfsQueue.push(key);
}
while (bfsQueue.length > 0) {
  const cur = bfsQueue.shift() as string;
  const [c, r] = cur.split(",").map(Number);
  for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nk = `${c + dc},${r + dr}`;
    if (BOSS_ALL_WHITE.has(nk) && !BOSS_BFS_DIST.has(nk)) {
      BOSS_BFS_DIST.set(nk, (BOSS_BFS_DIST.get(cur) ?? 0) + 1);
      bfsQueue.push(nk);
    }
  }
}

function isBossEdge(c: number, r: number): boolean {
  return [[-1, 0], [1, 0], [0, -1], [0, 1]].some(
    ([dc, dr]) => !BOSS_ALL_WHITE.has(`${c + dc},${r + dr}`),
  );
}

export interface BossCell {
  key: string;
  c: number;
  r: number;
  opacity: number;
}

export interface BossTentGroup {
  idx: number;
  sx: number;
  sy: number;
  mx: number;
  my: number;
  base: BossCell[];
  tip: BossCell[];
}

export interface BossMineLabel {
  key: string;
  x: number;
  y: number;
  text: string;
}

export const BOSS_CORE_CELLS: readonly BossCell[] = [...BOSS_CORE].sort().map((key) => {
  const [c, r] = key.split(",").map(Number);
  const opacity = isBossEdge(c, r) && (c + r) % 3 === 0 ? 0.84 : (c * 7 + r * 3) % 5 === 0 ? 0.92 : 1;
  return { key, c, r, opacity };
});

export const BOSS_TENT_GROUPS: readonly BossTentGroup[] = BOSS_TENT_DEFS.map((_, k) => {
  const kCells: string[] = [];
  for (const [key, ow] of BOSS_OWNER.entries()) {
    if (ow === k) kCells.push(key);
  }
  const roots = kCells.filter((key) => BOSS_BFS_DIST.get(key) === 1);
  const rootSet = roots.length > 0 ? roots : kCells;
  const sc = rootSet.reduce((s, key) => s + Number(key.split(",")[0]), 0) / rootSet.length;
  const sr = rootSet.reduce((s, key) => s + Number(key.split(",")[1]), 0) / rootSet.length;
  const maxD = Math.max(...kCells.map((key) => BOSS_BFS_DIST.get(key) ?? 1));
  const midD = Math.max(2, Math.floor(maxD / 2));
  const mids = kCells.filter((key) => BOSS_BFS_DIST.get(key) === midD);
  const midSet = mids.length > 0 ? mids : kCells;
  const mc = midSet.reduce((s, key) => s + Number(key.split(",")[0]), 0) / midSet.length;
  const mr = midSet.reduce((s, key) => s + Number(key.split(",")[1]), 0) / midSet.length;

  const base: BossCell[] = [];
  const tip: BossCell[] = [];
  for (const key of kCells.sort()) {
    const [c, r] = key.split(",").map(Number);
    const opacity = isBossEdge(c, r) && (c + r) % 2 === 0 ? 0.85 : 0.96;
    const cell: BossCell = { key, c, r, opacity };
    if ((BOSS_BFS_DIST.get(key) ?? 0) <= midD) base.push(cell);
    else tip.push(cell);
  }

  return {
    idx: k,
    sx: +(sc * BOSS_CELL + 5).toFixed(1),
    sy: +(sr * BOSS_CELL + 3).toFixed(1),
    mx: +(mc * BOSS_CELL + 3).toFixed(1),
    my: +(mr * BOSS_CELL + 3).toFixed(1),
    base,
    tip,
  };
});

export const BOSS_MINES: readonly BossMineLabel[] = (() => {
  const mines: BossMineLabel[] = [];
  for (let r = 0; r < BOSS_ROWS; r++) {
    for (let c = 33; c < BOSS_COLS; c++) {
      const key = `${c},${r}`;
      if (BOSS_ALL_WHITE.has(key)) continue;
      let cnt = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if ((dc !== 0 || dr !== 0) && BOSS_CORE.has(`${c + dc},${r + dr}`)) {
            cnt++;
          }
        }
      }
      if (cnt > 0) {
        mines.push({
          key,
          x: c * BOSS_CELL + 3,
          y: r * BOSS_CELL + 4.8,
          text: String(cnt),
        });
      }
    }
  }
  return mines;
})();

export interface BossLaser {
  x: number;
  y: number;
  tx: number;
  tr: number;
  tc: number;
}

export interface BossShell {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  ang: number;
  rem: number;
}

export interface BossSpark {
  x: number;
  y: number;
  life: number;
}

export interface BossBlast {
  x: number;
  y: number;
  life: number;
}

export interface BossStats {
  lasers: number;
  shells: number;
  kills: number;
  regrows: number;
}

export interface BossState {
  tick: number;
  alive: Set<string>;
  fadeIn: Map<string, number>;
  surge: boolean;
  shipY: number;
  shipTargetY: number;
  shipCooldown: number;
  cannonAngle: number;
  cannonTargetAngle: number;
  cannonPhase: "aim" | "charge";
  cannonTimer: number;
  cannonTarget: { tx: number; ty: number } | null;
  cannonRecoil: number;
  cannonCharge: number;
  lasers: BossLaser[];
  shells: BossShell[];
  sparks: BossSpark[];
  blasts: BossBlast[];
  baseAngles: [number, number, number, number];
  tipAngles: [number, number, number, number];
  faceOffsetX: number;
  thrusterScale: number;
  pupilOpacity: number;
  stats: BossStats;
}

const SWAY_CFG: readonly [number, number, number, number, number][] = [
  [3.6, 2.0, 2.8, 0.0, -0.6],
  [4.4, -1.8, -2.6, -1.0, -1.7],
  [3.6, 1.6, 2.4, -1.8, -2.4],
  [4.4, -2.0, -2.6, -0.5, -1.2],
];

function computeSway(timeSec: number): {
  baseAngles: [number, number, number, number];
  tipAngles: [number, number, number, number];
  faceOffsetX: number;
  thrusterScale: number;
} {
  const baseAngles: [number, number, number, number] = [0, 0, 0, 0];
  const tipAngles: [number, number, number, number] = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const [dur, bAmp, tAmp, bDelay, tDelay] = SWAY_CFG[k];
    baseAngles[k] = -bAmp * Math.cos((2 * Math.PI * (timeSec - bDelay)) / dur);
    tipAngles[k] = -tAmp * Math.cos((2 * Math.PI * (timeSec - tDelay)) / dur);
  }
  const faceOffsetX = -0.6 + 0.6 * Math.cos((2 * Math.PI * timeSec) / 3.6);
  const thrusterScale = Math.floor(timeSec / 0.09) % 2 === 0 ? 1 : 0.55;
  return { baseAngles, tipAngles, faceOffsetX, thrusterScale };
}

export function createBossState(): BossState {
  const sway = computeSway(0);
  return {
    tick: 0,
    alive: new Set<string>(BOSS_TENT_CELLS),
    fadeIn: new Map<string, number>(),
    surge: false,
    shipY: 24,
    shipTargetY: 24,
    shipCooldown: 6,
    cannonAngle: -28,
    cannonTargetAngle: -28,
    cannonPhase: "aim",
    cannonTimer: 18,
    cannonTarget: null,
    cannonRecoil: 0,
    cannonCharge: 0,
    lasers: [],
    shells: [],
    sparks: [],
    blasts: [],
    ...sway,
    pupilOpacity: 0.9,
    stats: { lasers: 0, shells: 0, kills: 0, regrows: 0 },
  };
}

export function stepBossState(
  prev: BossState,
  rng: () => number = Math.random,
): BossState {
  const tick = prev.tick + 1;
  const alive = new Set<string>(prev.alive);
  const fadeIn = new Map<string, number>(prev.fadeIn);
  const stats: BossStats = { ...prev.stats };

  for (const [key, rem] of [...fadeIn.entries()]) {
    if (rem <= 1) fadeIn.delete(key);
    else fadeIn.set(key, rem - 1);
  }

  const killCell = (key: string): void => {
    if (alive.delete(key)) {
      fadeIn.delete(key);
      stats.kills++;
    }
  };

  let shipY = prev.shipY + (prev.shipTargetY - prev.shipY) * 0.25;
  let shipTargetY = prev.shipTargetY;
  let shipCooldown = prev.shipCooldown - 1;
  const lasers: BossLaser[] = prev.lasers.map((l) => ({ ...l }));

  if (shipCooldown <= 0) {
    const upper = [...alive].filter((key) => Number(key.split(",")[1]) <= 12);
    let tc = 35;
    let tr = 4 + ((tick * 3) % 9);
    if (upper.length > 0) {
      const chosen = upper[Math.floor(rng() * upper.length)];
      [tc, tr] = chosen.split(",").map(Number);
      const sameRow = upper.filter((key) => Number(key.split(",")[1]) === tr);
      tc = Math.min(...sameRow.map((key) => Number(key.split(",")[0])));
    }
    shipTargetY = Math.max(4, Math.min(72, tr * BOSS_CELL - 3));
    lasers.push({ x: BOSS_SHIP_NOSE_X, y: Math.round(shipY + 5), tx: tc * BOSS_CELL, tr, tc });
    stats.lasers++;
    shipCooldown = 12;
  }

  let cannonRecoil = prev.cannonRecoil * 0.65;
  if (Math.abs(cannonRecoil) < 0.2) cannonRecoil = 0;
  const cannonAngle = prev.cannonAngle + (prev.cannonTargetAngle - prev.cannonAngle) * 0.22;
  let cannonTargetAngle = prev.cannonTargetAngle;
  let cannonPhase = prev.cannonPhase;
  let cannonTimer = prev.cannonTimer;
  let cannonTarget = prev.cannonTarget;
  let cannonCharge = prev.cannonCharge;
  const shells: BossShell[] = prev.shells.map((s) => ({ ...s }));

  if (cannonPhase === "aim") {
    cannonTimer--;
    cannonCharge = 0;
    if (cannonTimer <= 0) {
      const pool = [...alive];
      let tx = 190;
      let ty = 58;
      if (pool.length > 0) {
        const pick = pool[Math.floor(rng() * pool.length)];
        const [c, r] = pick.split(",").map(Number);
        tx = c * BOSS_CELL + 3;
        ty = r * BOSS_CELL + 3;
      }
      cannonTarget = { tx, ty };
      cannonTargetAngle = (Math.atan2(ty - BOSS_CANNON_PY, tx - BOSS_CANNON_PX) * 180) / Math.PI;
      cannonPhase = "charge";
      cannonTimer = 10;
    }
  } else {
    cannonTimer--;
    cannonCharge = 1 - cannonTimer / 10;
    if (cannonTimer <= 0 && cannonTarget) {
      const rad = (cannonAngle * Math.PI) / 180;
      const mx = BOSS_CANNON_PX + BOSS_CANNON_LEN * Math.cos(rad);
      const my = BOSS_CANNON_PY + BOSS_CANNON_LEN * Math.sin(rad);
      const dx = cannonTarget.tx - mx;
      const dy = cannonTarget.ty - my;
      const dist = Math.hypot(dx, dy) || 1;
      shells.push({
        x: mx,
        y: my,
        vx: (dx / dist) * 9,
        vy: (dy / dist) * 9,
        tx: cannonTarget.tx,
        ty: cannonTarget.ty,
        ang: (Math.atan2(dy, dx) * 180) / Math.PI,
        rem: Math.max(1, Math.ceil(dist / 9)),
      });
      stats.shells++;
      cannonRecoil = -3;
      cannonCharge = 0;
      cannonPhase = "aim";
      cannonTimer = 36;
    }
  }

  let surge = prev.surge;
  const sparks: BossSpark[] = prev.sparks.map((sp) => ({ ...sp }));
  const blasts: BossBlast[] = prev.blasts.map((b) => ({ ...b }));

  const activeLasers = lasers.filter((l) => {
    l.x += 14;
    if (l.x >= l.tx) {
      sparks.push({ x: l.tx, y: l.y - 2, life: 4 });
      const rowCells = [...alive].filter((key) => Math.abs(Number(key.split(",")[1]) - l.tr) <= 1);
      rowCells.sort((a, b) => Number(a.split(",")[0]) - Number(b.split(",")[0]));
      for (const key of rowCells.slice(0, surge ? 1 : 2)) killCell(key);
      return false;
    }
    return true;
  });

  const activeShells = shells.filter((s) => {
    s.x += s.vx;
    s.y += s.vy;
    s.rem--;
    if (s.rem <= 0) {
      blasts.push({ x: s.tx, y: s.ty, life: 10 });
      const effR = surge ? 9 : 16;
      for (const key of [...alive]) {
        const [c, r] = key.split(",").map(Number);
        if (Math.hypot(c * BOSS_CELL + 3 - s.tx, r * BOSS_CELL + 3 - s.ty) <= effR) {
          killCell(key);
        }
      }
      return false;
    }
    return true;
  });

  const ratio = alive.size / BOSS_TENT_CELLS.size;
  if (ratio < 0.35) surge = true;
  if (surge && ratio >= 0.75) surge = false;

  const regrowLimit = surge && tick % 4 === 0 ? 0 : tick % 8 === 0 ? 2 : -1;
  if (regrowLimit >= 0) {
    const frontier: string[] = [];
    for (const key of BOSS_TENT_CELLS) {
      if (alive.has(key)) continue;
      const [c, r] = key.split(",").map(Number);
      const touches = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dc, dr]) => {
        const nk = `${c + dc},${r + dr}`;
        return BOSS_CORE.has(nk) || alive.has(nk);
      });
      if (touches) frontier.push(key);
    }
    frontier.sort((a, b) => (BOSS_BFS_DIST.get(a) ?? 0) - (BOSS_BFS_DIST.get(b) ?? 0) || rng() - 0.5);
    const picked = regrowLimit > 0 ? frontier.slice(0, regrowLimit) : frontier;
    for (const key of picked) {
      alive.add(key);
      fadeIn.set(key, 3);
      stats.regrows++;
    }
  }

  const nextSparks = sparks.filter((sp) => --sp.life > 0);
  const nextBlasts = blasts.filter((b) => --b.life > 0);
  const sway = computeSway((tick * BOSS_TICK_MS) / 1000);
  const pupilOpacity = surge ? (tick % 4 < 2 ? 1 : 0.35) : 0.9;

  return {
    tick,
    alive,
    fadeIn,
    surge,
    shipY,
    shipTargetY,
    shipCooldown,
    cannonAngle,
    cannonTargetAngle,
    cannonPhase,
    cannonTimer,
    cannonTarget,
    cannonRecoil,
    cannonCharge,
    lasers: activeLasers,
    shells: activeShells,
    sparks: nextSparks,
    blasts: nextBlasts,
    ...sway,
    pupilOpacity,
    stats,
  };
}

export type HeroMode = "loop" | HeroSceneName;

export interface HeroCursor {
  mode: HeroMode;
  scene: HeroSceneName;
  step: number;
  inCut: boolean;
}

export function createHeroCursor(mode: HeroMode = "loop"): HeroCursor {
  return {
    mode,
    scene: mode === "loop" ? "look" : mode,
    step: 0,
    inCut: false,
  };
}

export interface HeroCursorStep {
  cursor: HeroCursor;
  shown: HeroSceneName | "cut";
  delayMs: number;
  resetBoss: boolean;
}

export function stepHeroCursor(prev: HeroCursor): HeroCursorStep {
  let scene = prev.scene;
  let step = prev.step;
  let inCut = prev.inCut;
  let resetBoss = false;

  if (inCut) {
    inCut = false;
    if (prev.mode === "loop") {
      const nextIdx = (HERO_ORDER.indexOf(scene) + 1) % HERO_ORDER.length;
      scene = HERO_ORDER[nextIdx];
    }
    step = 0;
    if (scene === "boss") resetBoss = true;
  }

  if (scene === "boss") {
    if (prev.mode === "loop" && step >= BOSS_LOOP_TICKS) {
      return {
        cursor: { mode: prev.mode, scene, step, inCut: true },
        shown: "cut",
        delayMs: HERO_CUT_MS,
        resetBoss,
      };
    }
    return {
      cursor: { mode: prev.mode, scene, step: step + 1, inCut: false },
      shown: "boss",
      delayMs: BOSS_TICK_MS,
      resetBoss,
    };
  }

  const steps = scene === "look" ? LOOK_STEPS : TYPE_STEPS;
  if (step >= steps.length) {
    if (prev.mode === "loop" || scene === "type") {
      return {
        cursor: { mode: prev.mode, scene, step, inCut: true },
        shown: "cut",
        delayMs: HERO_CUT_MS,
        resetBoss,
      };
    }
    step = 0;
  }

  return {
    cursor: { mode: prev.mode, scene, step: step + 1, inCut: false },
    shown: scene,
    delayMs: steps[step].ms,
    resetBoss,
  };
}
