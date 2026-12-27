# Brogrammer Design System — Ink Grid (Default) & Kong Grid

**Source of Truth:** [`bro-mobile/src/components/ui/tokens.ts`](bro-mobile/src/components/ui/tokens.ts)  
**Verified By:** [`bro-mobile/src/__tests__/designTokens.test.ts`](bro-mobile/src/__tests__/designTokens.test.ts)  
**Default Theme:** **`inkGrid` — Ink Grid (Inverted Monochrome)** · **Alternate Theme:** **`kongGrid` — Kong Grid (Acid-Lime Carbon)**  
**Mascot:** **Pixel Gorilla** (8-bit geometric grid mark) · **Density:** `8/10`

---

## 1. Official Theme Lineup & Visual References

Both official dark themes share one structural system (same typography, 4/8dp spacing, sharp `0–4dp` pixel-brutalist geometry, 48dp Android touch targets, and fast `FlatList` scrolling). Only color tokens swap via `THEME_PRESETS` / `getThemePreset(id)`.

| Role | Theme ID | Name | Visual Vibe | Approved Reference Files |
|---|---|---|---|---|
| **Default** | `inkGrid` | **Ink Grid** | Inverted monochrome — matte neutral black (`#111111`) + crisp chalk white (`#EFEFEF`), restrained `#60A5FA` focus pixel, zero neon | [`sample/inverted/`](sample/inverted/) · [`inverted-pixel-preview.jpg`](sample/inverted/inverted-pixel-preview.jpg) · [`preview.html`](sample/inverted/preview.html) · [`InvertedPixelSample.tsx`](sample/inverted/InvertedPixelSample.tsx) |
| **Alternate** | `kongGrid` | **Kong Grid** | Matte neutral carbon (`#0B0C0B`) + electric Kong Lime (`#9CF55B`) pixel-brutalist terminal aesthetic | [`sample/green/`](sample/green/) · [`obsidian-terminal-preview.jpg`](sample/green/obsidian-terminal-preview.jpg) · [`preview.html`](sample/green/preview.html) · [`ObsidianTerminalSample.tsx`](sample/green/ObsidianTerminalSample.tsx) |

**Visual Inspiration Archive:** [`sample/Inspo/`](sample/Inspo/) ([`inspo-1-kong-pixel-grid.jpg`](sample/Inspo/inspo-1-kong-pixel-grid.jpg) · [`inspo-2-ascii-mono-editorial.jpg`](sample/Inspo/inspo-2-ascii-mono-editorial.jpg) · [`inspo-3-pixel-minesweeper-brutalist.jpg`](sample/Inspo/inspo-3-pixel-minesweeper-brutalist.jpg))

---

## 2. Gorilla Brand Identity & Tasteful Pixel Craft

Keep the app looking sharp, disciplined, and readable — **somewhat pixelated, never cluttered arcade noise**:

- **Pixel Gorilla mascot:** Minimalist 8×7 geometric grid Gorilla face silhouette (chalk white `#EFEFEF` in `Ink Grid`, electric lime `#9CF55B` in `Kong Grid`). Used in `SessionHeader`, `Home` hero, and empty states—never cartoonish, never an emoji, never behind dense logs.
- **Stepped pixel horizon:** Crisp 2–3 row stepped divider separating the `Home` hero from the pairing action band (chalk white in `Ink Grid`, Kong Lime/carbon in `Kong Grid`).
- **Hard pixel offset edge:** `3px` right/bottom hard border offset on key summary cards (`EditSummaryCard`) — zero drop shadow blur.
- **Micro-motifs (use sparingly):** Bracketed mono labels/CTAs (`[NEON · HIGH]`, `{REVERT}`, `{PAIR}`), `//` and `× × ×` technical delimiters, segmented rectangular action pairs (`[ SCAN PAIRING QR ][ WI-FI ]`).
- **Prose stays clean:** Body text, chat replies, and inputs always use crisp modern sans/monospace—never pixel display fonts for reading.

---

## 3. React Native (Expo) Hard Constraints

