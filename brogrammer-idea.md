# Brogrammer Setup & Implementation Guide

## Overview
Brogrammer is a voice-controlled development bridge that allows hands-free coding and terminal execution from a mobile device while keeping your laptop free for foreground tasks.

## Architecture & Tech Stack
* **Mobile Client:** React Native (Expo Dev Build) using `whisper.rn` + `expo-audio-stream` (or `@fugood/react-native-audio-pcm-stream`) capturing **16 kHz, mono, 16-bit signed PCM** audio with `ggml-tiny.en-q5_0.bin` bundled inside the app for 100% free, offline, on-device speech-to-text transcription, plus an editable transcription preview, keyboard fallback, and **New Chat / Past Chats** session picker (`GET /sessions`). Requires the phone and laptop to be on the **same local Wi-Fi network** (no internet needed for pairing or STT).
* **Local Execution Server:** Python FastAPI running asynchronously as a background daemon on the host machine, enforcing **1 active command/turn at a time** per session.
* **Execution Bridge:**
  * **Shell Mode:** Direct host terminal commands via Python `subprocess` (`powershell.exe` on Windows; `/bin/bash` or `/bin/sh` on macOS/Linux) with `stdin=DEVNULL`, session-tracked `cwd` inside project root, and full process-tree cleanup on cancel/timeout.
  * **Agent Mode:** Persistent headless Antigravity CLI (`agy -p --input-format stream-json --output-format stream-json --print-timeout 5m`) using the local authenticated `agy` account, persisting `conversation_id` to auto-resume (`--resume`) across restarts. Supports a mobile toggle between **Safe Mode** (v1 default: `--mode accept-edits`; optional `PreToolUse` hook later for mid-turn shell prompts) and **Full-Auto Mode** (`--dangerously-skip-permissions --sandbox`).
* **Authentication:** Local IP + port + 256-bit API key handshake via terminal-rendered QR code (`{"ip": "...", "port": 8765, "key": "..."}`).
* **Codebase Context:** Lightweight JSON directory map (`<project>/.brogrammer/context-map.json`) maintained via startup script and Git pre-commit hooks (chaining safely with any existing hook), served to mobile (`GET /context-map`) for file browsing/autocomplete and injected as context for new `agy` sessions.

## Host CLI Startup & Pairing Flow
Running `brogrammer start` in the target project directory on the host laptop:
1. Generates or refreshes `<project>/.brogrammer/context-map.json` and safely installs/chains the Git pre-commit hook if missing.
2. Initializes `~/.brogrammer/` (user config + per-project `conversation_id` index) and `<project>/.brogrammer/` (runtime `.pid`, active port, context map), generates the 256-bit API key, and detects the host's real outbound LAN IP (via default-route UDP socket probe, ignoring Docker/WSL/VPN virtual adapters, with `--host` manual override) and port (default `8765`, auto-incrementing if busy).
3. Starts the asynchronous FastAPI server in the background/terminal session and logs a Windows Firewall / Private Wi-Fi hint if LAN access is blocked (while mobile displays a *"Check same Wi-Fi / Firewall"* prompt if `/health` times out).
4. Renders the JSON pairing QR code in the terminal and waits in a listening state until the mobile app scans it, verifies via `POST /pair/verify`, and connects over `/ws`.

## Distribution & Host Installation Plan
To let users download and run `brogrammer start` from any project directory on their laptop, the following components need to be built:
* **CLI Package & Entry Point (`bro-cli/pyproject.toml`):** Package `bro-cli` with a `[project.scripts]` entry point (`brogrammer`, optionally aliased to `brocli`) supporting `start`, `start --background`, and `stop` so it works globally from any project directory. Once published to PyPI, Python users can install it with `pip install brogrammer` (or `pipx install brogrammer` / `uv tool install brogrammer`), or directly from GitHub prior to release.
* **Standalone Executables (PyInstaller + GitHub Releases):** Bundle `bro-cli` (FastAPI, Uvicorn, QR renderer, and `agy`/subprocess bridge) into single-file binaries for Windows (`brogrammer.exe`) and macOS/Linux (`brogrammer`) so end users do not need Python installed.
* **One-Line Installer Scripts (`scripts/`):**
  * `scripts/install.ps1` (Windows PowerShell) — Downloads the latest release binary to `%LOCALAPPDATA%\brogrammer\bin` and adds it to the user `PATH`.
  * `scripts/install.sh` (macOS/Linux) — Downloads the latest release binary to `~/.local/bin`, marks it executable, and ensures it is on `PATH`.
* **First-Run Prerequisite Check:** On `brogrammer start`, verify `git` and an authenticated `agy` CLI are available on `PATH` (for Agent Mode) and initialize `~/.brogrammer/` for local config and persisted `conversation_id` records.

