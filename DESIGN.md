# Brogrammer Design System — Obsidian Terminal

**Source of Truth:** [`bro-mobile/src/components/ui/tokens.ts`](bro-mobile/src/components/ui/tokens.ts)  
**Verified By:** [`bro-mobile/src/__tests__/designTokens.test.ts`](bro-mobile/src/__tests__/designTokens.test.ts)  
**Target Platform:** Android-first React Native (Expo) dark developer cockpit · **Density:** `8/10` (Dense / Tooling)

---

## 1. Design Direction & Principles

Synthesized via `ui-ux-pro-max` (`Dark Mode (OLED)`, `Developer Mono`, `react-native` stack, Android mobile ergonomics):

- **OLED-first dark neutrality:** Deep obsidian canvas (`#070A0F`) minimizes glare and power draw while keeping terminal output legible at night.
- **Tonal elevation, zero heavy effects:** Hierarchy comes from monotonic luminance steps (`level0` → `level4`) and crisp single hairlines—never blur layers, glassmorphism, or Android elevation shadow stacks.
- **High-density calm:** Compact 4dp/8dp rhythm (`Density 8/10`) fits dense logs, diffs, and tabs without shrinking tap targets below Android 48dp / iOS 44pt minimums.
- **One-handed thumb reach:** Primary actions, composer pill, voice dock, suggestions, and sheets live in the bottom thumb arc; top chrome is compact and read-mostly.
- **Run Emerald restraint:** `#22C55E` is reserved for primary execute CTAs, active/online indicators, and focus confirmation—never decorative borders.

---

## 2. React Native (Expo) Hard Constraints

| Constraint | Required Pattern | Banned Pattern |
|---|---|---|
| Styling | `StyleSheet.create` referencing `tokens.ts` constants | CSS, Tailwind/NativeWind, inline style objects in hot render paths |
| Press feedback | `<Pressable>` with `pressed` state (`opacity: TOUCH.pressedOpacity` `0.78` or `pressedBg`), zero layout shift | `:hover`, `TouchableOpacity` in new code, scale/size transforms that shift siblings |
| Blur & translucency | Solid `SCRIMS` + tonal `SURFACES` (`level0`–`level4`) | `BlurView`, glassmorphism, translucent backdrop blur on Android |
| Borders | Single hairline (`1px`) on top-level cards/sheets/wells only | Nested `1px` borders (bordered box inside bordered box) |
| Dynamic Type | Preserve `allowFontScaling`, use flexible `minHeight` (never fixed `height` on text containers) | Fixed pixel heights that clip scaled text |
| Safe areas | Apply top/bottom safe-area insets to fixed headers, composer bars, sheets, and drawers | Interactive controls under status bar, notch, or gesture bar |
| Motion | Short shared `MOTION` durations (`100–220 ms`), respect reduced-motion settings | Long spring choreography or blocking transitions |

---

## 3. Surface Elevation Hierarchy

Each step increases relative luminance monotonically (`level0 < level1 < level2 < level3 < level4`).

| Level | Token | Hex | Preset (`SURFACE_STYLES`) | Component Mapping |
|---|---|---|---|---|
| 0 | `SURFACES.canvas` | `#070A0F` | `canvas` | Root screen background (`App`, `ChatScreen`, `Home`, `SettingsScreen`), `XtermView` canvas, OLED gutters |
| 1 | `SURFACES.well` | `#0F141D` | `well` | Recessed code blocks, terminal/log wells, diff containers, input wells |
| 2 | `SURFACES.card` | `#161D29` | `card`, `composerPill` | Standard cards, `SessionHeader`, `TerminalTabBar`, `InputPill` composer, `SideNavDrawer` body |
| 3 | `SURFACES.elevated` | `#1E2736` | `elevated`, `bottomSheet` | `ModalSheet`, dialogs, `ActionMenu`, `SuggestionTray`, `LiveVoiceDock`, selected rows |
| 4 | `SURFACES.highlight` | `#273246` | `highlight` | Pressed states, secondary button fills, active chips, keyboard accessory keys |

