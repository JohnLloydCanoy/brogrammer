# Update — 2026-12-21

## Summary of Changes

### `bro-mobile/src/components/chat/SessionHeader.tsx`
- Updated the `"Shell Mode"` header label to reuse `styles.modelPill` and `styles.modelPillText` (removed pill background and deleted unused `shellModePill` / `shellModePillText` styles) so it matches the Agent mode model label styling.
- Added the **Safe / Full-Auto** shield toggle button in the top-right action group (shown in Agent mode only):
  - Safe mode: filled green `shield` icon (`COLORS.successStrong`).
  - Full-Auto mode: outlined muted `shield-outline` icon (`COLORS.textMuted`).
  - Tapping toggles between `"safe"` and `"auto"` (disabled while `taskRunning`).
- Added the **Agent / Shell** mode toggle button next to the shield:
  - Agent mode: `sparkles` icon (`COLORS.indigo`).
  - Shell mode: `terminal` icon (`COLORS.infoStrong`).
  - Tapping toggles between `"agent"` and `"shell"` (disabled while `taskRunning`).
- Ordered right-side header icons as: **shield** (Agent mode only) → **mode toggle** → **`+` (new chat)**.
- Added an empty `<View style={styles.topIconBtn} />` placeholder when `mode !== "agent"` so the right action group keeps a constant width and the center model / `"Shell Mode"` label does not shift when switching modes.

### `bro-mobile/src/components/chat/ModeToolbar.tsx`
- Removed the **Safe / Full-Auto** segmented toggle and unused props/styles.
- Deleted `ModeToolbar.tsx` after moving the **Agent / Shell** mode toggle into `SessionHeader.tsx`.

### `bro-mobile/src/screens/ChatScreen.tsx`
- Removed the `ModeToolbar` import and JSX element.
- Passed `agentMode`, `onAgentModeChange={setAgentMode}`, and `onModeChange={voice.handleModeChange}` to `SessionHeader`.

## Verification
- `npx tsc --noEmit` in `bro-mobile/` passed after each change.
