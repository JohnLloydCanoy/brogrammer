# Brogrammer Design System — Kong Grid

**Source of Truth:** [`bro-mobile/src/components/ui/tokens.ts`](bro-mobile/src/components/ui/tokens.ts)  
**Verified By:** [`bro-mobile/src/__tests__/designTokens.test.ts`](bro-mobile/src/__tests__/designTokens.test.ts)  
**Visual Inspiration:** [`sample/Inspo/`](sample/Inspo/) ([`inspo-1-kong-pixel-grid.jpg`](sample/Inspo/inspo-1-kong-pixel-grid.jpg) · [`inspo-2-ascii-mono-editorial.jpg`](sample/Inspo/inspo-2-ascii-mono-editorial.jpg) · [`inspo-3-pixel-minesweeper-brutalist.jpg`](sample/Inspo/inspo-3-pixel-minesweeper-brutalist.jpg))  
**Mascot:** **Pixel Gorilla** (8-bit geometric grid mark) · **Style:** Pixel-Brutalist Dark OLED · **Density:** `8/10`

---

## 1. Visual Direction & Gorilla Brand Identity

**Kong Grid** merges the three reference aesthetics in `sample/Inspo/` with the **Gorilla** mascot — strong, unbothered, built for heavy local terminal lifting:

- **Matte carbon OLED surfaces (`#0B0C0B` → `#2F342F`):** Neutral charcoal-black with zero blue slate wash, inspired by the matte grid cards in Inspo #1 and brutalist contrast blocks in Inspo #3.
- **Pixel Gorilla mascot:** A crisp, minimalist 8-bit Gorilla face silhouette rendered from sharp geometric grid squares (in `SessionHeader`, `Home` pairing hero, and empty states). Never cartoonish, never an emoji, never placed behind dense logs.
- **Electric Kong Lime restraint (`#9CF55B`):** Reserved for primary execute CTAs, online/active indicators, focus rings, and pixel Gorilla accents—always paired with `#0B1206` dark ink (`14.16:1`).
- **Editorial mono + clean sans rhythm:** Inspired by Inspo #2 — uppercase monospace metadata (`label`, `micro`), `tabular-nums` code/diffs, and crisp sans body copy in bone white (`#F2F2EE`).
- **Signature micro-motifs (use sparingly):**
  - Subtle dark pixel-grid lattice on sparse hero/empty areas **only** (never behind scrolling chat or terminal text).
  - Bracketed monospace CTAs: `{SCAN PAIRING QR}`, `{PAIR}`, `{REVERT}`, `{RUN}`.
  - Technical delimiters: `//` and `× × ×` (e.g., `EDIT SUMMARY // 3 FILES`, `NEARBY HOSTS // LAN`).
  - Segmented block button pairs with `4dp` radii (`[ CHAT ][ TERMINAL ][ HOSTS ]`).
- **Sharp architectural geometry:** `0–4dp` corners (`8dp` only on bottom-sheet top corners); `999` reserved strictly for status dots and pulse indicators.

---

## 2. React Native (Expo) Hard Constraints

| Constraint | Required Pattern | Banned Pattern |
|---|---|---|
| Styling | `StyleSheet.create` referencing `tokens.ts` constants | CSS, Tailwind/NativeWind, inline style objects in hot render paths |
| Press feedback | `<Pressable>` with `pressed` state (`opacity: TOUCH.pressedOpacity` `0.78` or `pressedBg`), zero layout shift | `:hover`, `TouchableOpacity` in new code, scale/size transforms that shift siblings |
| Blur & translucency | Solid `SCRIMS` + tonal `SURFACES` (`level0`–`level4`) | `BlurView`, glassmorphism, translucent backdrop blur on Android |
| Borders | Single `1px` hairline on top-level cards/sheets/wells only | Nested `1px` borders (bordered box inside bordered box) |
| Texture discipline | Faint pixel grid only on sparse hero/empty backgrounds | Grid/noise patterns behind dense `FlatList` logs or `XtermView` |
| Dynamic Type | Preserve `allowFontScaling`, use flexible `minHeight` | Fixed pixel heights that clip scaled text |
| Safe areas | Apply top/bottom safe-area insets to headers, command bar, sheets, drawers | Interactive controls under status bar, notch, or gesture bar |
| Motion | Short shared `MOTION` durations (`100–220 ms`), respect reduced-motion | Long spring choreography or blocking transitions |