| Constraint | Required Pattern | Banned Pattern |
|---|---|---|
| Styling | `StyleSheet.create` referencing `tokens.ts` constants | CSS, Tailwind/NativeWind, inline style objects in hot render paths |
| Press feedback | `<Pressable>` with `pressed` state (`opacity: TOUCH.pressedOpacity` `0.78` or `pressedBg`), zero layout shift | `:hover`, `TouchableOpacity` in new code, scale/size transforms that shift siblings |
| Blur & translucency | Solid `SCRIMS` + tonal `SURFACES` (`level0`–`level4`) | `BlurView`, glassmorphism, translucent backdrop blur on Android |
| Borders | Single `1px` hairline on top-level cards/sheets/wells (plus `2px` accent top edge on bottom sheets) | Nested `1px` borders (bordered box inside bordered box) |
| Texture discipline | Faint grid/dot or stepped horizon only on sparse hero/empty areas | Grid/noise patterns behind dense `FlatList` logs or `XtermView` |
| Dynamic Type | Preserve `allowFontScaling`, use flexible `minHeight` | Fixed pixel heights that clip scaled text |
| Safe areas | Apply top/bottom safe-area insets to headers, command bar, sheets, drawers | Interactive controls under status bar, notch, or gesture bar |
| Motion | Short shared `MOTION` durations (`100–220 ms`), respect reduced-motion | Long spring choreography or blocking transitions |

---

## 4. Default Theme — `Ink Grid` (Inverted Monochrome)

Top-level exports (`SURFACES`, `SURFACE_LEVELS`, `SURFACE_ORDER`, `SCRIMS`, `PALETTE`, `SURFACE_STYLES`, `BUTTON_TOKENS`) in `tokens.ts` resolve directly to **`inkGrid`**.

### 4.1 Surface Elevation Hierarchy (`L0 < L1 < L2 < L3 < L4`)
| Level | Token | Hex | Component Mapping |
|---|---|---|---|
| 0 | `SURFACES.canvas` | `#111111` | Root screen background (`App`, `ChatScreen`, `Home`, `SettingsScreen`), OLED gutters |
| 1 | `SURFACES.well` | `#191919` | Recessed code blocks, tab strip, log/diff containers |
| 2 | `SURFACES.card` | `#1F1F1F` | Modular sharp cards, `SessionHeader`, bottom command bar, `SideNavDrawer` body |
| 3 | `SURFACES.elevated` | `#262626` | `ModalSheet`, dialogs, `ActionMenu`, `SuggestionTray`, `LiveVoiceDock`, selected rows |
| 4 | `SURFACES.highlight` | `#303030` | Pressed states, secondary button fills, active chips |

**Scrims:** `modal: rgba(6, 6, 6, 0.80)` · `camera: rgba(17, 17, 17, 0.64)` · `pill: rgba(25, 25, 25, 0.90)`.

### 4.2 Borders, Text & Accent Palette (All WCAG AA Verified)
| Group | Token | Hex | Contrast / Role |
|---|---|---|---|
| Borders | `borderSubtle` | `#2B2B2B` | Subtle card dividers |
| | `borderDefault` | `#3D3D3D` | Code well & secondary button border |
| | `borderStrong` | `#7A7A7A` | High-emphasis non-text boundary (`3.53–4.40:1` on L0–L3) |
| | `borderFocus` | `#60A5FA` | Focused input / cursor pixel (`5.95–7.43:1` on L0–L3) |
| | `borderAccent` | `#EFEFEF` | Crisp chalk-white sheet top, command bar & summary outline (`13.16–16.42:1`) |
| Text | `textPrimary` | `#F0F0F0` | Primary headings & terminal text (`11.58–16.57:1`) |
| | `textSecondary` | `#C7C7C7` | Body prose & secondary values (`7.81–11.17:1`) |
| | `textMuted` | `#9E9E9E` | Uppercase mono metadata, timestamps, placeholders (`4.93–7.05:1`) |
| | `textDisabled` | `#666666` | Disabled controls only (`opacity: 0.42`) |
| Primary (Chalk) | `accent` / `accentPressed` / `onAccent` | `#EFEFEF` / `#D6D6D6` / `#111111` | Primary CTAs, active tab, pairing hero band (`16.42:1` / `12.99:1`) |
| Info | `info` / `infoMuted` / `infoText` | `#60A5FA` / `#17253D` / `#93C5FD` | Focus cue, LAN links, shell tags (`8.51:1` badge) |
| Success | `success` / `successMuted` / `successText` | `#22C55E` / `#122B1A` / `#86EFAC` | Online dot, verified, diff additions (`10.79:1` badge) |
| Warning | `warning` / `warningMuted` / `warningText` | `#F5B73B` / `#33280B` / `#FDE047` | Confirm gates, cellular warning (`10.99:1` badge) |
| Danger | `danger` / `dangerPressed` / `onDanger` | `#C81E1E` / `#991B1B` / `#FEF2F2` | Revert/cancel/destructive actions (`5.24:1` / `7.60:1`) |
| Diff / Terminal | `terminalBg` / `diffAddBg` / `diffDelBg` | `#0D0D0D` / `#122B1A` / `#331414` | `diffAddText #86EFAC`, `diffDelText #FCA5A5` |
| CLI Providers | `shell` / `agy` / `claude` / `codex` | `#93C5FD` / `#EFEFEF` / `#FDE047` / `#86EFAC` | All `>= 8.39:1` on L0–L3 |
| Voice States | `listening` / `processing` / `speaking` | `#EFEFEF` / `#93C5FD` / `#86EFAC` | Always paired with icon/text status |