## Transport & API Protocol (REST + WebSockets)

### REST Endpoints (Setup & Metadata)
* `GET /health` — Lightweight liveness check used after QR scan to verify LAN reachability (`<= 100 ms`), returning the server's `session_boot_id`.
* `POST /pair/verify` — Validates the scanned 256-bit API key and returns server metadata (project root name, `session_boot_id`, active `agy` sessions).
* `GET /sessions` — Lists persisted `conversation_id` records for `--resume` selection.
* `GET /context-map` — Returns the current JSON codebase directory map.

### WebSocket Endpoint (`/ws`)
* **Connection & Auth:** For v1, the client connects over trusted local Wi-Fi via `ws://<local-ip>:<port>/ws` and authenticates using the `Authorization: Bearer <api-key>` upgrade header (never via URL query parameters), avoiding self-signed certificate rejections on Android/Expo.
* **Reconnection & Replay:** The server generates a random `session_boot_id` on startup, attaches a monotonically increasing `seq` integer to every server-to-client frame, and buffers the latest **500 events** in memory. On reconnect, if `session_boot_id` matches, the client sends `{"type": "resume_stream", "last_seq": <int>}` to replay missed frames; if `session_boot_id` changed (daemon restarted), the client resets `seq` tracking and fetches fresh state from `GET /sessions`.

### Core WebSocket Message Types
* **Client -> Server:**
  * `command` — `{ "type": "command", "task_id": "<uuid>", "mode": "shell" | "agent", "agent_mode": "safe" | "auto", "text": "<transcribed-text>", "conversation_id": "<optional>" }` (if a task is already running, the server rejects with `error` `"task already running"` while the mobile UI disables Send and shows Cancel)
  * `confirm_response` — `{ "type": "confirm_response", "action_id": "<uuid>", "approved": true | false }`
  * `revert_changes` — `{ "type": "revert_changes", "task_id": "<uuid>" }` (snapshots `git status --porcelain` before each `agy` turn so revert only restores files newly modified/created in that turn, warning if any file was already dirty beforehand)
  * `cancel` — `{ "type": "cancel", "task_id": "<uuid>" }` (kills active shell process tree or interrupts `agy` turn)
  * `end_session` — `{ "type": "end_session" }` (requests clean shutdown of the active/background host daemon and WebSocket link)
* **Server -> Client:**
  * `ack` — `{ "type": "ack", "seq": 1, "task_id": "<uuid>", "session_boot_id": "<uuid>" }` (sent within `200 ms`)
  * `output_chunk` — `{ "type": "output_chunk", "seq": 2, "task_id": "<uuid>", "stream": "stdout" | "stderr" | "agent", "data": "..." }`
  * `confirm_request` — `{ "type": "confirm_request", "seq": 3, "task_id": "<uuid>", "action_id": "<uuid>", "reason": "...", "expires_in_sec": 60 }`
  * `edit_summary` — `{ "type": "edit_summary", "seq": 4, "task_id": "<uuid>", "conversation_id": "<id>", "files": [{ "path": "...", "status": "modified" | "added" | "deleted" }], "summary": "..." }`
  * `revert_result` — `{ "type": "revert_result", "seq": 5, "task_id": "<uuid>", "reverted": true | false, "message": "..." }`
  * `done` / `error` — `{ "type": "done", "seq": 6, "task_id": "<uuid>", "exit_code": 0 }`
  * `session_ended` — `{ "type": "session_ended", "seq": 7 }` (confirms host daemon shutdown before closing the socket)

## Security Guardrails
### Mobile App Guardrails (Mode-Aware Validation)
* **Payload Limits (Both Modes):** Enforce `<= 500` characters on transcribed/edited input prior to transmission.
* **Editable Preview:** Display transcribed voice text in an editable input box (with keyboard fallback) so users can fix misheard filenames or flags before sending.
* **Shell Mode:** Pre-validate command structure on mobile (non-empty, balanced quotes, no empty pipe chains).
* **Agent Mode:** Skip strict shell syntax validation so natural-language voice prompts pass through cleanly; sanitize control characters before sending, and let users toggle **Safe Mode** vs. **Full-Auto Mode**.

### Server Guardrails
* **Auth, Scope & LAN Hardening:** Verify the 256-bit API key on every REST/WebSocket request (`Authorization: Bearer <api-key>`) and confine all file/command execution to the target project directory over local LAN `ws://` (with optional HMAC frame signing for shared Wi-Fi).
* **Destructive Action Confirmation & Agent Approval Flow:**
  * **Shell Mode:** Flag and pause destructive commands (e.g., `rm`, `del`, `rmdir`, `git push --force`, `git reset --hard`, `chmod`, `sudo`, path traversal `..`, and unsafe shell redirects/chains) until approved on mobile within 60s.
  * **Agent Mode:** In **Safe Mode** (v1 default), run with `--mode accept-edits` (with optional `PreToolUse` approval hook later); in **Full-Auto Mode**, run with `--dangerously-skip-permissions --sandbox` and snapshot `git status --porcelain` pre-turn so `edit_summary` + `revert_changes` only undo files touched by that turn without overwriting prior uncommitted work.