---

## 3. Surface Elevation Hierarchy

Monotonically increasing relative luminance across matte neutral-carbon levels (`level0 < level1 < level2 < level3 < level4`).

| Level | Token | Hex | Preset (`SURFACE_STYLES`) | Component Mapping |
|---|---|---|---|---|
| 0 | `SURFACES.canvas` | `#0B0C0B` | `canvas` | Root screen background (`App`, `ChatScreen`, `Home`, `SettingsScreen`), `XtermView` canvas, OLED gutters |
| 1 | `SURFACES.well` | `#131513` | `well` | Recessed code blocks, terminal/log wells, diff containers, tab strip |
| 2 | `SURFACES.card` | `#1B1E1B` | `card`, `composerPill` | Sharp modular cards (`borderRadius: 0`), `SessionHeader`, bottom command bar, `SideNavDrawer` body |
| 3 | `SURFACES.elevated` | `#242824` | `elevated`, `bottomSheet` | `ModalSheet`, dialogs, `ActionMenu`, `SuggestionTray`, `LiveVoiceDock`, selected rows, user prompt blocks |
| 4 | `SURFACES.highlight` | `#2F342F` | `highlight` | Pressed states, secondary button fills, active chips, keyboard accessory keys |

**Scrims (`SCRIMS`):**
- `modal`: `rgba(6, 7, 6, 0.82)` — isolates `ModalSheet` / dialogs without blur
- `camera`: `rgba(11, 12, 11, 0.64)` — QR viewfinder framing in `ScanningScreen`
- `pill`: `rgba(19, 21, 19, 0.90)` — floating status tags over live camera/terminal

**Border Rule:** Hairlines stay **one layer deep**. Elements placed inside a bordered card (`EditSummaryCard`), well, or elevated sheet differentiate via tonal fills (`canvas` ↔ `well` ↔ `card` ↔ `elevated` ↔ `highlight`), never a second nested `1px` border.

---

## 4. Locked Color Palette & WCAG AA Contrast

All normal text pairs and filled button pairs are mathematically verified `>= 4.5:1`; interactive focus/strong borders are `>= 3.0:1` across `level0`–`level3`.

### Borders & Dividers
| Token | Hex | Role & Contrast |
|---|---|---|
| `borderSubtle` | `#262A26` | Modular card frame hairlines, recessed well borders, section dividers |
| `borderDefault` | `#383E38` | Sheet top edge, command bar border, secondary button border |
| `borderStrong` | `#747C73` | High-emphasis non-text control boundary (`3.47:1–4.55:1` on L0–L3) |
| `borderFocus` | `#9CF55B` | Focused input / active command border (`11.13:1–14.58:1` on L0–L3) |

### Text Hierarchy (Bone-White Editorial Scale)
| Token | Hex | Contrast on L0–L3 | Contrast on L4 | Usage |
|---|---|---|---|---|
| `textPrimary` | `#F2F2EE` | `13.33–17.46:1` | `11.32:1` | Headings, active labels, terminal text (no harsh `#FFFFFF` glare) |
| `textSecondary` | `#C8CCC6` | `9.19–12.05:1` | `7.81:1` | Body prose, secondary values, descriptions |
| `textMuted` | `#9EA49C` | `5.87–7.69:1` | `4.99:1` | Uppercase mono labels, timestamps, placeholders |
| `textDisabled` | `#666C65` | — | — | Disabled controls only (`opacity: 0.42`) |

### Accent & Semantic Roles
| Role | Fill / Strong | Pressed | Muted Badge Bg | Text on Surface / Muted | On Filled (`contrast`) |
|---|---|---|---|---|---|
| **Primary (Kong Lime)** | `accent: #9CF55B` | `accentPressed: #7ED93D` | `accentMuted: #1C2E14` | `accentText: #B0FA78` (`11.58:1` on badge) | `onAccent: #0B1206` (`14.16:1` / `10.77:1`) |
| **Info (Pixel Cyan)** | `info: #5CE1E6` | `infoPressed: #26B8BF` | `infoMuted: #102B2D` | `infoText: #8CF0F4` (`11.30:1` on badge) | `onInfo: #061517` (`11.86:1`) |
| **Success** | `success: #9CF55B` | — | `successMuted: #1C2E14` | `successText: #B8FA85` (`>= 12.14:1` on L0–L3) | `onSuccess: #0B1206` (`14.16:1`) |
| **Warning** | `warning: #F5B73B` | — | `warningMuted: #30240C` | `warningText: #FDD26E` (`10.57:1` on badge) | `onWarning: #171003` (`10.54:1`) |
| **Danger** | `danger: #C81E1E` | `dangerPressed: #991B1B` | `dangerMuted: #341315` | `dangerText: #FCA5A5` (`8.85:1` on badge) | `onDanger: #FEF2F2` (`5.24:1` / `7.60:1`) |

