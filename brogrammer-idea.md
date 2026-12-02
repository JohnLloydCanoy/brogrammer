# Brogrammer Setup & Implementation Guide

## Overview
Brogrammer is a voice-controlled development bridge that allows hands-free coding and terminal execution from a mobile device while keeping your laptop free for foreground tasks.

## Architecture & Tech Stack
* **Mobile Client:** React Native (Expo Dev Build) with bundled `whisper.cpp` for 100% free, offline, on-device speech-to-text transcription.
* **Local Execution Server:** Python FastAPI running asynchronously as a background daemon on the host machine.
* **Execution Bridge:**
  * **Shell Mode:** Direct host terminal commands via Python `subprocess`.
  * **Agent Mode:** Persistent headless Antigravity CLI (`agy -p --input-format stream-json --output-format stream-json`) using the local authenticated `agy` account, persisting `conversation_id` to auto-resume (`--resume`) across restarts.
* **Authentication:** Local IP + API key handshake via terminal-rendered QR code.
* **Codebase Context:** Lightweight JSON directory map maintained via startup script and Git pre-commit hooks.

## Host CLI Startup & Pairing Flow
Running `brogrammer start` in the target project directory on the host laptop:
1. Generates or refreshes the lightweight JSON codebase context map.
2. Initializes the 256-bit API key and detects the host machine's local LAN IP and port.
3. Starts the asynchronous FastAPI server in the background/terminal session.
4. Renders the pairing QR code in the terminal and waits in a listening state until the mobile app scans it, verifies via `POST /pair/verify`, and connects over `/ws`.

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
* `GET /health` — Lightweight liveness check used after QR scan to verify LAN reachability (`<= 100 ms`).
* `POST /pair/verify` — Validates the scanned 256-bit API key and returns server metadata (project root name, active `agy` sessions).
* `GET /sessions` — Lists persisted `conversation_id` records for `--resume` selection.
* `GET /context-map` — Returns the current JSON codebase directory map.

### WebSocket Endpoint (`/ws`)
* **Connection & Auth:** Client connects to `ws://<local-ip>:<port>/ws` (or `wss://` when local TLS is enabled) and authenticates via the `Authorization: Bearer <api-key>` upgrade header (never via URL query parameters).
* **Reconnection & Replay:** Every server-to-client frame includes a monotonically increasing `seq` integer. On reconnect, the client sends `{"type": "resume_stream", "last_seq": <int>}` to replay any missed output or pending confirmation prompts.

### Core WebSocket Message Types
* **Client -> Server:**
  * `command` — `{ "type": "command", "mode": "shell" | "agent", "text": "<transcribed-text>", "conversation_id": "<optional>" }`
  * `confirm_response` — `{ "type": "confirm_response", "action_id": "<uuid>", "approved": true | false }`
  * `cancel` — `{ "type": "cancel", "task_id": "<uuid>" }` (sends `SIGINT` to active shell process or interrupts `agy` turn)
  * `end_session` — `{ "type": "end_session" }` (requests clean shutdown of the active/background host daemon and WebSocket link)
* **Server -> Client:**
  * `ack` — `{ "type": "ack", "seq": 1, "task_id": "<uuid>" }` (sent within `200 ms`)
  * `output_chunk` — `{ "type": "output_chunk", "seq": 2, "stream": "stdout" | "stderr" | "agent", "data": "..." }`
  * `confirm_request` — `{ "type": "confirm_request", "seq": 3, "action_id": "<uuid>", "reason": "...", "expires_in_sec": 60 }`
  * `edit_summary` — `{ "type": "edit_summary", "seq": 4, "conversation_id": "<id>", "files": [...], "summary": "..." }`
  * `done` / `error` — `{ "type": "done", "seq": 5, "exit_code": 0 }`
  * `session_ended` — `{ "type": "session_ended", "seq": 6 }` (confirms host daemon shutdown before closing the socket)

## Security Guardrails
### Mobile App Guardrails (Mode-Aware Validation)
* **Payload Limits (Both Modes):** Enforce `<= 500` characters on transcribed input prior to transmission.
* **Shell Mode:** Pre-validate command structure on mobile (non-empty, balanced quotes, no empty pipe chains).
* **Agent Mode:** Skip strict shell syntax validation so natural-language voice prompts pass through cleanly; sanitize control characters before sending.

