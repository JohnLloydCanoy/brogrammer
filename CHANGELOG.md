# Changelog

All notable changes to **Brogrammer** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
See [RELEASING.md](RELEASING.md) for how versions are assigned and released.

## [Unreleased]

### Added
<!-- New features -->

### Changed
<!-- Changes in existing functionality -->

### Deprecated
<!-- Soon-to-be removed features -->

### Removed
<!-- Now removed features -->

### Fixed
<!-- Any bug fixes -->

### Security
<!-- Vulnerability fixes or security improvements -->

## [0.5.2] - 2026-12-30

### Added
- **Real-Time Project Files Sync (`shared`, `bro-cli`, `bro-mobile`):** Added event-driven `project_watcher.py` using `watchfiles.awatch` (explicitly declared in `bro-cli/pyproject.toml`, bundled in `brogrammer.spec`, and verified in `checks.py`) with two-layer ignore filtering (build/cache dirs + batched `git check-ignore --stdin -z`) and a 10-second trailing quiet-window debounce. Pauses watching when no mobile client is connected and refreshes atomically on flush and `GET /context-map?refresh=1`. Added `project_files_updated` WS event and automatic `FileTreeModal` / `FilePreviewPane` updates (preserving expanded folders, pruning deleted selections, and seq-gated preview reloads including Markdown image assets).
- **Device Images & Files Attachments (`shared`, `bro-cli`, `bro-mobile`):** Added **Images** (`expo-image-picker`) and **Files** (`expo-document-picker`) directly below **Project Files** in `SessionHeader`'s `ActionMenu`, removable thumbnail/file chips and upload spinner in `TerminalChatOverlay.tsx`, auto-switch from Terminal View to Chat View on pick, and `POST /attachments` (`10 MiB` per file / `50 MiB` session cap / `14 MiB` route-scoped body cap) staging files under `.brogrammer/attachments/<boot_id>/` with startup/shutdown cleanup and `attachment_ids` forwarding on `terminal_chat_submit` and `command`.

### Changed
- **Always Display Actual Model & Effort Names (`bro-mobile`):** Replaced the `"Model & Effort"` placeholder in `SessionHeader.tsx` and `models.ts` with a 5-tier resolver (live `ChatMeta` → cached per-tab/per-provider `ChatMeta` → explicit tab selection → provider model catalog → provider defaults `Neon · Med` / `Sonnet · Med` / `Codex · Med`) retained across tab switches and reconnects.
- **Atomic `context-map.json` Writes (`bro-cli`):** Switched `generate_context_map()` to `write_json_atomic()` so concurrent `GET /context-map` requests never observe partial JSON.

### Removed
- **Home Screen `HeroSceneLoop` (`bro-mobile`):** Removed the monster-firing `HeroSceneLoop` animation from `Home.tsx` and deleted `HeroSceneLoop.tsx`, `homeHeroLoop.ts`, and `homeHeroLoop.test.ts`, extracting only the shared static gorilla mark (`PixelRect`, `LOOK_OUTLINE_RECTS`, `LOOK_FACE_RECTS`) into `src/services/ui/pixelMark.ts`.

### Fixed
- **Graceful Host Daemon Shutdown & Clean CLI Logs (`bro-cli`):** Added `_BrogrammerServer(uvicorn.Server)` in `cli.py`, post-startup `asyncio.CancelledError` lifespan handling and nested async teardown in `app.py`, and `ShutdownCancellationFilter` / `ActivityLogHandler` in `activity_log.py` so `Ctrl+C` (`SIGINT`) / double `Ctrl+C` on Windows/POSIX Python 3.11+ exits cleanly without `CancelledError` / `KeyboardInterrupt` / Starlette `lifespan` `ERROR:` tracebacks, while formatting genuine non-verbose runtime/startup errors as `[HH:MM:SS] [ERR]`.

### Security
- **Attachment Upload Validation (`bro-cli`, `bro-mobile`):** Enforced strict MIME/extension allowlist + dangerous-extension blocklist (`.exe`, `.dll`, `.apk`, archives, etc.), filename sanitization, path containment inside `.brogrammer/attachments/<boot_id>/`, per-route body limits (preserving `256 KiB` cap on all other routes), stale prior-boot cleanup, and shell guardrails on shell-mode attachment prompts.

