export const SKYLINE_COLS = 29;
export const SKYLINE_ROWS = 5;
export const VAPOR_ROWS = 16;
export const MAX_VAPOR = 18;
export const WAVE_TICK_MS = 105;

export const STATIC_HEIGHTS: readonly number[] = [
  1, 2, 2, 3, 4, 3, 1, 2, 3, 4, 4, 5, 5, 4, 3, 1, 2, 3, 4, 4, 3, 3, 1, 2, 2, 3, 3, 2, 1,
];

export interface GridPoint {
  x: number;
  y: number;
}

export const STATIC_SPARKS: readonly GridPoint[] = [{ x: 23, y: 1 }];

export interface VaporParticle {
  x: number;
  y: number;
  age: number;
  maxLife: number;
  speed: number;
}

export interface VaporRenderRect {
  x: number;
  y: number;
  size: number;
  opacity: number;
}

export interface WaveSkylineState {
  phase: number;
  vapor: VaporParticle[];
}

export interface WaveFrame {
  state: WaveSkylineState;
  heights: number[];
  spray: GridPoint[];
  vaporRects: VaporRenderRect[];
}

export function createWaveState(): WaveSkylineState {
  return {
    phase: 0,
    vapor: [],
  };
}

export function buildVaporRenderRects(vapor: readonly VaporParticle[]): VaporRenderRect[] {
  const rects: VaporRenderRect[] = [];
  for (const p of vapor) {
    const lifeFade = Math.max(0, 1 - p.age / p.maxLife);
    const heightFade = Math.max(0, Math.min(1, p.y / (VAPOR_ROWS - SKYLINE_ROWS)));
    const opacity = +(lifeFade * heightFade * 0.58).toFixed(2);
    if (opacity <= 0.03) continue;
    const row = Math.round(p.y);
    if (row < 0 || row >= VAPOR_ROWS) continue;
    const size = row >= 9 ? 0.68 : row >= 5 ? 0.5 : 0.34;
    const off = +((1 - size) / 2).toFixed(2);
    rects.push({
      x: +(p.x + off).toFixed(2),
      y: +(row + off).toFixed(2),
      size,
      opacity,
    });
  }
  return rects;
}

export function stepWaveState(
  prev: WaveSkylineState,
  rng: () => number = Math.random,
): WaveFrame {
  const phase = prev.phase + 0.42;
  const heights: number[] = [];

  for (let x = 0; x < SKYLINE_COLS; x++) {
    const w1 = Math.sin(x * 0.51 - phase) * 0.44;
    const w2 = Math.sin(x * 0.87 - phase * 1.47 + 1.3) * 0.34;
    const w3 = Math.sin(x * 1.41 - phase * 0.83 + 2.7) * 0.24;
    const u = Math.max(0, Math.min(1, (w1 + w2 + w3 + 0.9) / 1.8));
    const shaped = Math.pow(u, 1.32);
    heights.push(Math.max(1, Math.min(SKYLINE_ROWS, Math.round(1 + shaped * (SKYLINE_ROWS - 1)))));
  }

  // Prevent long flat runs so crests stay uneven and organic.
  let run = 1;
  for (let x = 1; x < SKYLINE_COLS; x++) {
    if (heights[x] === heights[x - 1]) {
      run++;
      if (run > 3) {
        const dir =
          heights[x] >= SKYLINE_ROWS
            ? -1
            : heights[x] <= 1
              ? 1
              : Math.sin(x * 0.9 - phase) >= 0
                ? 1
                : -1;
        heights[x] += dir;
        run = 1;
      }
    } else {
      run = 1;
    }
  }

  const spray: GridPoint[] = [];
  for (let x = 0; x < SKYLINE_COLS - 1 && spray.length < 2; x++) {
    if (heights[x] === SKYLINE_ROWS && heights[x + 1] <= 3) {
      spray.push({ x: x + 1, y: 0 });
    }
  }

  const nextVapor: VaporParticle[] = prev.vapor
    .map((p) => {
      const drift = rng() < 0.25 ? (rng() < 0.55 ? 1 : -1) : 0;
      return {
        x: Math.max(0, Math.min(SKYLINE_COLS - 1, p.x + drift)),
        y: p.y - p.speed,
        age: p.age + 1,
        maxLife: p.maxLife,
        speed: p.speed,
      };
    })
    .filter((p) => p.age < p.maxLife && p.y >= 0.4);

  for (let x = 0; x < SKYLINE_COLS && nextVapor.length < MAX_VAPOR; x++) {
    const h = heights[x];
    const chance = h === 5 ? 0.38 : h === 4 ? 0.18 : h === 3 ? 0.05 : 0;
    if (chance > 0 && rng() < chance) {
      nextVapor.push({
        x,
        y: VAPOR_ROWS - h - 0.6,
        age: 0,
        maxLife: 16 + Math.floor(rng() * 10),
        speed: 0.48 + rng() * 0.28,
      });
    }
  }

  return {
    state: { phase, vapor: nextVapor },
    heights,
    spray,
    vaporRects: buildVaporRenderRects(nextVapor),
  };
}