### Server Guardrails
* **Auth, Scope & LAN Hardening:** Verify the 256-bit API key on every REST/WebSocket request (`Authorization: Bearer <api-key>`) and confine all file/command execution to the target project directory. Support optional local self-signed TLS (`wss://`) or HMAC request signing on shared Wi-Fi.
* **Destructive Action Confirmation & Agent Approval Flow:** Require explicit mobile confirmation before running destructive shell commands or unapproved file/tool changes. Gate `agy` tool/file actions mid-turn via `stream-json` approval hooks where supported, or capture `git diff --stat` / modified paths at turn end in `edit_summary` with a one-tap revert option.

## Functional Requirements (FR)
* **FR-1 (Voice-to-Text Command Input):** The mobile app shall transcribe spoken commands (up to 15 seconds) offline via `whisper.cpp` within **3 seconds** of recording stop, enforcing a **<= 500-character** payload cap before transmission.
* **FR-2 (CLI-to-Mobile Pairing):** Running `brogrammer start` on the host CLI shall start the FastAPI server, render a QR code containing the local IP and a **256-bit API key**, and wait in a listening state so the mobile app can pair and authenticate over LAN within **2 seconds** of scanning.
* **FR-3 (Shell Mode Execution):** The FastAPI server shall execute scoped host commands via Python `subprocess`, begin streaming `stdout`/`stderr` within **500 ms**, return the final exit code, and enforce a default **30-second** command timeout.
* **FR-4 (Agent Mode Execution & Resume):** The server shall run headless `agy -p --input-format stream-json --output-format stream-json` sessions, persist **100%** of active `conversation_id` values locally upon creation, and auto-resume (`--resume`) within **3 seconds** after a daemon restart.
* **FR-5 (Edit Summary & Code Review):** Within **1 second** of each `agy` turn completing, the server shall deliver a structured edit summary (modified file paths and change overview) to the mobile client for review and follow-up voice/text replies.
* **FR-6 (Codebase Context Map):** The startup script and Git pre-commit hook shall generate a lightweight JSON directory map covering **100%** of tracked project files (excluding ignored paths) within **2 seconds**.
* **FR-7 (Guardrails & Destructive Action Confirmation):** The mobile app shall enforce payload limits across both modes and mode-aware syntax checks (`shell` vs. `agent`) before sending, and the server shall block **100%** of flagged destructive commands or unapproved file/tool changes, pushing a mobile confirmation prompt within **1 second** that auto-expires after **60 seconds** if unapproved.
* **FR-8 (WebSocket Streaming & Reconnect):** The server and mobile client shall maintain a persistent WebSocket (`/ws`) connection authenticated via the `Authorization` header, tagging all server events with sequence numbers so reconnecting clients recover missed output and pending confirmations within **2 seconds**.
* **FR-9 (Remote End Session & Daemon Shutdown):** The mobile app shall provide an **End Session** option that opens a confirmation modal; upon confirmation, the client sends `end_session`, closes the WebSocket link cleanly, and the host server terminates any active child processes and shuts down the active/background `brogrammer start` daemon within **2 seconds** (while preserving persisted `conversation_id` records).

## Non-Functional Requirements (NFR)
* **NFR-1 (Offline Speech Processing):** Speech-to-text shall run **100% locally** via `whisper.cpp` (targeting quantized `tiny.en` or `base.en` `q5_0` models) with **0 external cloud STT calls** and complete transcription within **3 seconds** for standard voice commands.
* **NFR-2 (Security & Isolation):** **100%** of server requests shall be authenticated via API key and **100%** of file/command paths validated within the target project directory in **<= 10 ms** per request.
* **NFR-3 (Responsiveness & Non-Blocking Execution):** The asynchronous FastAPI daemon shall acknowledge incoming mobile requests within **200 ms** while keeping host laptop foreground tasks unblocked.
* **NFR-4 (Reliability & Session Persistence):** **100%** of `agy` `conversation_id` records shall survive server/CLI restarts and restore active context within **3 seconds** of reconnection.
* **NFR-5 (Portability & Local Network Operation):** The React Native (Expo Dev Build) client and Python FastAPI daemon shall communicate over LAN with **<= 100 ms** local round-trip overhead and **0 public internet ports** exposed.