**Scrims (`SCRIMS`):**
- `modal`: `rgba(4, 6, 10, 0.78)` — isolates `ModalSheet` / dialogs without blur
- `camera`: `rgba(7, 10, 15, 0.62)` — QR viewfinder framing in `ScanningScreen`
- `pill`: `rgba(15, 20, 29, 0.88)` — floating status badges over live camera/terminal

**Border Rule:** Use `SURFACE_STYLES.well` or `SURFACE_STYLES.elevated` borders at most **one layer deep**. Items placed inside a bordered sheet or card rely on tonal step separation (`card` ↔ `well` ↔ `elevated` ↔ `highlight`), never a second nested `1px` border.

---

## 4. Locked Color Palette & WCAG AA Contrast

All normal text pairs and filled button pairs are mathematically verified `>= 4.5:1`; interactive focus/strong borders are `>= 3.0:1` across `level0`–`level3`.

### Borders & Dividers
| Token | Hex | Role & Contrast |
|---|---|---|
| `borderSubtle` | `#243044` | Recessed well hairlines, subtle list dividers |
| `borderDefault` | `#334155` | Sheet top edge, composer pill border, secondary button border |
| `borderStrong` | `#64748B` | High-emphasis non-text control boundary (`3.16:1–4.17:1` on L0–L3) |
| `borderFocus` | `#34D399` | Focused input / active command border (`7.81:1–10.31:1` on L0–L3) |

### Text Hierarchy
| Token | Hex | Contrast on L0–L3 | Contrast on L4 | Usage |
|---|---|---|---|---|
| `textPrimary` | `#F1F5F9` | `13.71–18.10:1` | `11.75:1` | Headings, active labels, terminal text (avoids `#FFFFFF` halation) |
| `textSecondary` | `#CBD5E1` | `10.11–13.35:1` | `8.67:1` | Body prose, secondary values, descriptions |
| `textMuted` | `#94A3B8` | `5.86–7.73:1` | `5.02:1` | Section labels, captions, timestamps, placeholders |
| `textDisabled` | `#64748B` | — | — | Disabled controls only (`opacity: 0.42`) |

### Accent & Semantic Roles
| Role | Fill / Strong | Pressed | Muted Badge Bg | Text on Surface / Muted | On Filled (`contrast`) |
|---|---|---|---|---|---|
| **Primary (Run Emerald)** | `accent: #22C55E` | `accentPressed: #16A34A` | `accentMuted: #123524` | `accentText: #4ADE80` (`7.72:1` on badge) | `onAccent: #04150B` (`8.25:1` / `5.70:1`) |
| **Info (Signal Cyan)** | `info: #38BDF8` | `infoPressed: #0284C7` | `infoMuted: #0C2A3E` | `infoText: #7DD3FC` (`8.89:1` on badge) | `onInfo: #04131D` (`8.78:1`) |
| **Success** | `success: #22C55E` | — | `successMuted: #0E2F1E` | `successText: #86EFAC` (`>= 10.69:1` on L0–L3) | `onSuccess: #04150B` (`8.25:1`) |
| **Warning** | `warning: #F59E0B` | — | `warningMuted: #332208` | `warningText: #FCD34D` (`10.61:1` on badge) | `onWarning: #1A1002` (`8.74:1`) |
| **Danger** | `danger: #C81E1E` | `dangerPressed: #991B1B` | `dangerMuted: #351218` | `dangerText: #FCA5A5` (`8.84:1` on badge) | `onDanger: #FEF2F2` (`5.24:1` / `7.60:1`) |

> **Why `#C81E1E` instead of `#DC2626`:** `#DC2626` with `#FEF2F2` yields `4.41:1` (fails WCAG AA). `#C81E1E` achieves `5.24:1`, and pressed `#991B1B` achieves `7.60:1`.

### Domain Tokens (Terminal, Diff, Providers, Voice)
| Group | Tokens |
|---|---|
| Terminal / Code | `terminalBg: #070A0F`, `codeBg: #0F141D`, `inlineCodeBg: #1E2736` |
| Diff | `diffAddBg: #0E2F1E`, `diffAddText: #86EFAC`, `diffDelBg: #351218`, `diffDelText: #FCA5A5` |
| CLI Providers | `providerShell: #7DD3FC`, `providerAgy: #A5B4FC`, `providerClaude: #FBBF24`, `providerCodex: #34D399` |
| Voice States | `voiceListening: #22C55E`, `voiceProcessing: #A5B4FC`, `voiceSpeaking: #7DD3FC` |