## [0.4.2] - 2026-12-30

### Added
- **Safe Image Support on `GET /file` (`shared`, `bro-cli`, `bro-mobile`):** Added optional `encoding: "utf-8" | "base64"` on `FileContentResponse` and opt-in `allow_images=true` query support in `file_reader.py`, `routes.py`, and `fetchFileContent()` for allowlisted raster images (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.ico`) up to `2 MiB`, while preserving path-jail, symlink, `.gitignore`, and secret checks.

### Changed
- **Rich GFM + Safe HTML Markdown Preview (`bro-mobile`):** Added zero-dependency `src/services/session/markdownPreview.ts` and upgraded `FilePreviewPane.tsx` to render `.md` previews in a sandboxed, themed, JS-disabled `WebView` with CSP (`default-src 'none'; style-src 'unsafe-inline'; img-src data: https:`), embedded HTML (`<p align="center">`, `<img>`, `<a>`, `<table>`, `<details>`), relative local `.svg`/raster data-URI inlining (capped at `24` assets), horizontal table scrolling, and external link interception via `Linking.openURL`.
- **Chat Feed Scroll Architecture (`bro-mobile`):** Replaced `FlatList` in `TerminalChatOverlay.tsx` with a `ScrollView` of `React.memo`-isolated turn rows driven by a deterministic scroll-intent state machine (`terminalChatView.ts`), removing `nestedScrollEnabled` from nested horizontal `ScrollView`s in `TerminalChatOverlay.tsx`, `MarkdownBlocks.tsx`, and `ChatInteractionBlock.tsx`.

### Fixed
- **Chat Scroll Glitches & Broken Jump-to-Bottom (`bro-mobile`):** Stopped scrolling lockups over code blocks/tables, stopped auto-scroll fighting user drag or TTS/dock layout resizes, and made the jump-to-bottom (`↓`) button reliably settle at the exact bottom even while streaming.
- **`/clear` & `/new` Desync Between Terminal and Chat Modes (`bro-cli`, `bro-mobile`):** Cleared Chat turns, `pyte` scrollback, replay buffer, and per-tab plans/git/edit-summary tracking when `/clear` or `/new` is run in AI CLI tabs from either Chat submit, raw Terminal input (including autocomplete Enter), or `\x1b[3J` scrollback-clear output — without breaking `\x1b[2J` TUI redraws or Shell history preservation.
- **Markdown Formatting (`bro-mobile`):** Fixed raw HTML display, local/remote image rendering, and word-boundary-safe `_italic_` / `__bold__` matching in both `markdownPreview.ts` and `planMarkdown.ts` (keeping `snake_case_ids` un-italicized).

### Security
- **Markdown Preview HTML Sanitization (`bro-mobile`):** Stripped dangerous tags (`<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<style>`, raw `<svg>`, etc.), all `on*` / `style` attributes, and unsafe URL schemes (`javascript:`, `vbscript:`, `data:text/html`, cleartext `http://` images), and sanitized every inlined `.svg` via `sanitizeSvgMarkup()`.

## [0.4.1] - 2026-12-29

### Added
- **Read-Only File Viewer with Markdown & SVG Previews (`shared`, `bro-cli`, `bro-mobile`):**
  - Added strict `FileContentResponse` contract in `shared/schemas/rest.schema.json` (plus valid/invalid fixtures in `shared/schemas/fixtures/protocol-samples.json`), `bro-cli/src/bro_cli/api/schemas.py`, and `bro-mobile/src/types/protocol.ts`.
  - Added authenticated `GET /file?path=...` in `bro-cli/src/bro_cli/api/routes.py` backed by `bro-cli/src/bro_cli/services/file_reader.py` (`512 KiB` cap, UTF-8 / binary guard, explicit MIME overrides for `.md`/`.svg`/`.ts`/`.json`, `Cache-Control: no-store` on success and errors).
  - Added `fetchFileContent()` in `bro-mobile/src/services/network/api.ts`, preview/sanitization helpers in `bro-mobile/src/services/session/filePreview.ts`, and inline `FilePreviewPane.tsx` inside `FileTreeModal.tsx` (tap file row to read, right checkbox stays `@mention` multi-select; `.md` and `.svg` badges and default **Preview** mode with **Preview / Raw** toggle, **Reload**, **Copy**, and in-viewer `@mention` toggle).
  - **SVG Preview:** Lazy-loaded sandboxed `WebView` (`javaScriptEnabled={false}`, strict CSP `default-src 'none'`, zoomable viewport, Dark/Light/Grid backdrop switcher, `viewBox`/dimensions chip, and explicit invalid-SVG error card with one-tap **View Raw**).
  - **Raw Code View:** Line-numbered monospace viewer for all text/code files with horizontal scroll and **NO WRAP / WRAP** toggle.
- **Optimistic Chat Turns & Top-Anchored Auto-Scroll (`bro-mobile`):** Added optimistic prompt insertion (`createOptimisticChatTurn`, `mergeOptimisticTurn`, `shouldClearOptimisticTurn`) and immediate scroll-to-bottom / top-anchored viewport behavior on send across Normal and Live modes (`ChatScreen.tsx`, `TerminalChatOverlay.tsx`, `XtermView.tsx`, `terminalChatView.ts`).
- **Automated Tests:** Added `bro-mobile/src/__tests__/filePreview.test.ts` and expanded `bro-cli/tests/test_rest.py`, `bro-cli/tests/test_middleware.py`, `bro-mobile/src/__tests__/terminalChatView.test.ts`, `planCard.test.ts`, `stt.test.ts`, `localLlm.test.ts`, `speechCleaner.test.ts`, `speechCue.test.ts`, `terminalTabs.test.ts`, and `voicePipeline.test.ts`.

### Changed
- **Auto-Switch to New Terminal Tab (`bro-mobile`):** Creating a new terminal tab now automatically switches focus to it (`terminalTabs.ts`, `useBrogrammerSession.ts`).
- **Horizontal Scroll for Tables & Code/Tree Blocks (`bro-cli`, `bro-mobile`):** Preserved alignment for Markdown/Unicode tables and wide directory trees inside horizontally scrollable containers instead of soft-wrapping (`ai_processing.py`, `planMarkdown.ts`, `MarkdownBlocks.tsx`, `TerminalChatOverlay.tsx`, `ChatInteractionBlock.tsx`).
- **Live Voice Dock Cleanup (`bro-mobile`):** Removed the redundant footer hint (`"Tap to resume · Hold to talk"` / `"Tap to pause · Hold to talk"`) in `LiveVoiceDock.tsx`.
- **In-Place Streaming AI Text Polish (`bro-mobile`):** Kept existing dictated text visible while AI cleanup/reformatting runs instead of clearing it temporarily (`localLlm.ts`, `speechCleaner.ts`, `useVoiceAssistant.ts`).
- **Docs:** Updated `docs/manual/ARCHITECTURE.md` and `docs/manual/MANUAL.md` for `v0.4.1` and `GET /file`.

### Fixed
- **Live Voice Flicker Loop & TTS Acoustic Feedback (`bro-mobile`):** Stabilized STT listening/restart timing and strengthened TTS mute/echo guards so the mic indicator stops flickering rapidly and ignores speaker readback (`stt.ts`, `speechCue.ts`, `speechCleaner.ts`, `useVoiceAssistant.ts`, `ChatScreen.tsx`).

### Security
- **Guarded Read-Only File Access (`bro-cli`):** Enforced project-root + symlink containment, `.gitignore` filtering, and explicit blocking of `.git/`, `.brogrammer/`, `.env*` (allowing `.env.example`, `.env.template`, `.env.sample`), and private key files (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa`, `id_ed25519`, `id_ecdsa`, `id_dsa`).
- **SVG Sanitization & Sandboxing (`bro-mobile`):** Stripped `<script>`, `<iframe>`, `<object>`, `<embed>`, `<foreignObject>`, `<applet>`, `on*=` handlers, `javascript:`/`vbscript:`/`data:text/html` URIs, and external CSS `@import`/`url()` before rendering inside a JS-disabled, CSP-locked `WebView`.

## [0.3.0] - 2026-12-11

### Added
- **Minimalist Workspace Header & Floating File Browser Trigger (`bro-mobile`):** Three-slot top bar (`≡` drawer menu left, centered **Model & Effort dropdown** / non-tappable **Shell Mode** pill, `+` New Chat right) paired with a borderless floating `<project> ▾` header and `@` composer button opening the expandable, searchable **Project File Structure** modal (`FileTreeModal`, `fileTree.ts`, multi-select `Add to prompt`, `Explain`, `Check`, and bare-path insertion in Shell Mode).
- **Circular `Plans` Button & Session-Scoped Plans Drawer (`bro-mobile`):** Added `@expo/vector-icons` (`^15.0.2`), the left-slot circular `Plans` icon button with badge count in Agent Mode, `PlanDrawerModal` (`Start a /plan` when empty, reverse-chronological revision tabs, `Preview` ↔ `Raw MD` capsule toggle, `Pending`/`Approved`/`Changes Requested`/`Disregarded` status badges, **Approve**, **Change**, **Disregard**), and the `Preview` ↔ `Raw MD` toggle on inline `PlanCard` readers. Plans persist per `conversation_id` across chat switches and flush on session end.
- **24h / Configurable Conversation Auto-Delete (`bro-cli`, `bro-mobile`):** Added `prune_expired_sessions` (`24h` default from `updated_at`, `0` = off, up to `8760h`) and optional `?max_age_hours=` query filtering on `/sessions` and `/pair/verify`, local filtering in `sessions.ts`, and a **Conversation Auto-Delete (hours)** setting in `SettingsModal`.
- **Gemini-Style Feed Ergonomics & Voice Polish (`bro-mobile`):** Added `Ask away, <DisplayName>!` empty greeting, right-aligned user pill bubbles (`Reuse` + `Retry` on errors), left-aligned Markdown-preview Agent replies (`MarkdownBlocks.tsx`, `h1`–`h6`, tables, `file:///` stripping, native `selectable` text), collapsible 10–20 word `"Using tools..."` summary pill, pulsing `Thinking... Ns` timer, smart sticky auto-scroll with `↓` jump pill, instant `Read Aloud ↔ Stop` button, collapsible `"Change Model"` voice menu cards, `"Start a plan"` voice trigger (keeping `"plan mode"` silently as an alias), and `"Yes, I want to send that"` / `"Yes, send that"` confirmation variants.

### Changed
- **Unified `≡` Drawer & Slimmed Toolbar (`bro-mobile`):** Consolidated host IP/port status, Speaker On/Muted toggle, live 5h/Weekly quota bars + reset timestamps, Active Chat + Switcher, Conversation Auto-Delete hours, and End Session inside `SettingsModal` (hiding paired-only sections when opened from `QrScannerScreen`), and removed redundant `Chat:` and `Model:` rows from `ModeToolbar`.
- **Keyboard-Smart Composer & Calm Unified Mic Button (`bro-mobile`):** Merged live `getMicStatusPill()` rings/labels (calm emerald for normal `Listening`, reserving danger rose for `Confirm Stop`) onto the dead-center circular Mic button inside a balanced 3-slot bottom bar that collapses while typing, with always-visible `X` (Clear) and `Send` actions for any non-empty draft.
- **Stream Coalescing, Chat Reset & Offline Speech Hygiene (`bro-mobile`):** Coalesced consecutive same-stream `output_chunk` deltas, reset visible feed entries cleanly on `+ New Chat` or conversation switch, and stripped `[tool]` lines in Gemini and first-1–2-sentence offline fallback summaries.

### Removed
- Removed the separate top `voiceBar` (`Listening` capsule, header quota pill, mute button), standalone `UsageModal.tsx`, `Chat:`/`Model:` toolbar rows, and cluttering empty `Edit Summary (0 file(s))` cards on read-only turns.

### Fixed
- Preserved composer and voice drafts when `sendCommand` returns `false` while disconnected.
- Suppressed noisy `Exited with code 0` footers on normal Agent replies (preserving non-zero exits, errors, and Shell Mode exit codes).
- Switched `~/.brogrammer/sessions.json` updates in `bro-cli/state.py` to atomic `os.replace` writes.

## [0.2.0] - 2026-12-11

### Added
- **Hands-Free Continuous Voice & Signal Words (`bro-mobile`):** Hybrid VAD + Silero VAD (`ggml-silero-v6.2.0.bin`), `0.5s` rolling pre-speech buffer, `120 ms` minimum speech threshold, direct PCM16 `transcribeData()`, `expo-keep-awake`, synchronous `setMutedForTts` + monotonic `muteEpoch` echo-loop gate (`600 ms` / `200 ms` tail guards), state-aware Whisper prompt biasing, and `10s` post-TTS confirmation timers.
- **Mode-Aware 2s Auto-Revise & Fault-Tolerant Gemini Failover (`bro-mobile`):** Optional Gemini Flash-Lite service polishing Agent dictation (`4,000`-char limit, `/plan` preservation, `/context-map` filenames) and filtering Shell chatter (`NO_COMMAND` drop), `"Edit"` voice revisions, 1–2 sentence spoken CLI reply readback (`expo-speech`), configurable fallback model (`gemini-2.5-flash-lite`), and optional Backup Gemini API Key (`60s` cooldown on `429`/`503`, `401`/`403` skip).
- **Autonomous `agy` Model, Orchestrator & Quota Switching (`shared`, `bro-cli`, `bro-mobile`):** Async `GET /models` (`300s` cache + `?refresh=true`) and `GET /usage` (nullable `reset_at` at `100%`), session-only `--model`/`--effort`/`--settings '{"orchestrator":{...}}'` with `--resume` continuity, top-bar `[5h XX% · Wk XX%]` quota pill + `UsageModal`, `[Model: ... ▾]` row + `ModelPickerModal`, and zero-quota `"Change Model"` (accent-tolerant numbered menu + 4-step Orchestrator flow) and `"Effort <level>"` voice commands.
- **Docs-Style `PlanCard` & Pairing Safety (`bro-cli`, `bro-mobile`):** Full-screen `/plan` artifact reader (`PlanCard`), `"Pair with this Device and Project"` confirmation modal, and **Disconnect / Unpair Locally** escape hatches.
- **Live Activity Log & Usage Accounting (`bro-cli`):** Timestamped color-coded scrolling stream (`HOST`..`QUOTA`..`ERR`), `--verbose` flag, automatic secret redaction, `~/.brogrammer/usage-log.jsonl` (`<= 100`-char redacted preview), and `brogrammer stats` (`--days`, `--recent`).

### Changed
- Raised Agent Mode prompt max length from `500` to `4,000` characters across `shared/schemas/`, `bro-cli`, and `bro-mobile` while keeping Shell Mode at `500`.
- Defaulted paired mobile workspaces to Agent Mode, replaced duplicate top/bottom mic/send clutter with a centered circular Mic button, and suppressed noisy default Uvicorn access logs unless `--verbose` is passed.

### Fixed
- Eliminated TTS echo-loop self-transcription, `Resume Mic` flicker during `Speaking`, premature confirmation timeouts during Whisper decode, leading-word voice clipping, soft-keyboard composer overlap, and stuck-on-`RECONNECTING` dead-ends.

### Security
- Enforced two-step voice send safety (`"Send"` → `"Yes, I want to send"` / **Confirm Send** tap), session-scoped `Host Default` resets without mutating laptop `settings.json`, `x-goog-api-key` headers, isolated `expo-secure-store` storage for Settings + primary/backup keys, and `[REDACTED]` masking across logs and `usage-log.jsonl`.

## [0.1.0] - 2026-12-07

### Added
- Host daemon CLI (`brogrammer` / `brocli`) with FastAPI REST & WebSocket server, Bearer token auth, and terminal QR pairing.
- Shell Mode (PowerShell on Windows, `bash`/`sh` on macOS/Linux) with live streaming, 30s timeout, process-tree cancel, and destructive command confirmation guardrails.
- Agent Mode wrapping headless `agy` with Safe/Full-Auto modes, persistent `conversation_id` resume, and scoped `git` revert snapshots.
- Android mobile app (`bro-mobile`) with offline Whisper STT (`ggml-tiny.en-q5_1.bin`), QR scanner, reconnect replay buffer, and remote session shutdown.
- Automated release pipeline for PyPI, standalone Windows/Linux/macOS binaries, Android APK (EAS), and `SHA256SUMS.txt`.

[Unreleased]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.4.2...HEAD
[0.4.2]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.4.0...v0.4.1
[0.3.0]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/JohnLloydCanoy/brogrammer/releases/tag/v0.1.0