### 4.3 Default Button Matrix (`BUTTON_TOKENS`)
| Variant | `bg` | `pressedBg` | `border` | `text` |
|---|---|---|---|---|
| `primary` | `#EFEFEF` | `#D6D6D6` | `#EFEFEF` | `#111111` |
| `secondary` | `#303030` | `#262626` | `#3D3D3D` | `#F0F0F0` |
| `danger` | `#C81E1E` | `#991B1B` | `#C81E1E` | `#FEF2F2` |
| `ghost` | `transparent` | `#303030` | `transparent` | `#EFEFEF` |

---

## 5. Alternate Theme — `Kong Grid` (Acid-Lime Carbon)

Available via `getThemePreset("kongGrid")` (reference: [`sample/green/`](sample/green/) · [`obsidian-terminal-preview.jpg`](sample/green/obsidian-terminal-preview.jpg)).

### 5.1 Surface Hierarchy (`L0 < L1 < L2 < L3 < L4`)
| Level | Hex | Role |
|---|---|---|
| `canvas` (L0) | `#0B0C0B` | Root screen canvas, Xterm canvas |
| `well` (L1) | `#131513` | Recessed code blocks, tab strip |
| `card` (L2) | `#1B1E1B` | Modular sharp cards, header, command bar |
| `elevated` (L3) | `#242824` | Bottom sheets, dialogs, user prompt blocks |
| `highlight` (L4) | `#2F342F` | Pressed states, secondary button fills |

**Scrims:** `modal: rgba(6, 7, 6, 0.82)` · `camera: rgba(11, 12, 11, 0.64)` · `pill: rgba(19, 21, 19, 0.90)`.

### 5.2 Key Palette Differences (All WCAG AA Verified)
| Group | Token | Hex | Contrast / Role |
|---|---|---|---|
| Borders | `borderSubtle` / `borderDefault` / `borderStrong` / `borderFocus` | `#262A26` / `#383E38` / `#747C73` / `#9CF55B` | `borderStrong 3.47–4.55:1`, `borderFocus 11.13–14.58:1` |
| Text | `textPrimary` / `textSecondary` / `textMuted` | `#F2F2EE` / `#C8CCC6` / `#9EA49C` | Bone white editorial scale (`>= 4.99:1` on L0–L4) |
| Primary (Kong Lime) | `accent` / `accentPressed` / `onAccent` | `#9CF55B` / `#7ED93D` / `#0B1206` | `14.16:1` primary, `10.77:1` pressed, `accentText #B0FA78` |
| Info (Pixel Cyan) | `info` / `infoMuted` / `infoText` | `#5CE1E6` / `#102B2D` / `#8CF0F4` | `11.30:1` badge |
| Warning | `warning` / `warningMuted` / `warningText` | `#F5B73B` / `#30240C` / `#FDD26E` | `10.57:1` badge |
| Danger | `danger` / `dangerPressed` / `onDanger` | `#C81E1E` / `#991B1B` / `#FEF2F2` | `5.24:1` / `7.60:1` (shared across both themes) |
| Diff | `diffAddBg` / `diffAddText` · `diffDelBg` / `diffDelText` | `#162A12` / `#B0FA78` · `#341315` / `#FCA5A5` | `12.22:1` / `8.85:1` |
| CLI Providers | `shell` / `agy` / `claude` / `codex` | `#8CF0F4` / `#B0FA78` / `#FDD26E` / `#C4B5FD` | All `>= 8.10:1` on L0–L3 |

> **Why `#C81E1E` instead of `#DC2626`:** `#DC2626` on `#FEF2F2` is `4.41:1` (fails WCAG AA). `#C81E1E` achieves `5.24:1`, and pressed `#991B1B` achieves `7.60:1`.

---

## 6. Shared Typography Scale