### Button Token Matrix (`BUTTON_TOKENS`)
| Variant | `bg` | `pressedBg` | `border` | `text` |
|---|---|---|---|---|
| `primary` | `#22C55E` | `#16A34A` | `#22C55E` | `#04150B` |
| `secondary` | `#273246` | `#1E2736` | `#334155` | `#F1F5F9` |
| `danger` | `#C81E1E` | `#991B1B` | `#C81E1E` | `#FEF2F2` |
| `ghost` | `transparent` | `#273246` | `transparent` | `#4ADE80` |

| Size | `minHeight` | `paddingVertical` | `paddingHorizontal` | `fontSize` | `borderRadius` |
|---|---|---|---|---|---|
| `sm` | `44` | `8` (`SPACING.sm`) | `12` (`SPACING.md`) | `13` (`FONT_SIZE.code`) | `8` (`RADII.sm`) |
| `md` | `48` | `12` (`SPACING.md`) | `16` (`SPACING.lg`) | `14` (`FONT_SIZE.body`) | `8` (`RADII.sm`) |

---

## 5. Typography Scale

Uses zero-latency native system families via `FONT_FAMILY` / `getFontFamilies(platformOs)`:
- **Android (default):** `sans-serif`, `sans-serif-medium`, `monospace`
- **iOS:** `System`, `System`, `Menlo`
- **Optional future upgrade:** Bundling `JetBrains Mono` (code/headers) + `IBM Plex Sans` (UI copy) via `expo-font` maps directly onto `FONT_FAMILY` without changing component styles.

| Variant (`TEXT_STYLES`) | Family | Size / Line Height | Weight | Tracking | Color | Notes |
|---|---|---|---|---|---|---|
| `title` | `sans` | `20 / 26` | `700` | `-0.2` | `textPrimary` | Screen titles |
| `heading` | `sansMedium` | `16 / 22` | `600` | `-0.1` | `textPrimary` | Modal/section headings |
| `body` | `sans` | `14 / 20` | `400` | `0` | `textSecondary` | Chat prose, descriptions |
| `bodyStrong` | `sansMedium` | `14 / 20` | `600` | `0` | `textPrimary` | List row titles, emphasis |
| `label` | `sansMedium` | `12 / 16` | `600` | `0.4` | `textMuted` | Uppercase section/field labels |
| `caption` | `sans` | `12 / 16` | `400` | `0.1` | `textMuted` | Timestamps, helper text |
| `micro` | `sansMedium` | `11 / 14` | `600` | `0.5` | `textMuted` | Badges, compact pills |
| `code` | `mono` | `13 / 19` | `400` | `0` | `textPrimary` | `tabular-nums`, code blocks, commands |
| `codeSm` | `mono` | `12 / 17` | `400` | `0` | `textSecondary` | `tabular-nums`, diffs, logs, paths |

---

## 6. Spacing & Radii Scales

Strict **4dp base / 8dp rhythm** (`SPACING`):

| Token | Value | Usage |
|---|---|---|
| `xxs` | `2` | Optical hairline nudges only |
| `xs` | `4` | Tight icon-to-label gap |
| `sm` | `8` | **Minimum gap between adjacent touch targets** (`TOUCH.minGap`) |
| `md` | `12` | Card padding, list row padding, compact vertical gaps |
| `lg` | `16` | Screen horizontal gutter (`LAYOUT.screenPaddingX`), modal padding, section breaks |
| `xl` | `24` | Major vertical rhythm, empty states |
| `xxl` | `32` | Large screen / onboarding separation |

Crisp technical **radii** (`RADII`):

