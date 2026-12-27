import { memo, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
import Svg, { ClipPath, Defs, G, Rect, Text as SvgText } from "react-native-svg";
import { HOME_FONTS, type HomeThemePalette } from "../../constants/homeThemes";
import {
  BOSS_CELL,
  BOSS_CORE_CELLS,
  BOSS_MINES,
  BOSS_SHIP_X,
  BOSS_TENT_GROUPS,
  LOOK_FACE_RECTS,
  LOOK_OUTLINE_RECTS,
  LOOK_STEPS,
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
  type BossState,
  type HeroCursor,
  type HeroSceneName,
  type PixelRect,
} from "../../services/ui/homeHeroLoop";

export interface HeroSceneLoopProps {
  palette: HomeThemePalette;
  active?: boolean;
}

function renderRects(rects: readonly PixelRect[], keyPrefix: string) {
  return rects.map((r, i) => (
    <Rect
      key={`${keyPrefix}-${i}`}
      x={r.x}
      y={r.y}
      width={r.width}
      height={r.height}
    />
  ));
}

const BossStaticCore = memo(function BossStaticCore({
  palette,
}: {
  palette: HomeThemePalette;
}) {
  return (
    <>
      <G>
        {BOSS_CORE_CELLS.map((cell) => (
          <Rect
            key={cell.key}
            x={cell.c * BOSS_CELL}
            y={cell.r * BOSS_CELL}
            width={BOSS_CELL}
            height={BOSS_CELL}
            fill={palette.gorillaFill}
            opacity={cell.opacity}
          />
        ))}
      </G>
      <G>
        {BOSS_MINES.map((m) => (
          <SvgText
            key={m.key}
            x={m.x}
            y={m.y}
            fontFamily={HOME_FONTS.monoMedium}
            fontSize={5}
            fill={palette.textMuted}
            textAnchor="middle"
          >
            {m.text}
          </SvgText>
        ))}
      </G>
      <G>
        <Rect x={34} y={113} width={24} height={6} fill={palette.borderStrong} />
        <Rect x={38} y={109} width={16} height={4} fill={palette.textSecondary} />
        <Rect x={42} y={108} width={8} height={4} fill={palette.textPrimary} />
        <Rect x={44.5} y={110} width={3} height={3} fill={palette.canvas} />
        <Rect x={37} y={115} width={4} height={2} fill={palette.canvas} />
        <Rect x={44} y={115} width={4} height={2} fill={palette.canvas} />
        <Rect x={51} y={115} width={4} height={2} fill={palette.canvas} />
      </G>
    </>
  );
});

const LookScene = memo(function LookScene({
  palette,
  offsetX,
}: {
  palette: HomeThemePalette;
  offsetX: number;
}) {
  return (
    <Svg width={96} height={108} viewBox="0 0 16 18">
      <G fill={palette.gorillaFill}>
        {renderRects(LOOK_OUTLINE_RECTS, "look-out")}
        <G translateX={offsetX}>{renderRects(LOOK_FACE_RECTS, "look-face")}</G>
      </G>
    </Svg>
  );
});

const TypeScene = memo(function TypeScene({
  palette,
  step,
  showError,
  shake,
}: {
  palette: HomeThemePalette;
  step: number;
  showError: boolean;
  shake: number;
}) {
  const paws = showError ? TYPE_PAWS_SHOCK : step % 2 === 0 ? TYPE_PAWS_A : TYPE_PAWS_B;

  return (
    <Svg width={220} height={120} viewBox="0 0 44 24">
      <G fill={palette.gorillaFill}>
        {renderRects(TYPE_GORILLA_RECTS, "type-g")}
        {renderRects(paws, "type-paws")}
      </G>
      <Rect x={5} y={18} width={10} height={1} fill={palette.borderStrong} />
      <Rect x={1} y={19} width={42} height={1} fill={palette.gorillaFill} />
      <Rect x={2} y={20} width={40} height={1} fill={palette.borderDefault} />
      <Rect x={2} y={21} width={2} height={3} fill={palette.gorillaFill} />
      <Rect x={40} y={21} width={2} height={3} fill={palette.gorillaFill} />
      <G fill={palette.gorillaFill}>{renderRects(TYPE_MONITOR_RECTS, "type-mon")}</G>
      <Rect x={25} y={11} width={15} height={5} fill={palette.well} />
      {showError ? (
        <>
          <G fill={palette.dangerBorder}>{renderRects(TYPE_SCREEN_ERR_RECTS, "type-err")}</G>
          <G translateX={shake}>
            <Rect x={20} y={1} width={23} height={7} fill={palette.dangerMuted} />
            <G fill={palette.dangerBorder}>{renderRects(TYPE_BUBBLE_BORDER_RECTS, "type-bb")}</G>
            <G fill={palette.dangerText}>{renderRects(TYPE_BUBBLE_TEXT_RECTS, "type-bt")}</G>
          </G>
        </>
      ) : (
        <G fill={palette.gorillaFill} opacity={0.75}>
          {renderRects(getTypeCodeRects(step), "type-code")}
        </G>
      )}
    </Svg>
  );
});

function BossScene({
  palette,
  boss,
}: {
  palette: HomeThemePalette;
  boss: BossState;
}) {
  return (
    <Svg width={240} height={120} viewBox="0 0 240 120">
      <Defs>
        <ClipPath id="bossClip">
          <Rect x={0} y={0} width={240} height={120} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#bossClip)">
        <BossStaticCore palette={palette} />

        {/* Monster face with breathing & rage pupil pulse */}
        <G translateX={boss.faceOffsetX}>
          <Rect x={214} y={44} width={9} height={6} fill={palette.canvas} />
          <Rect x={214} y={43} width={4} height={2} fill={palette.gorillaFill} />
          <Rect
            x={216}
            y={46}
            width={3}
            height={3}
            fill={palette.textPrimary}
            opacity={boss.pupilOpacity}
          />
          <Rect x={226} y={40} width={7} height={5} fill={palette.canvas} />
          <Rect
            x={227}
            y={42}
            width={2}
            height={2}
            fill={palette.textPrimary}
            opacity={boss.pupilOpacity}
          />
          <Rect x={222} y={35} width={4} height={3} fill={palette.canvas} />
          <Rect
            x={223}
            y={36}
            width={2}
            height={2}
            fill={palette.textPrimary}
            opacity={boss.pupilOpacity}
          />
          <Rect x={213} y={62} width={24} height={10} fill={palette.canvas} />
          <Rect x={215} y={62} width={2} height={3} fill={palette.gorillaFill} />
          <Rect x={220} y={62} width={3} height={4} fill={palette.gorillaFill} />
          <Rect x={226} y={62} width={2} height={3} fill={palette.gorillaFill} />
          <Rect x={232} y={62} width={3} height={3} fill={palette.gorillaFill} />
          <Rect x={217} y={68} width={3} height={4} fill={palette.gorillaFill} />
          <Rect x={223} y={69} width={2} height={3} fill={palette.gorillaFill} />
          <Rect x={229} y={68} width={3} height={4} fill={palette.gorillaFill} />
        </G>

        {/* 4 articulated swaying/destructible/regrowing tentacles */}
        <G>
          {BOSS_TENT_GROUPS.map((tg) => (
            <G
              key={tg.idx}
              rotation={boss.baseAngles[tg.idx]}
              originX={tg.sx}
              originY={tg.sy}
            >
              {tg.base.map((cell) => {
                const alive = boss.alive.has(cell.key);
                const fading = boss.fadeIn.has(cell.key);
                const op = !alive ? 0 : fading ? cell.opacity * 0.45 : cell.opacity;
                return (
                  <Rect
                    key={cell.key}
                    x={cell.c * BOSS_CELL - 0.2}
                    y={cell.r * BOSS_CELL - 0.2}
                    width={BOSS_CELL + 0.4}
                    height={BOSS_CELL + 0.4}
                    fill={palette.gorillaFill}
                    opacity={op}
                  />
                );
              })}
              <G rotation={boss.tipAngles[tg.idx]} originX={tg.mx} originY={tg.my}>
                {tg.tip.map((cell) => {
                  const alive = boss.alive.has(cell.key);
                  const fading = boss.fadeIn.has(cell.key);
                  const op = !alive ? 0 : fading ? cell.opacity * 0.45 : cell.opacity;
                  return (
                    <Rect
                      key={cell.key}
                      x={cell.c * BOSS_CELL - 0.2}
                      y={cell.r * BOSS_CELL - 0.2}
                      width={BOSS_CELL + 0.4}
                      height={BOSS_CELL + 0.4}
                      fill={palette.gorillaFill}
                      opacity={op}
                    />
                  );
                })}
              </G>
            </G>
          ))}
        </G>

        {/* Dynamic lasers, shells, sparks & shockwaves */}
        <G>
          {boss.lasers.map((l, i) => (
            <G key={`l-${i}`}>
              <Rect x={l.x - 4} y={l.y} width={4} height={2} fill={palette.borderStrong} />
              <Rect x={l.x} y={l.y} width={10} height={2} fill={palette.textPrimary} />
            </G>
          ))}
          {boss.shells.map((s, i) => (
            <G key={`s-${i}`} translateX={s.x} translateY={s.y} rotation={s.ang}>
              <Rect x={-11} y={-1.5} width={4} height={3} fill={palette.borderDefault} />
              <Rect x={-6} y={-2} width={4} height={4} fill={palette.borderStrong} />
              <Rect x={-2} y={-3} width={6} height={6} fill={palette.textPrimary} />
            </G>
          ))}
          {boss.sparks.map((sp, i) => (
            <G key={`sp-${i}`} opacity={sp.life / 4}>
              <Rect
                x={sp.x - 1}
                y={sp.y - 1}
                width={8}
                height={8}
                fill="none"
                stroke={palette.textPrimary}
                strokeWidth={1}
              />
              <Rect x={sp.x - 3} y={sp.y + 1} width={2} height={2} fill={palette.gorillaFill} />
            </G>
          ))}
          {boss.blasts.map((b, i) => {
            const p = 1 - b.life / 10;
            const size = Math.round(14 + p * 26);
            const half = size / 2;
            return (
              <G key={`b-${i}`} opacity={1 - p}>
                <Rect
                  x={b.x - half}
                  y={b.y - half}
                  width={size}
                  height={size}
                  fill="none"
                  stroke={palette.textPrimary}
                  strokeWidth={1.4}
                />
                <Rect x={b.x - half - 3} y={b.y - 4} width={2.5} height={2.5} fill={palette.textPrimary} />
                <Rect x={b.x + half + 1} y={b.y + 2} width={2.5} height={2.5} fill={palette.gorillaFill} />
                <Rect x={b.x - 6} y={b.y - half - 3} width={2.5} height={2.5} fill={palette.borderStrong} />
                <Rect x={b.x + 4} y={b.y + half + 1} width={2.5} height={2.5} fill={palette.borderStrong} />
                <Rect x={b.x - half - 2} y={b.y + 6} width={2} height={2} fill={palette.gorillaFill} />
                <Rect x={b.x + half + 2} y={b.y - 7} width={2} height={2} fill={palette.textPrimary} />
              </G>
            );
          })}
        </G>

        {/* Unit 2: Pivoting cannon barrel */}
        <G translateX={46} translateY={111}>
          <G rotation={boss.cannonAngle}>
            <G translateX={boss.cannonRecoil}>
              <Rect x={-2} y={-3} width={19} height={6} fill={palette.textPrimary} />
              <Rect x={4} y={-4} width={6} height={1} fill={palette.borderStrong} />
              <Rect x={4} y={3} width={6} height={1} fill={palette.borderStrong} />
              <Rect x={14} y={-3.5} width={3} height={7} fill={palette.gorillaFill} />
              <Rect x={11} y={-1} width={2} height={2} fill={palette.canvas} />
              <Rect x={15.5} y={-2} width={1.5} height={4} fill={palette.canvas} />
              <G translateX={18} opacity={boss.cannonCharge}>
                <Rect x={-2} y={-2} width={4} height={4} fill={palette.textPrimary} />
                <Rect x={-4} y={-0.5} width={8} height={1} fill={palette.borderStrong} />
                <Rect x={-0.5} y={-4} width={1} height={8} fill={palette.borderStrong} />
              </G>
            </G>
          </G>
        </G>

        {/* Unit 1: Patrolling spaceship */}
        <G translateX={BOSS_SHIP_X} translateY={boss.shipY}>
          <G
            originX={0}
            originY={6}
            scaleX={boss.thrusterScale}
            opacity={boss.thrusterScale > 0.8 ? 0.9 : 0.35}
          >
            <Rect x={-4} y={4} width={4} height={4} fill={palette.borderStrong} />
            <Rect x={-7} y={5} width={3} height={2} fill={palette.textMuted} />
          </G>
          <Rect x={0} y={0} width={5} height={3} fill={palette.borderStrong} />
          <Rect x={0} y={9} width={5} height={3} fill={palette.borderStrong} />
          <Rect x={0} y={3} width={11} height={2} fill={palette.textPrimary} />
          <Rect x={0} y={5} width={17} height={2} fill={palette.textPrimary} />
          <Rect x={0} y={7} width={11} height={2} fill={palette.textPrimary} />
          <Rect x={17} y={5} width={3} height={2} fill={palette.gorillaFill} />
          <Rect x={7} y={5} width={4} height={2} fill={palette.canvas} />
        </G>
      </G>
    </Svg>
  );
}

interface HeroViewState {
  shown: HeroSceneName | "cut";
  lookOffsetX: number;
  typeStep: number;
  typeShowError: boolean;
  typeShake: number;
  boss: BossState;
}

export function HeroSceneLoop({ palette, active = true }: HeroSceneLoopProps) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  const cursorRef = useRef<HeroCursor>(createHeroCursor("loop"));
  const bossRef = useRef<BossState>(createBossState());

  const [view, setView] = useState<HeroViewState>(() => ({
    shown: "look",
    lookOffsetX: 0,
    typeStep: 0,
    typeShowError: false,
    typeShake: 0,
    boss: bossRef.current,
  }));

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const motionSub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      setReduceMotion(enabled);
    });
    const appSub = AppState.addEventListener("change", (next) => {
      setAppActive(next === "active");
    });
    return () => {
      mounted = false;
      motionSub.remove();
      appSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!active || !appActive || reduceMotion) {
      if (reduceMotion) {
        setView((prev) => ({ ...prev, shown: "look", lookOffsetX: 0 }));
      }
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const result = stepHeroCursor(cursorRef.current);
      const prevCursor = cursorRef.current;
      cursorRef.current = result.cursor;

      if (result.resetBoss) {
        bossRef.current = createBossState();
      }

      if (result.shown === "cut") {
        setView((prev) => ({ ...prev, shown: "cut" }));
      } else if (result.shown === "look") {
        const frame = LOOK_STEPS[prevCursor.step] ?? LOOK_STEPS[0];
        setView((prev) => ({
          ...prev,
          shown: "look",
          lookOffsetX: frame.offsetX,
        }));
      } else if (result.shown === "type") {
        const frame = TYPE_STEPS[prevCursor.step] ?? TYPE_STEPS[0];
        setView((prev) => ({
          ...prev,
          shown: "type",
          typeStep: frame.phase === "typing" ? frame.step : 0,
          typeShowError: frame.phase === "error",
          typeShake: frame.phase === "error" ? frame.shake : 0,
        }));
      } else {
        bossRef.current = stepBossState(bossRef.current);
        setView((prev) => ({
          ...prev,
          shown: "boss",
          boss: bossRef.current,
        }));
      }

      timer = setTimeout(tick, result.delayMs);
    };

    tick();

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [active, appActive, reduceMotion]);

  return (
    <View style={styles.frame} accessibilityLabel="Brogrammer animated hero">
      {view.shown === "look" ? (
        <LookScene palette={palette} offsetX={view.lookOffsetX} />
      ) : view.shown === "type" ? (
        <TypeScene
          palette={palette}
          step={view.typeStep}
          showError={view.typeShowError}
          shake={view.typeShake}
        />
      ) : view.shown === "boss" ? (
        <BossScene palette={palette} boss={view.boss} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: 240,
    height: 124,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 3,
  },
});