Uses zero-latency native system families via `FONT_FAMILY` / `getFontFamilies(platformOs)`:
- **Android (default):** `sans-serif`, `sans-serif-medium`, `monospace`
- **iOS:** `System`, `System`, `Menlo`
- **Optional future upgrade (via `expo-font`):** `Silkscreen` / `Press Start 2P` strictly for the Home hero wordmark, paired with `JetBrains Mono` + `IBM Plex Sans`.

| Variant (`TEXT_STYLES`) | Family | Size / Line Height | Weight | Tracking | Notes |
|---|---|---|---|---|---|
| `title` | `sans` | `20 / 26` | `700` | `-0.2` | Screen titles |
| `heading` | `sansMedium` | `16 / 22` | `600` | `-0.1` | Modal/section headings |
| `body` | `sans` | `14 / 20` | `400` | `0` | Chat prose, descriptions |
| `bodyStrong` | `sansMedium` | `14 / 20` | `600` | `0` | List row titles, emphasis |
| `label` | `mono` | `12 / 16` | `600` | `0.6` | Uppercase metadata (`//`, `×`) |
| `caption` | `sans` | `12 / 16` | `400` | `0.1` | Helper copy, timestamps |
| `micro` | `mono` | `11 / 14` | `600` | `0.6` | Badges, `[TAG]` chips |
| `code` | `mono` | `13 / 19` | `400` | `0` | `tabular-nums`, code blocks |
| `codeSm` | `mono` | `12 / 17` | `400` | `0` | `tabular-nums`, diffs, logs, paths |

---

## 7. Shared Spacing, Sharp Radii & Touch Ergonomics

**Spacing (`SPACING` — strict 4dp base / 8dp rhythm):**
`xxs: 2` (optical nudge) · `xs: 4` · `sm: 8` (`TOUCH.minGap` minimum) · `md: 12` · `lg: 16` (`LAYOUT.screenPaddingX`) · `xl: 24` · `xxl: 32`.

**Sharp Radii (`RADII`):**
`none: 0` (modular cards, bars, canvas) · `xs: 2` (code wells, diff rows, micro tags) · `sm: 4` (buttons, inputs, command bar, segmented controls) · `md: 6` (dialogs) · `lg: 8` (bottom-sheet top corners only) · `pill: 999` (status dots & pulse indicators only).

**Touch Targets & Button Sizes:**
- `TOUCH.minTargetAndroid: 48` / `TOUCH.minTargetIos: 44` via `getMinTouchTarget(Platform.OS)`.
- `36dp` compact visuals must attach `TOUCH.hitSlopSm` (`6dp` all sides → `48 × 48dp`).
- `BUTTON_TOKENS.sizes`: `sm` (`minHeight: 44`, `8/12` padding, `13px`, `RADII.sm`), `md` (`minHeight: 48`, `12/16` padding, `14px`, `RADII.sm`).
- **One-handed thumb zone (`LAYOUT`):** read-mostly top (`headerHeight: 52`, `tabBarHeight: 48`), scrollable middle canvas, bottom thumb arc (`composerMinHeight: 52`, `bottomThumbZoneMaxHeight: 168`, `sheetMaxHeightRatio: 0.85`). Drawer `drawerWidthRatio: 0.82` (max `320`), readable prose measure max `640`.

---

## 8. Fast `FlatList` Scrolling Contract & Accessibility

Apply `FLATLIST_PERF`: `initialNumToRender: 12`, `maxToRenderPerBatch: 8`, `windowSize: 7`, `updateCellsBatchingPeriod: 32`, `scrollEventThrottle: 16`, `removeClippedSubviews: true`.

- Wrap row/block components in `React.memo`; hoist `StyleSheet.create(...)`; define stable `keyExtractor` and `renderItem` via `useCallback`.
- Keep list items free of blur, shadows, pixel-grid overlays, and deep wrapper nesting.
- Vector-only icons (`@expo/vector-icons`, `ICON_SIZES`: `xs: 14`, `sm: 18`, `md: 20`, `lg: 24`, `xl: 32`) + geometric Pixel Gorilla mark. No emojis as structural UI icons.
- Always pair color with an icon or text label (`M`, `A`, `D`, `{PAIR}`). Icon controls require `accessibilityRole="button"`, `accessibilityLabel`, and `accessibilityState`.
- Motion timing (`MOTION`): `pressMs: 100`, `fastMs: 150`, `normalMs: 220`, `exitMs: 160`.

---