## Functional Requirements (FR)
* **FR-1 (Voice-to-Text Command Input):** The mobile app shall transcribe spoken commands (up to 15 seconds) offline via bundled `whisper.cpp` within **3 seconds** of recording stop, display an editable text preview (with keyboard fallback), and enforce a **<= 500-character** payload cap before transmission.
* **FR-2 (CLI-to-Mobile Pairing):** Running `brogrammer start` on the host CLI shall start the FastAPI server, render a QR code containing the local IP, port, and a **256-bit API key**, and wait in a listening state so the mobile app can pair and authenticate over LAN within **2 seconds** of scanning.
* **FR-3 (Shell Mode Execution):** The FastAPI server shall execute scoped host commands via Python `subprocess` (`stdin=DEVNULL`, project-scoped `cwd`), begin streaming `stdout`/`stderr` within **500 ms**, return the final exit code, and enforce a default **30-second** command timeout with full process-tree cleanup.
* **FR-4 (Agent Mode Execution & Resume):** The server shall run headless `agy -p --input-format stream-json --output-format stream-json --print-timeout 5m` sessions (supporting mobile **Safe Mode** vs. **Full-Auto Mode**), persist **100%** of active `conversation_id` values locally upon creation, expose them via `GET /sessions` for **New Chat / Past Chats** selection on mobile, and auto-resume (`--resume`) within **3 seconds** after a daemon restart.
* **FR-5 (Edit Summary, Revert & Code Review):** Within **1 second** of each `agy` turn completing, the server shall deliver a structured edit summary (modified file paths/statuses and change overview) to the mobile client with a one-tap `revert_changes` undo option and follow-up voice/text replies.
* **FR-6 (Codebase Context Map):** The startup script and Git pre-commit hook shall generate `<project>/.brogrammer/context-map.json` covering **100%** of tracked project files (excluding ignored paths) within **2 seconds**, exposing it to mobile via `GET /context-map` and injecting it as context for new `agy` sessions.
* **FR-7 (Guardrails & Destructive Action Confirmation):** The mobile app shall enforce payload limits across both modes and mode-aware syntax checks (`shell` vs. `agent`) before sending, and the server shall block **100%** of flagged destructive commands or unapproved file/tool changes, pushing a mobile confirmation prompt within **1 second** that auto-expires after **60 seconds** if unapproved.
* **FR-8 (WebSocket Streaming & Reconnect):** The server and mobile client shall maintain a persistent WebSocket (`/ws`) connection authenticated via the `Authorization` header, tagging all server events with sequence numbers so reconnecting clients recover missed output and pending confirmations within **2 seconds**.
* **FR-9 (Remote End Session & Daemon Shutdown):** The mobile app shall provide an **End Session** option that opens a confirmation modal; upon confirmation, the client sends `end_session`, closes the WebSocket link cleanly, and the host server terminates any active child processes and shuts down the active/background `brogrammer start` daemon within **2 seconds** (while preserving persisted `conversation_id` records).

## Non-Functional Requirements (NFR)
* **NFR-1 (Offline Speech Processing):** Speech-to-text shall run **100% locally** via `whisper.cpp` (targeting quantized `tiny.en` or `base.en` `q5_0` models) with **0 external cloud STT calls** and complete transcription within **3 seconds** for standard voice commands.
* **NFR-2 (Security & Isolation):** **100%** of server requests shall be authenticated via API key and **100%** of file/command paths validated within the target project directory in **<= 10 ms** per request.
* **NFR-3 (Responsiveness & Non-Blocking Execution):** The asynchronous FastAPI daemon shall acknowledge incoming mobile requests within **200 ms** while keeping host laptop foreground tasks unblocked.
* **NFR-4 (Reliability & Session Persistence):** **100%** of `agy` `conversation_id` records shall survive server/CLI restarts and restore active context within **3 seconds** of reconnection.
* **NFR-5 (Portability & Local Wi-Fi Operation):** The React Native (Expo Dev Build) client and Python FastAPI daemon require both devices to be on the **same local Wi-Fi network**, communicating over LAN with **<= 100 ms** local round-trip overhead and **0 public internet ports** exposed (zero internet dependency for mobile pairing or STT; internet is only needed on the host laptop when `agy` calls its model API).

## Development Plan

