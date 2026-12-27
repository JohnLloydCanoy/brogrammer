import {
  MAX_VAPOR,
  SKYLINE_COLS,
  SKYLINE_ROWS,
  STATIC_HEIGHTS,
  STATIC_SPARKS,
  VAPOR_ROWS,
  createWaveState,
  stepWaveState,
} from "../services/ui/homeWaveSkyline";

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("homeWaveSkyline", () => {
  it("exports valid static skyline geometry for reduced-motion mode", () => {
    expect(STATIC_HEIGHTS).toHaveLength(SKYLINE_COLS);
    for (const h of STATIC_HEIGHTS) {
      expect(h).toBeGreaterThanOrEqual(1);
      expect(h).toBeLessThanOrEqual(SKYLINE_ROWS);
    }
    for (const s of STATIC_SPARKS) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThan(SKYLINE_COLS);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThan(SKYLINE_ROWS);
    }
  });

  it("maintains irregular crests (no flat runs > 3) and bounded spray/vapor over 200 ticks", () => {
    const rng = makeRng(20261227);
    let state = createWaveState();
    let minH = 99;
    let maxH = -1;
    let maxFlatTop = 0;
    let maxFlatAny = 0;
    let sprayFrames = 0;
    let maxVapor = 0;
    let vaporRectCount = 0;

    for (let i = 0; i < 200; i++) {
      const frame = stepWaveState(state, rng);
      state = frame.state;

      expect(frame.heights).toHaveLength(SKYLINE_COLS);
      expect(state.vapor.length).toBeLessThanOrEqual(MAX_VAPOR);
      if (state.vapor.length > maxVapor) maxVapor = state.vapor.length;

      let run = 1;
      for (let x = 0; x < frame.heights.length; x++) {
        const h = frame.heights[x];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
        expect(h).toBeGreaterThanOrEqual(1);
        expect(h).toBeLessThanOrEqual(SKYLINE_ROWS);
        if (x > 0) {
          run = h === frame.heights[x - 1] ? run + 1 : 1;
          if (h === SKYLINE_ROWS && run > maxFlatTop) maxFlatTop = run;
          if (run > maxFlatAny) maxFlatAny = run;
        }
      }

      if (frame.spray.length > 0) sprayFrames++;
      expect(frame.spray.length).toBeLessThanOrEqual(2);
      for (const s of frame.spray) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThan(SKYLINE_COLS);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThan(SKYLINE_ROWS);
      }

      for (const vr of frame.vaporRects) {
        vaporRectCount++;
        expect(vr.x).toBeGreaterThanOrEqual(0);
        expect(vr.x + vr.size).toBeLessThanOrEqual(SKYLINE_COLS);
        expect(vr.y).toBeGreaterThanOrEqual(0);
        expect(vr.y + vr.size).toBeLessThanOrEqual(VAPOR_ROWS);
        expect(vr.opacity).toBeGreaterThan(0);
        expect(vr.opacity).toBeLessThanOrEqual(0.58);
      }
    }

    expect(minH).toBe(1);
    expect(maxH).toBe(SKYLINE_ROWS);
    expect(maxFlatTop).toBeLessThanOrEqual(3);
    expect(maxFlatAny).toBeLessThanOrEqual(3);
    expect(sprayFrames).toBeGreaterThan(0);
    expect(maxVapor).toBeLessThanOrEqual(MAX_VAPOR);
    expect(vaporRectCount).toBeGreaterThan(0);
  });
});
