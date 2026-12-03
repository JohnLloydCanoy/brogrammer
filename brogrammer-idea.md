# Brogrammer

Voice-controlled mobile-to-laptop dev bridge over local Wi-Fi. Speak shell commands or coding prompts on your phone while keeping your laptop free for foreground work.

## Tech Stack
* **Mobile (`bro-mobile/`):** React Native (Expo Dev Build). Offline STT via `whisper.rn` + `@fugood/react-native-audio-pcm-stream` (`16 kHz`, mono, 16-bit PCM) with bundled `ggml-tiny.en-q5_1.bin`. Editable text preview, keyboard fallback, and New/Past Chats picker.
* **Host Daemon (`bro-cli/`):** Async Python FastAPI server. Enforces 1 active task at a time per session.
* **Shell Mode:** `subprocess` (`powershell.exe` on Windows; `/bin/bash` or `/bin/sh` on macOS/Linux), `stdin=DEVNULL`, project-scoped `cwd`, 30s default timeout, full process-tree kill on cancel/timeout.
* **Agent Mode:** Headless `agy --input-format stream-json --output-format stream-json --print-timeout 5m` using local `agy` auth. Persists `conversation_id` in `~/.brogrammer/` for `--resume`.
  * **Safe Mode (default):** `--mode accept-edits` (optional `PreToolUse` hook later).
  * **Full-Auto Mode:** `--dangerously-skip-permissions --sandbox`.
* **Context Map:** `<project>/.brogrammer/context-map.json` generated on startup and updated via chained Git pre-commit hook. Used for mobile file autocomplete and new `agy` session context.

## Startup & Pairing (`brogrammer start`)
Commands: `brogrammer start`, `brogrammer start --background`, `brogrammer stop` (optional alias: `brocli`).

1. Verify `git` and authenticated `agy` on `PATH`.
2. Init `~/.brogrammer/` (config, `conversation_id` index) and `<project>/.brogrammer/` (`.pid`, port, `context-map.json`); install/chain Git pre-commit hook.
3. Generate 256-bit API key, detect outbound LAN IP (UDP probe; `--host` override) and port (default `8765`, auto-increment if busy).
4. Start FastAPI daemon and render pairing QR: `{"ip", "port", "key"}`.
5. Mobile scans QR on same Wi-Fi -> checks `/health` -> calls `POST /pair/verify` -> opens `/ws`.

## API & WebSocket Protocol
Auth: `Authorization: Bearer <api-key>` header on all REST/WS requests (never in URL query params).

### REST
* `GET /health` — LAN liveness check + `session_boot_id`.
* `POST /pair/verify` — Validates API key; returns project name, `session_boot_id`, active sessions.
* `GET /sessions` — Lists persisted `conversation_id` records.
* `GET /context-map` — Returns `context-map.json`.

### WebSocket (`ws://<ip>:<port>/ws`)
Every server frame includes `session_boot_id` and monotonic `seq` (last 500 frames buffered in memory). On reconnect: if `session_boot_id` matches, client sends `{"type": "resume_stream", "last_seq": <int>}`; otherwise resets state and reloads `GET /sessions`.

* **Client -> Server:**
  * `command` — `{ task_id, mode: "shell"|"agent", agent_mode: "safe"|"auto", text, conversation_id? }` (rejected if a task is already running)
  * `confirm_response` — `{ action_id, approved }`
  * `revert_changes` — `{ task_id }`
  * `cancel` — `{ task_id }`
  * `end_session` — `{}`
* **Server -> Client:**
  * `ack` — `{ seq, task_id, session_boot_id }`
  * `output_chunk` — `{ seq, task_id, stream: "stdout"|"stderr"|"agent", data }`
  * `confirm_request` — `{ seq, task_id, action_id, reason, expires_in_sec: 60 }`
  * `edit_summary` — `{ seq, task_id, conversation_id, files: [{ path, status }], summary }`
  * `revert_result` — `{ seq, task_id, reverted, message }`
  * `done` / `error` — `{ seq, task_id, exit_code | message }`
  * `session_ended` — `{ seq }`

## Guardrails & Safety
* **Mobile Validation:** `<= 500` char cap, editable preview before send. Shell Mode checks non-empty, balanced quotes, no empty pipes. Agent Mode strips control chars only.
* **Server Isolation:** All paths/commands scoped to project root. Local Wi-Fi only (`0` public ports; optional HMAC signing for shared Wi-Fi).
* **Destructive Shell Commands:** Pause `rm`, `del`, `rmdir`, `git push --force`, `git reset --hard`, `chmod`, `sudo`, `..`, and unsafe redirects/chains until approved on mobile (60s auto-expire).
* **Safe Revert:** Snapshot `git status --porcelain` before each `agy` turn so `revert_changes` only undoes files touched in that turn (warns if pre-dirty).
* **Remote Shutdown:** Mobile **End Session** modal -> sends `end_session` -> kills child processes and stops daemon while keeping `conversation_id` records.

