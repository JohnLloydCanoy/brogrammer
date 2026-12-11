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

[Unreleased]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/JohnLloydCanoy/brogrammer/releases/tag/v0.1.0