> **Why `#C81E1E` instead of `#DC2626`:** `#DC2626` on `#FEF2F2` is `4.41:1` (fails WCAG AA). `#C81E1E` achieves `5.24:1`, and pressed `#991B1B` achieves `7.60:1`.

### Domain Tokens (Terminal, Diff, Providers, Voice)
| Group | Tokens |
|---|---|
| Terminal / Code | `terminalBg: #0B0C0B`, `codeBg: #131513`, `inlineCodeBg: #242824` |
| Diff | `diffAddBg: #162A12`, `diffAddText: #B0FA78`, `diffDelBg: #341315`, `diffDelText: #FCA5A5` |
| CLI Providers | `providerShell: #8CF0F4`, `providerAgy: #B0FA78`, `providerClaude: #FDD26E`, `providerCodex: #C4B5FD` |
| Voice States | `voiceListening: #9CF55B`, `voiceProcessing: #C4B5FD`, `voiceSpeaking: #8CF0F4` |

### Button Token Matrix (`BUTTON_TOKENS`)
| Variant | `bg` | `pressedBg` | `border` | `text` |
|---|---|---|---|---|
| `primary` | `#9CF55B` | `#7ED93D` | `#9CF55B` | `#0B1206` |
| `secondary` | `#2F342F` | `#242824` | `#383E38` | `#F2F2EE` |
| `danger` | `#C81E1E` | `#991B1B` | `#C81E1E` | `#FEF2F2` |
| `ghost` | `transparent` | `#2F342F` | `transparent` | `#B0FA78` |

| Size | `minHeight` | `paddingVertical` | `paddingHorizontal` | `fontSize` | `borderRadius` |
|---|---|---|---|---|---|
| `sm` | `44` | `8` (`SPACING.sm`) | `12` (`SPACING.md`) | `13` (`FONT_SIZE.code`) | `4` (`RADII.sm`) |
| `md` | `48` | `12` (`SPACING.md`) | `16` (`SPACING.lg`) | `14` (`FONT_SIZE.body`) | `4` (`RADII.sm`) |

---

## 5. Typography Scale

Uses zero-latency native system families via `FONT_FAMILY` / `getFontFamilies(platformOs)`:
- **Android (default):** `sans-serif`, `sans-serif-medium`, `monospace`
- **iOS:** `System`, `System`, `Menlo`
- **Optional future upgrade (via `expo-font`):** `Silkscreen` or `Press Start 2P` strictly for the **Home hero wordmark**, paired with `JetBrains Mono` (code/metadata) and `IBM Plex Sans` (body prose).

| Variant (`TEXT_STYLES`) | Family | Size / Line Height | Weight | Tracking | Color | Notes |
|---|---|---|---|---|---|---|
| `title` | `sans` | `20 / 26` | `700` | `-0.2` | `textPrimary` | Screen titles |
| `heading` | `sansMedium` | `16 / 22` | `600` | `-0.1` | `textPrimary` | Modal/section headings |
| `body` | `sans` | `14 / 20` | `400` | `0` | `textSecondary` | Chat prose, descriptions |
| `bodyStrong` | `sansMedium` | `14 / 20` | `600` | `0` | `textPrimary` | List row titles, emphasis |
| `label` | `mono` | `12 / 16` | `600` | `0.6` | `textMuted` | Uppercase section/field metadata (`//`, `×`) |
| `caption` | `sans` | `12 / 16` | `400` | `0.1` | `textMuted` | Helper copy, timestamps |
| `micro` | `mono` | `11 / 14` | `600` | `0.6` | `textMuted` | Badges, compact `[TAG]` chips |
| `code` | `mono` | `13 / 19` | `400` | `0` | `textPrimary` | `tabular-nums`, code blocks, commands |
| `codeSm` | `mono` | `12 / 17` | `400` | `0` | `textSecondary` | `tabular-nums`, diffs, logs, paths |