## Performance Targets
* **Offline STT:** `0` cloud STT calls; `<= 3s` for up to `15s` audio. (Internet only needed on host for `agy` model API.)
* **Latency:** Path check `<= 10 ms`, LAN RTT `<= 100 ms`, WS ack `<= 200 ms`, shell stream start `<= 500 ms`.
* **Events & Lifecycle:** Edit summary / confirm push `<= 1s`; pairing / context-map / reconnect / shutdown `<= 2s`; `agy --resume` after restart `<= 3s`.

## Distribution
* **Python CLI:** `bro-cli/pyproject.toml` published to PyPI (`pip`/`pipx`/`uv tool install brogrammer`).
* **Standalone Binaries:** PyInstaller + GitHub Releases (`brogrammer.exe`, `brogrammer`).
* **Installers:** `scripts/install.ps1` (`%LOCALAPPDATA%\brogrammer\bin`) and `scripts/install.sh` (`~/.local/bin`) with `PATH` setup.
* **Mobile:** Android APK (`brogrammer-mobile.apk`) on GitHub Releases.

## Roadmap
1. **Protocol & CLI Scaffold (`shared/`, `bro-cli/`):** Capture real `agy` NDJSON output, define WS/REST schemas in `shared/schemas/`, scaffold `bro-cli/pyproject.toml`, implement `context-map.json` + Git hook chaining.
2. **Host Daemon (`bro-cli/`):** FastAPI REST + `/ws` with auth, 500-event replay, QR pairing, Shell Mode runner, Agent Mode (`agy` + `--resume` + `edit_summary` + scoped revert), guardrails, and `end_session` shutdown.
3. **Mobile Client (`bro-mobile/`):** Expo Dev Build with QR pairing, secure key storage, bundled Whisper STT, editable preview + validation, Safe/Auto toggle, session picker, live output, review/revert cards, confirmation & End Session modals.
4. **Testing:** Unit/integration tests (auth, path scoping, replay, timeout/cancel, `conversation_id` persistence, validation) + real Wi-Fi E2E latency and security checks.
5. **Release:** PyPI publish, PyInstaller GitHub Actions builds, `install.ps1`/`install.sh`, Android APK release, and `README.md` sync.


# TASK CHECKLIST

### Shared (`shared/`)
- [x] 1. Capture sample NDJSON output from `agy --input-format stream-json --output-format stream-json`
- [x] 2. Define REST and WebSocket message schemas in `shared/schemas/`

### Host CLI & Daemon (`bro-cli/`)
- [x] 3. Scaffold `bro-cli/pyproject.toml` with `brogrammer` (`start`, `start --background`, `stop`, `--host`)
- [x] 4. Add startup checks (`git`, `agy` on `PATH`) and init `~/.brogrammer/` + `<project>/.brogrammer/`
- [x] 5. Build `context-map.json` generator and non-destructive Git `pre-commit` hook chainer
- [x] 6. Add 256-bit API key generator, LAN IP probe, auto-port picker (`8765`), and terminal QR renderer
- [x] 7. Build FastAPI REST endpoints (`/health`, `/pair/verify`, `/sessions`, `/context-map`) with Bearer auth
- [x] 8. Build `/ws` endpoint with Bearer auth, `session_boot_id`, 500-event `seq` replay buffer, and single-task lock
- [x] 9. Build Shell Mode runner (OS shell, `stdin=DEVNULL`, scoped `cwd`, live stream, 30s timeout, process-tree kill)
- [x] 10. Build Agent Mode runner (`agy` stream-json, Safe/Auto modes, `conversation_id` persistence, `--resume`)
- [x] 11. Build pre-turn `git status` snapshot, `edit_summary` parser, and scoped `revert_changes` undo
- [x] 12. Build server guardrails (project-root path check, destructive command pause + 60s confirm flow)
- [x] 13. Build `cancel` and `end_session` clean daemon and child-process shutdown

### Mobile Client (`bro-mobile/`)
- [x] 14. Scaffold Expo Dev Build with cleartext LAN networking enabled
- [x] 15. Build QR scanner, `/health` + `/pair/verify` pairing flow, and secure API key storage
- [x] 16. Bundle `ggml-tiny.en-q5_1.bin` and wire `whisper.rn` + `@fugood/react-native-audio-pcm-stream` offline STT
- [x] 17. Build editable command preview (`<= 500` chars), keyboard fallback, and mode-aware validation
- [x] 18. Build `/ws` client with auto-reconnect (`resume_stream`), live output view, and Cancel button
- [x] 19. Build `Shell`/`Agent` toggle, `Safe`/`Full-Auto` toggle, and New/Past Chats session picker
- [x] 20. Build edit-summary cards with one-tap Revert, 60s confirmation modal, and End Session modal

### Testing & Release (`scripts/`, `.github/`)
- [ ] 21. Add unit/integration tests for auth, guardrails, replay, runners, persistence, and validation
- [ ] 22. Run phone-to-laptop Wi-Fi E2E tests (pairing, latency, Shell/Agent, resume, confirm, revert, shutdown)
- [ ] 23. Set up PyPI publish and GitHub Actions for PyInstaller binaries and Android APK
- [ ] 24. Create and test `scripts/install.ps1` and `scripts/install.sh`
- [ ] 25. Update `README.md` with install and usage steps

