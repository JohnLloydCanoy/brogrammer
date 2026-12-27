import {
  BOSS_ALL_WHITE,
  BOSS_BFS_DIST,
  BOSS_CORE_CELLS,
  BOSS_LOOP_TICKS,
  BOSS_TENT_CELLS,
  BOSS_TENT_GROUPS,
  LOOK_FACE_RECTS,
  LOOK_OUTLINE_RECTS,
  TYPE_BUBBLE_BORDER_RECTS,
  TYPE_BUBBLE_TEXT_RECTS,
  TYPE_GORILLA_RECTS,
  TYPE_MONITOR_RECTS,
  TYPE_PAWS_A,
  TYPE_PAWS_B,
  TYPE_PAWS_SHOCK,
  TYPE_SCREEN_ERR_RECTS,
  TYPE_STEPS,
  createBossState,
  createHeroCursor,
  getTypeCodeRects,
  stepBossState,
  stepHeroCursor,
  type PixelRect,
} from "../services/ui/homeHeroLoop";

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function assertInBounds(rects: readonly PixelRect[], maxW: number, maxH: number): void {
  for (const r of rects) {
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(maxW);
    expect(r.y + r.height).toBeLessThanOrEqual(maxH);
  }
}

describe("homeHeroLoop", () => {
  it("keeps all Scene 1 (16x18) and Scene 2 (44x24) rects inside their viewBoxes", () => {
    assertInBounds([...LOOK_OUTLINE_RECTS, ...LOOK_FACE_RECTS], 16, 18);
    expect(LOOK_OUTLINE_RECTS.length + LOOK_FACE_RECTS.length).toBe(32);

    assertInBounds(
      [
        ...TYPE_GORILLA_RECTS,
        ...TYPE_PAWS_A,
        ...TYPE_PAWS_B,
        ...TYPE_PAWS_SHOCK,
        ...TYPE_MONITOR_RECTS,
        ...TYPE_SCREEN_ERR_RECTS,
        ...TYPE_BUBBLE_BORDER_RECTS,
        ...TYPE_BUBBLE_TEXT_RECTS,
      ],
      44,
      24,
    );

    for (let step = 0; step < 18; step++) {
      assertInBounds(getTypeCodeRects(step), 44, 24);
    }
    expect(TYPE_STEPS.filter((s) => s.phase === "typing")).toHaveLength(18);
    expect(TYPE_STEPS.filter((s) => s.phase === "error")).toHaveLength(3);
  });

  it("has 62 core cells, 97 tentacle cells, and zero disconnected BFS cells", () => {
    expect(BOSS_CORE_CELLS).toHaveLength(62);
    expect(BOSS_TENT_CELLS.size).toBe(97);
    expect(BOSS_TENT_GROUPS).toHaveLength(4);
    const disconnected = [...BOSS_ALL_WHITE].filter((key) => !BOSS_BFS_DIST.has(key));
    expect(disconnected).toEqual([]);
  });

  it("runs a 160-tick boss battle with lasers, cannon shells, blasts, erosion, and regrowth", () => {
    const rng = makeRng(20261227);
    let state = createBossState();
    let blastsSeen = 0;

    for (let t = 0; t < BOSS_LOOP_TICKS; t++) {
      state = stepBossState(state, rng);
      if (state.blasts.length > 0) blastsSeen++;
    }

    expect(state.stats.lasers).toBeGreaterThanOrEqual(8);
    expect(state.stats.shells).toBeGreaterThanOrEqual(2);
    expect(state.stats.kills).toBeGreaterThan(0);
    expect(state.stats.regrows).toBeGreaterThan(0);
    expect(blastsSeen).toBeGreaterThan(0);
  });

  it("cycles hero loop strictly as look -> cut -> type -> cut -> boss -> cut -> look", () => {
    let cursor = createHeroCursor("loop");
    const transitions: string[] = [];
    let last: string | null = null;

    for (let i = 0; i < 300; i++) {
      const next = stepHeroCursor(cursor);
      cursor = next.cursor;
      if (next.shown !== last) {
        transitions.push(next.shown);
        last = next.shown;
      }
      if (transitions.length >= 7) break;
    }

    expect(transitions).toEqual(["look", "cut", "type", "cut", "boss", "cut", "look"]);
  });
});