---

## 6. Spacing & Sharp Radii Scales

Strict **4dp base / 8dp rhythm** (`SPACING`):

| Token | Value | Usage |
|---|---|---|
| `xxs` | `2` | Optical hairline nudges only |
| `xs` | `4` | Tight icon-to-label gap, pixel emblem cell gaps |
| `sm` | `8` | **Minimum gap between adjacent touch targets** (`TOUCH.minGap`) |
| `md` | `12` | Modular card padding, list row padding, compact vertical gaps |
| `lg` | `16` | Screen horizontal gutter (`LAYOUT.screenPaddingX`), modal padding, section breaks |
| `xl` | `24` | Major vertical rhythm, empty states |
| `xxl` | `32` | Hero/onboarding separation |

Sharp **pixel-brutalist radii** (`RADII`):

| Token | Value | Usage |
|---|---|---|
| `none` | `0` | Modular cards, full-bleed bars, terminal canvas, active tab blocks |
| `xs` | `2` | Recessed code wells, diff rows, micro tags |
| `sm` | `4` | Buttons, inputs, command bar, segmented controls (`[ A ][ B ]`) |
| `md` | `6` | Dialogs, elevated callouts |
| `lg` | `8` | Bottom sheet top corners only |
| `pill` | `999` | Status dots and circular voice pulse indicators **only** |

---

## 7. Touch Targets & One-Handed Android Ergonomics

- **Minimum tap area:** `48dp` on Android (`TOUCH.minTargetAndroid`), `44pt` on iOS (`TOUCH.minTargetIos`) via `getMinTouchTarget(Platform.OS)`.
- **Compact visual icons:** Icons drawn inside a `36dp` visual box (`TOUCH.compactVisual`) **must** attach `TOUCH.hitSlopSm` (`{ top: 6, bottom: 6, left: 6, right: 6 }`) so the effective hit box is `48 × 48dp`.
- **Adjacent spacing:** Keep at least `TOUCH.minGap` (`8dp`) between tappable controls.
- **Thumb-zone anatomy (`LAYOUT`):**
  1. **Top (read-mostly, `headerHeight: 52`, `tabBarHeight: 48`):** Pixel Gorilla mark, active project/host status, tab blocks.
  2. **Middle (scrollable canvas):** `TerminalChatOverlay` (`FlatList`) or `XtermView` on `SURFACES.canvas`.
  3. **Bottom (thumb arc, `bottomThumbZoneMaxHeight: 168`):** Sharp command bar (`composerMinHeight: 52`), square-rounded (`4dp`) Kong Lime Send/Mic button, `SuggestionTray`, `LiveVoiceDock`, and bottom-anchored `ModalSheet` (`sheetMaxHeightRatio: 0.85`).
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
- Keep list items free of blur, elevation shadows, pixel-grid background overlays, and deeply nested layout wrappers.
- Pair streaming updates with structural sharing (never rebuild unchanged row objects).

---

## 9. Iconography, Motion & Accessibility

- **Vector-only icons:** Use `@expo/vector-icons` (`Ionicons` / `MaterialCommunityIcons`) plus the geometric grid **Pixel Gorilla** emblem. Never use emojis as structural UI icons.
- **Sizing tokens (`ICON_SIZES`):** `xs: 14`, `sm: 18`, `md: 20`, `lg: 24`, `xl: 32`.
- **Non-color signaling:** Every color-coded status (online dot, diff row, guardrail banner, voice state) pairs color with an icon or text label (`M`, `A`, `D`, `[LIVE]`, `{PAIR}`).
- **Accessibility labels & states:** Icon-only buttons require `accessibilityRole="button"`, descriptive `accessibilityLabel`, and `accessibilityState` (`disabled`, `selected`, `busy`, `expanded`).
- **Timing (`MOTION`):** `pressMs: 100`, `fastMs: 150`, `normalMs: 220`, `exitMs: 160` (exits faster than enters).

---

## 10. Adoption & Scope

- `bro-mobile/src/components/ui/tokens.ts` is the locked source of truth for the **Kong Grid** design system.
- Legacy `bro-mobile/src/theme.ts` and `bro-mobile/src/__tests__/uiTokens.test.ts` remain untouched until dedicated component/screen migration passes swap imports cleanly.
- No files under `bro-mobile/src/hooks/` or `bro-mobile/src/services/` are coupled to or modified by this design system.