## 9. Current App Screens & Surfaces Inventory

Complete inventory of live UI surfaces currently implemented in `bro-mobile/` (use this checklist when previewing or migrating screens to **Ink Grid** / **Kong Grid**).

### Root Shell (`bro-mobile/App.tsx`)
- **Booting / Pairing Check** (`App.tsx`) — Initial centered loading view while verifying saved laptop pairing.
- **Error Boundary Recovery** (`AppErrorBoundary.tsx`) — Crash fallback with explicit recovery action.

### Top-Level Screens (`bro-mobile/src/screens/`)
| Screen | File | Role & Key Sub-Surfaces |
|---|---|---|
| **Home** | [`Home.tsx`](bro-mobile/src/screens/Home.tsx) | Unpaired landing screen: top bar (drawer, Resources Download, settings), pairing CTAs (QR / LAN Wi-Fi), cellular warning & download progress cards |
| **ScanningScreen** | [`ScanningScreen.tsx`](bro-mobile/src/screens/ScanningScreen.tsx) | Fullscreen camera QR pairing scanner with dark camera scrim and alignment frame |
| **ChatScreen** | [`ChatScreen.tsx`](bro-mobile/src/screens/ChatScreen.tsx) | Main paired workspace: `SessionHeader`, `TerminalTabBar` (up to 6 PTY tabs), **Chat View** (`TerminalChatOverlay`: `MarkdownBlocks`, `EditSummaryCard`, `ChatInteractionBlock`, `ThinkingWaveIndicator`, `TerminalUrlPopup`), **Raw Terminal View** (`XtermView`), bottom composer (`InputPill`, `SuggestionTray`), and `LiveVoiceDock` |
| **SettingsScreen** | [`SettingsScreen.tsx`](bro-mobile/src/screens/SettingsScreen.tsx) | Fullscreen settings view: Resources Download (GGUF model manager + speech pack prep), voice/audio toggles, surface theme & thinking indicator settings, retention & reset controls |

### Drawers & Modal Sheets (`bro-mobile/src/components/modals/`)
| Modal / Drawer | File | Role |
|---|---|---|
| **SideNavDrawer** | [`SideNavDrawer.tsx`](bro-mobile/src/components/modals/SideNavDrawer.tsx) | Saved projects drawer with live online/offline status dots |
| **NearbyHostsModal** | [`NearbyHostsModal.tsx`](bro-mobile/src/components/modals/NearbyHostsModal.tsx) | LAN-discovered hosts sheet |
| **PairConfirmModal** | [`PairConfirmModal.tsx`](bro-mobile/src/components/modals/PairConfirmModal.tsx) | Host pairing & 6-digit PIN dialog |
| **ModelPickerModal** | [`ModelPickerModal.tsx`](bro-mobile/src/components/modals/ModelPickerModal.tsx) | CLI provider model/effort picker (`agy`, `claude`, `codex`) |
| **SlashCommandsModal** | [`SlashCommandsModal.tsx`](bro-mobile/src/components/modals/SlashCommandsModal.tsx) | Multi-provider slash commands & `agy` skill creation sheet |
| **PlanDrawerModal** | [`PlanDrawerModal.tsx`](bro-mobile/src/components/modals/PlanDrawerModal.tsx) | Per-tab implementation plan viewer |
| **FileTreeModal** | [`FileTreeModal.tsx`](bro-mobile/src/components/modals/FileTreeModal.tsx) | Project context-map file browser |
| **ConfirmActionModal** | [`ConfirmActionModal.tsx`](bro-mobile/src/components/modals/ConfirmActionModal.tsx) | Destructive shell guardrail confirmation dialog |
| **EndSessionModal** | [`EndSessionModal.tsx`](bro-mobile/src/components/modals/EndSessionModal.tsx) | End session / daemon shutdown confirmation dialog |

### Shared UI Overlays (`bro-mobile/src/components/ui/`)
- `ModalSheet`, `SideDrawer`, `ActionMenu`, `FailureModal`, `AppErrorBoundary`.

---

## 10. Adoption & Scope

- `bro-mobile/src/components/ui/tokens.ts` is the locked source of truth (`inkGrid` default, `kongGrid` alternate).
- Legacy `bro-mobile/src/theme.ts` and `bro-mobile/src/__tests__/uiTokens.test.ts` remain untouched until dedicated component/screen migration passes swap imports cleanly.
- No files under `bro-mobile/src/hooks/` or `bro-mobile/src/services/` are coupled to or modified by this design system.