### Phase 1: Foundation & Shared Protocol (`shared/`, `bro-cli/`)
1. Capture a real sample NDJSON payload from `agy -p --input-format stream-json --output-format stream-json` and define shared WebSocket/REST JSON schemas (`command`, `ack`, `output_chunk`, `confirm_request`, `confirm_response`, `edit_summary`, `revert_changes`, `revert_result`, `end_session`, `session_ended`, `resume_stream`) in `shared/schemas/`.
2. Scaffold `bro-cli/pyproject.toml` with the global `brogrammer` CLI entry point (and optional `brocli` alias) supporting `start`, `start --background`, and `stop`.
3. Implement `<project>/.brogrammer/context-map.json` generation and non-destructive Git pre-commit hook chaining (`FR-6`).

### Phase 2: Host Daemon, Pairing & Execution Bridge (`bro-cli/`)
1. Build the FastAPI server with REST endpoints (`/health`, `/pair/verify`, `/sessions`, `/context-map`), 256-bit API key generation/verification, LAN IP + port (`8765`) detection, and terminal JSON QR rendering on `brogrammer start` (`FR-2`).
2. Implement the `/ws` WebSocket endpoint over LAN `ws://` with `Authorization` header auth, a 500-event `seq` replay buffer (`FR-8`), single-active-task enforcement, and clean `end_session` daemon shutdown (`FR-9`).
3. Implement **Shell Mode** execution (`powershell.exe` on Windows, `/bin/bash` or `/bin/sh` on macOS/Linux; `stdin=DEVNULL`, tracked `cwd`, streaming `stdout`/`stderr`, 30s default timeout, and process-tree kill on `cancel`/timeout) (`FR-3`).
4. Implement **Agent Mode** execution (headless `agy -p --input-format stream-json --output-format stream-json --print-timeout 5m`, Safe `--mode accept-edits` vs. Full-Auto `--dangerously-skip-permissions --sandbox` toggle, `~/.brogrammer/` `conversation_id` persistence + `--resume`, pre-turn `git status --porcelain` snapshot, edit summary extraction, and scoped `revert_changes` Git undo) (`FR-4`, `FR-5`).
5. Add server guardrails: project-root path scoping (`<= 10 ms`) and destructive command / unapproved tool-change blocking with a 60s confirmation timeout (`FR-7`, `NFR-2`).

### Phase 3: Mobile Client (`bro-mobile/`)
1. Scaffold the React Native (Expo Dev Build) app with QR code scanning for same-Wi-Fi LAN pairing (`FR-2`) and secure local API key storage.
2. Bundle `whisper.rn` + `expo-audio-stream` (`16 kHz`, mono, `16-bit signed PCM`) with `ggml-tiny.en-q5_0.bin` inside `bro-mobile/assets/` for offline voice recording (`<= 15s`) and transcription (`<= 3s`) (`FR-1`, `NFR-1`).
3. Implement an editable transcription preview + keyboard fallback and mode-aware validation (`<= 500` chars; `shell` syntax checks vs. `agent` pass-through), plus the **Safe / Full-Auto** Agent Mode toggle (`FR-7`).
4. Build the `/ws` client with auto-reconnect (`resume_stream`), **New Chat / Past Chats** session picker (`GET /sessions`), live streaming output view, edit-summary review cards with one-tap **Revert** (`revert_changes`), destructive-action confirmation modal (60s countdown), and the **End Session** button + confirmation modal (`FR-4`, `FR-5`, `FR-7`, `FR-8`, `FR-9`).

### Phase 4: Testing & Verification
1. **Unit & Integration Tests:** Cover FastAPI auth, path-scoping guardrails, `seq` replay, `subprocess` timeout/cancel, `agy` `conversation_id` persistence, and mobile mode-aware validation.
2. **End-to-End LAN Testing:** Verify real phone-to-laptop pairing over Wi-Fi across Shell Mode, Agent Mode (`--resume` after daemon restart), destructive-action confirmation, offline `whisper.cpp` latency (`<= 3s`), and remote **End Session** shutdown.
3. **Security & Performance Checks:** Verify `<= 10 ms` path validation, `<= 200 ms` request acknowledgment, `<= 100 ms` LAN round-trip overhead, and zero API key exposure in logs or URLs.

### Phase 5: Packaging, Distribution & Release
1. Publish `bro-cli` to PyPI so Python users can install via `pip install brogrammer` / `pipx install brogrammer`.
2. Set up PyInstaller + GitHub Actions to build standalone `brogrammer.exe` (Windows) and `brogrammer` (macOS/Linux) binaries for GitHub Releases.
3. Implement and test `scripts/install.ps1` and `scripts/install.sh` one-line installers (`PATH` setup + `git`/`agy` prerequisite checks).
4. Build and publish the Android APK (`brogrammer-mobile.apk`) on GitHub Releases, sync `README.md` with `brogrammer` as the primary CLI command (`brocli` as optional alias), and validate a clean-machine install and pairing flow end-to-end.