| Token | Value | Usage |
|---|---|---|
| `none` | `0` | Full-bleed bars, terminal canvas |
| `xs` | `6` | Inline code chips, status badges |
| `sm` | `8` | Buttons, text inputs, code blocks, list rows |
| `md` | `12` | Cards, dialogs, edit summary blocks, suggestion tray |
| `lg` | `16` | Bottom sheet top corners, elevated panels |
| `pill` | `999` | Composer `InputPill`, circular icon buttons, count pills, status dots |

---

## 7. Touch Targets & One-Handed Android Ergonomics

- **Minimum tap area:** `48dp` on Android (`TOUCH.minTargetAndroid`), `44pt` on iOS (`TOUCH.minTargetIos`) via `getMinTouchTarget(Platform.OS)`.
- **Compact visual icons:** Icons drawn inside a `36dp` visual box (`TOUCH.compactVisual`) **must** attach `TOUCH.hitSlopSm` (`{ top: 6, bottom: 6, left: 6, right: 6 }`) so the effective hit box is `48 × 48dp`.
- **Adjacent spacing:** Keep at least `TOUCH.minGap` (`8dp`) between tappable controls.
- **Thumb-zone anatomy (`LAYOUT`):**
  1. **Top (read-mostly, `headerHeight: 52`, `tabBarHeight: 48`):** Active project/host status, tab strip, drawer toggle—avoid putting primary repeat actions here.
  2. **Middle (scrollable canvas):** `TerminalChatOverlay` (`FlatList`) or `XtermView` on `SURFACES.canvas`.
  3. **Bottom (thumb arc, `bottomThumbZoneMaxHeight: 168`):** `InputPill` (`composerMinHeight: 52`), circular Send/Mic/Stop action, `SuggestionTray`, `LiveVoiceDock`, and bottom-anchored `ModalSheet` (`sheetMaxHeightRatio: 0.85`).
- **Drawer & reading measure:** `drawerWidthRatio: 0.82` capped at `drawerMaxWidth: 320`; cap prose containers at `maxReadableWidth: 640` on tablets/landscape.

---

## 8. Fast `FlatList` Scrolling Contract

Apply `FLATLIST_PERF` defaults to `TerminalChatOverlay` and long modal lists:

```ts
initialNumToRender: 12
maxToRenderPerBatch: 8
windowSize: 7
updateCellsBatchingPeriod: 32
scrollEventThrottle: 16
removeClippedSubviews: true
```

Implementation rules:
- Wrap row/block components in `React.memo` with primitive or stable memoized props.
- Define `keyExtractor` and `renderItem` via `useCallback` outside JSX.
- Hoist all styles into `StyleSheet.create(...)` at module scope—zero inline objects or arrow closures per item during streaming bursts.
- Keep list items free of blur, elevation shadows, and deeply nested layout wrappers.
- Pair streaming updates with structural sharing (never rebuild unchanged row objects).

---

## 9. Iconography, Motion & Accessibility

- **Vector-only icons:** Use `@expo/vector-icons` (`Ionicons` / `MaterialCommunityIcons`). Never use emojis as structural UI icons.
- **Sizing tokens (`ICON_SIZES`):** `xs: 14`, `sm: 18`, `md: 20`, `lg: 24`, `xl: 32`. Keep stroke weight and fill/outline style consistent per hierarchy layer.
- **Non-color signaling:** Every color-coded status (online dot, diff line, guardrail banner, voice state) must pair color with an icon or text label.
- **Accessibility labels & states:** Icon-only buttons require `accessibilityRole="button"`, descriptive `accessibilityLabel`, and `accessibilityState` (`disabled`, `selected`, `busy`, `expanded`). Decorative icons beside visible text are hidden from screen readers.
- **Timing (`MOTION`):** `pressMs: 100`, `fastMs: 150`, `normalMs: 220`, `exitMs: 160` (exits faster than enters).

---

## 10. Adoption & Scope

- `bro-mobile/src/components/ui/tokens.ts` is the locked source of truth for the **Obsidian Terminal** design system.
- Legacy `bro-mobile/src/theme.ts` and `bro-mobile/src/__tests__/uiTokens.test.ts` remain untouched until dedicated component/screen migration passes swap imports cleanly.
- No files under `bro-mobile/src/hooks/` or `bro-mobile/src/services/` are coupled to or modified by this design system.
