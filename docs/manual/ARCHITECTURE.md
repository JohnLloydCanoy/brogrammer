# Brogrammer System Architecture

**Current Version:** `v0.4.0a`  
**Last Audited:** `2026-12-16`  
**Stack:** Python `>= 3.11` (FastAPI / Uvicorn / Typer / Pydantic / psutil) · React Native `0.88.1` (Expo `~58.1.1` / React `19.3.0` / `@expo/vector-icons` `^15.0.2` / `llama.rn` `^0.13.0` / `expo-speech-recognition` `^58.2.0` / `expo-network` `~58.0.6` / `expo-file-system` `~58.0.16` / `expo-speech` `~58.0.4` / `expo-keep-awake` `~58.0.4`) · JSON Schema Draft `2020-12`  
**Companion Docs:** [User Manual](./MANUAL.md) · [Update Plans](../update/TEMPLATE.md) · [Release Notes](../release/TEMPLATE.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Topology & Architectural Invariants

- **LAN-Only Transport:** Direct local Wi-Fi REST + WebSocket (`http://` / `ws://`); zero cloud relay or public ports.
- **Local On-Device AI Voice & Adaptive Android STT:** On-device GBNF-constrained 1B–1.5B `Q4_K_M` LLM (`llama.rn`) + Native OS Speech Recognizer (`expo-speech-recognition`) preferring `requiresOnDeviceRecognition: true` and automatically falling back to standard Android STT (`requiresOnDeviceRecognition: false`) on OEMs without on-device STT (opt-in **Require Offline Speech** toggle enforces strict offline STT); zero cloud LLM calls, zero API keys, and direct LAN HTTP/WS to `bro-cli`.
- **Single Active Execution:** `WsSessionManager` executes at most one command or Agent turn at a time per daemon.
- **Project-Scoped Safety:** Shell `cd`/guardrails constrain operations to `project_root`; Agent turns use pre/post Git snapshots for scoped rollback.

```mermaid
flowchart LR
    subgraph Mobile["bro-mobile (Android Expo / RN)"]
        QR["Home + ScanningScreen + PairConfirmModal"]
        Voice["Native Offline STT (expo-speech-recognition)"]
        LLM["Local LLM (llama.rn + GBNF)"]
        Actions["voiceAppActions + voiceAgentExecutor"]
        UI["ChatScreen + SettingsScreen + Modals"]
        TTS["EchoGuardedSpeaker + replyReadback"]
        Store["expo-file-system (Paths.document/local-llm) + expo-secure-store"]
        Net["api.ts + wsClient.ts"]
    end

    subgraph Host["bro-cli (FastAPI / Uvicorn)"]
        Auth["auth.py (Bearer Auth)"]
        Rest["REST Endpoints"]
        WsMgr["WsSessionManager"]
        Log["activity_log.py (Scrolling Stream)"]
        Guard["guardrails.py"]
        Shell["shell_runner.py"]
        Agent["agent_runner.py (agy + /plan)"]
        Revert["git_revert.py"]
        Ctx["context_map.py"]
        Disk["~/.brogrammer & .brogrammer"]
    end

    QR --> Net
    Voice --> LLM --> Actions --> UI
    UI --> TTS
    Store --> LLM
    Store --> UI
    Store --> Net
    Net -- "LAN HTTP + WS" --> Auth
    Auth --> Rest
    Auth --> WsMgr
    WsMgr --> Log
    WsMgr --> Guard --> Shell
    WsMgr --> Agent --> Revert
    Rest --> Disk
    Agent --> Disk
    Ctx --> Disk
```

---

## 2. Module Map

| Area | Path | Responsibility |
|---|---|---|
| **Host (`bro-cli`)** | [`bro-cli/src/bro_cli/cli.py`](../../bro-cli/src/bro_cli/cli.py) | Typer CLI (`start`, `stop`, `context-map`, `stats`, `mobile-logs`), `--verbose` flag, foreground/background launch |
| | [`bro-cli/src/bro_cli/monitor/mobile_logs.py`](../../bro-cli/src/bro_cli/monitor/mobile_logs.py) | `MobileLogMonitor` (`[MOBILE]` stream, secret redaction, bounded `500`-entry `.brogrammer/mobile-logs.jsonl`) & `read_mobile_logs()` |
| | [`bro-cli/src/bro_cli/services/activity_log.py`](../../bro-cli/src/bro_cli/services/activity_log.py) | Timestamped color-coded scrolling stream (`HOST`..`QUOTA`..`MOBILE`..`ERR`), token/secret redaction |
| | [`bro-cli/src/bro_cli/agy_info.py`](../../bro-cli/src/bro_cli/agy_info.py) | Async `agy models` (`300s` TTL cache + `refresh`) and `agy usage` parsers, `[QUOTA]` formatter |
| | [`bro-cli/src/bro_cli/daemon.py`](../../bro-cli/src/bro_cli/daemon.py) | PID helpers, detached child spawn, `psutil` process-tree termination |
| | [`bro-cli/src/bro_cli/checks.py`](../../bro-cli/src/bro_cli/checks.py) | Startup prerequisite checks (`git` fatal; `agy` + profile warning) |
| | [`bro-cli/src/bro_cli/pairing.py`](../../bro-cli/src/bro_cli/pairing.py) | Keygen, LAN IP detection, port probing, terminal QR rendering |
| | [`bro-cli/src/bro_cli/auth.py`](../../bro-cli/src/bro_cli/auth.py) | Bearer header parser + constant-time `secrets.compare_digest` |
| | [`bro-cli/src/bro_cli/server.py`](../../bro-cli/src/bro_cli/server.py) | FastAPI app factory, REST routes (`/pair/verify`, `/sessions`, `/models`, `/usage`, `/commands`, `/skills`, optional `?max_age_hours=`), `/ws` route, turn accounting & `[QUOTA]` logging |
| | [`bro-cli/src/bro_cli/skills.py`](../../bro-cli/src/bro_cli/skills.py) | Workspace/user/plugin `SKILL.md` + built-in headless `agy` slash-command discovery and atomic skill creation |
| | [`bro-cli/src/bro_cli/ws.py`](../../bro-cli/src/bro_cli/ws.py) | Strict Pydantic schemas (`500` Shell / `4,000` Agent + optional `model`/`effort`/`orchestrator`), `WsSessionManager`, `seq` replay |
| | [`bro-cli/src/bro_cli/shell_runner.py`](../../bro-cli/src/bro_cli/shell_runner.py) | OS shell runner, persistent `cwd`, stdout/stderr pumps, timeout & tree cancel |
| | [`bro-cli/src/bro_cli/agent_runner.py`](../../bro-cli/src/bro_cli/agent_runner.py) | Headless `agy` `stream-json` runner, `/plan` artifacts, `--model`/`--effort`/`--settings` switching & `--resume` |
| | [`bro-cli/src/bro_cli/guardrails.py`](../../bro-cli/src/bro_cli/guardrails.py) | Shell command classifier (`allow`/`confirm`/`block`) and `ConfirmationManager` |
| | [`bro-cli/src/bro_cli/git_revert.py`](../../bro-cli/src/bro_cli/git_revert.py) | Pre/post `git status` + SHA-256 diffing and scoped turn rollback |
| | [`bro-cli/src/bro_cli/context_map.py`](../../bro-cli/src/bro_cli/context_map.py) | Repo file indexer (`git ls-files` / `os.walk`) and Git `pre-commit` hook chainer |
| | [`bro-cli/src/bro_cli/state.py`](../../bro-cli/src/bro_cli/state.py) | Atomic persistence & `prune_expired_sessions` (`24h` default) for `~/.brogrammer/` (`sessions.json`, `usage-log.jsonl`) and `<project>/.brogrammer/` |
| **Mobile (`bro-mobile`)** | [`bro-mobile/App.tsx`](../../bro-mobile/App.tsx) | Root navigation (Booting → Home/Scanning → Paired Chat), lifted `useLocalModelManager` & unpair LLM unload |
| | [`bro-mobile/src/screens/`](../../bro-mobile/src/screens/) | `Home.tsx` (**Resources Download** `ActionMenu`), `ScanningScreen.tsx`, `ChatScreen.tsx`, `SettingsScreen.tsx` (**Resources Download** section + `Require Offline Speech`) |
| | [`bro-mobile/src/hooks/useLocalModelManager.ts`](../../bro-mobile/src/hooks/useLocalModelManager.ts) & [`useAppBoot.ts`](../../bro-mobile/src/hooks/useAppBoot.ts) | Shared 3-model download/swap + non-fatal speech-pack preparation (`preparing_speech`) + `AppState` background unload, pairing restore & settings boot |
| | [`bro-mobile/src/hooks/useBrogrammerSession.ts`](../../bro-mobile/src/hooks/useBrogrammerSession.ts) & [`sessionState.ts`](../../bro-mobile/src/services/sessionState.ts) | Feed state, chunk coalescing, session-scoped `plansByConversation` store (flushed on end), chat switch reset, live `models`/`usage`, revert/local disconnect |
| | [`bro-mobile/src/hooks/useVoiceAssistant.ts`](../../bro-mobile/src/hooks/useVoiceAssistant.ts), [`useVoiceRecorder.ts`](../../bro-mobile/src/hooks/useVoiceRecorder.ts), & [`voiceLifecycle.ts`](../../bro-mobile/src/services/voiceLifecycle.ts) | Native STT → `llama.rn` action/confirmation loop, `expo-keep-awake` wake lock, TTS & processing pause gates |
| | [`bro-mobile/src/constants/localModels.ts`](../../bro-mobile/src/constants/localModels.ts) & [`voiceAgentRules.ts`](../../bro-mobile/src/constants/voiceAgentRules.ts) | Curated 3-model `Q4_K_M` catalog + templates; 15-action catalog, static prompts, GBNF grammars, snapshot builder & confidence thresholds |
| | [`bro-mobile/src/services/localModelStorage.ts`](../../bro-mobile/src/services/localModelStorage.ts) & [`localLlm.ts`](../../bro-mobile/src/services/localLlm.ts) | `Paths.document/local-llm` single-model downloader, `+200 MiB` disk & cellular guards, OOM-safe GGUF/SHA-256 verify, atomic swap, lazy `llama.rn` wrapper (`n_ctx: 1536`, `q8_0` KV) |
| | [`bro-mobile/src/services/stt.ts`](../../bro-mobile/src/services/stt.ts), [`voiceFastRouter.ts`](../../bro-mobile/src/services/voiceFastRouter.ts), [`voiceAgentParser.ts`](../../bro-mobile/src/services/voiceAgentParser.ts), [`voiceAppActions.ts`](../../bro-mobile/src/services/voiceAppActions.ts), [`voiceAgentExecutor.ts`](../../bro-mobile/src/services/voiceAgentExecutor.ts), & [`voiceMicGate.ts`](../../bro-mobile/src/services/voiceMicGate.ts) | Adaptive Native OS Recognizer (prefers `requiresOnDeviceRecognition: true`, auto-falls back unless `requireOfflineSpeech` is enabled; `prepareOfflineEnglishSpeechPack()`, restart backoff & offline-pack check), deterministic `~1 ms` fast-path pre-router + `/plan` guardrail, strict GBNF JSON parser, centralized action registry, sequential executor & `0 ms` mic/banner gate |
| | [`bro-mobile/src/services/voiceSignals.ts`](../../bro-mobile/src/services/voiceSignals.ts), [`replyReadback.ts`](../../bro-mobile/src/services/replyReadback.ts), & [`speechCue.ts`](../../bro-mobile/src/services/speechCue.ts) | `12s` confirmation state (`applyConfirmationDecision`), calm mic pill tokens, local `llama.rn` + deterministic reply readback, echo-guarded `expo-speech` playback |
| | [`bro-mobile/src/services/models.ts`](../../bro-mobile/src/services/models.ts), [`sessions.ts`](../../bro-mobile/src/services/sessions.ts), & [`settings.ts`](../../bro-mobile/src/services/settings.ts) | Model family grouping, Orchestrator pickers, quota formatting, local `24h` retention filtering, clean 5-field `AppSettings` (`autoListen: false`, `requireOfflineSpeech: false` defaults) |
| | [`bro-mobile/src/services/pairingFlow.ts`](../../bro-mobile/src/services/pairingFlow.ts), [`qrScanner.ts`](../../bro-mobile/src/services/qrScanner.ts), [`planMarkdown.ts`](../../bro-mobile/src/services/planMarkdown.ts), [`planDrawerHelpers.ts`](../../bro-mobile/src/services/planDrawerHelpers.ts), [`fileTree.ts`](../../bro-mobile/src/services/fileTree.ts), [`slashCommands.ts`](../../bro-mobile/src/services/slashCommands.ts) | QR pairing confirm, square viewfinder alignment & Scan gating, Markdown/table/`[tool]` parser, Plans drawer status/mode helpers, searchable file tree & `@path` mentions, slash-command filtering & skill creation validation |
| | [`bro-mobile/src/services/feedHelpers.ts`](../../bro-mobile/src/services/feedHelpers.ts), [`composerHelpers.ts`](../../bro-mobile/src/services/composerHelpers.ts), [`reviewHelpers.ts`](../../bro-mobile/src/services/reviewHelpers.ts), [`layout.ts`](../../bro-mobile/src/services/layout.ts) | Feed tool-pill/scroll/`Thinking... Ns`/read-aloud helpers, unified mic & safe send helpers, edit-summary suppression, keyboard-safe layout |
| | [`bro-mobile/src/hooks/useKeyboardVisible.ts`](../../bro-mobile/src/hooks/useKeyboardVisible.ts) & [`validation.ts`](../../bro-mobile/src/services/validation.ts) | Android soft-keyboard listener & mode-aware limits (`500` Shell / `4,000` Agent) |
| | [`bro-mobile/src/services/api.ts`](../../bro-mobile/src/services/api.ts), [`wsClient.ts`](../../bro-mobile/src/services/wsClient.ts), & [`clientLogger.ts`](../../bro-mobile/src/services/clientLogger.ts) | QR validation, host probing, REST client, WS client with reconnect/`resume_stream`, and 20-entry buffered `ClientLogReporter` + global JS error/rejection hook |
| | [`bro-mobile/src/services/storage.ts`](../../bro-mobile/src/services/storage.ts) | Android Keystore-backed pairing persistence (`expo-secure-store`) |
| | [`bro-mobile/src/components/ui/`](../../bro-mobile/src/components/ui/) | Official `#0B132B` / `#1C2541` / `#3A506B` / `#5BC0BE` palette `tokens.ts`, `ActionMenu`, `AppErrorBoundary`, `Button`, `FailureModal`, `ModalSheet`, `SearchInput` |
| | [`bro-mobile/src/components/`](../../bro-mobile/src/components/) | `chat/` (`CommandComposer`, `OutputStreamView`, `SessionHeader`, `ModeToolbar`, `MarkdownBlocks`, `PlanCard`, `EditSummaryCard`) & `modals/` (`PairConfirmModal`, `ModelPickerModal`, `PlanDrawerModal`, `FileTreeModal`, `SessionPickerModal`, `SlashCommandsModal`, `ConfirmActionModal`, `EndSessionModal`) |
| **Shared & Ops** | [`shared/schemas/`](../../shared/schemas/) | JSON Schema Draft `2020-12` (`rest`, `ws-client`, `ws-server`) & fixtures |
| | [`shared/documentation/agy-stream-json-spec.md`](../../shared/documentation/agy-stream-json-spec.md) | Headless `agy` NDJSON wire contract |
| | [`scripts/`](../../scripts/) & [`.github/workflows/`](../../.github/workflows/) | `install.ps1`, `install.sh`, `e2e_lan_verify.py`, `ci.yml`, `release.yml` |

---

## 3. Host Daemon Internals (`bro-cli`)

### 3.1 Startup, Discovery & Lifecycle
- **Checks (`checks.py:21-51`, `cli.py:131-143`):** Exits `1` if `git` is missing; warns if `agy` or `~/.gemini/antigravity-cli/installation_id` is absent. Initializes state dirs, builds `context-map.json`, chains `.git/hooks/pre-commit`, and rejects duplicate daemons via `daemon.pid` + `psutil.pid_exists()` (excluding `STATUS_ZOMBIE`).
- **Network binding (`pairing.py`, `cli.py`):** Binds to `--host` if set, else `"0.0.0.0"`. `select_best_lan_ips()` uses `psutil.net_if_addrs()` / `net_if_stats()` + the UDP `("8.8.8.8", 80)` probe to rank active physical RFC1918 LAN IPs ahead of virtual adapters (`vEthernet`, `WSL`, `Docker`, `Tailscale`, etc.) and embeds up to 4 fallback IPs in `PairingQR.ips`. Probes ports starting at `--port` (`SO_EXCLUSIVEADDRUSE` on Windows), and `check_windows_firewall_hint()` inspects Windows Firewall inbound rules read-only on startup.
- **Persistent Host Key, `--background` & Live Activity Log (`cli.py`, `state.py`, `activity_log.py`, `daemon.py`, `server.py`):** `load_or_create_host_key()` persists a 256-bit Bearer key (`secrets.token_hex(32)`) in `~/.brogrammer/host-key` (`0600` on POSIX; rotated via `--new-key`), so paired phones reconnect automatically across restarts without re-scanning. Writes `runtime.json` before `daemon.pid`, suppresses raw Uvicorn access/info logs by default (`access_log=verbose`, `log_level="debug" if verbose else "warning"`), and renders QR JSON `{"ip","ips"?,"port","key"}`. `ActivityLog` writes timestamped, color-coded single-line events (`[HH:MM:SS] [TAG] message` for `HOST`, `PAIR`, `WS`, `SESS`, `IN`, `RUN`, `GUARD`, `OUT`, `QUOTA`, `ERR`) directly to the scrolling console stream, including active `model/effort`, turn duration, files changed, and best-effort post-turn `[QUOTA]` snapshots after Agent turns. Passing `--verbose` (`-v`) reveals Uvicorn/debug output, and `redact_secrets()` + `SecretRedactingFilter` mask pairing tokens, Bearer/auth headers, query secrets, provider keys, and 64-hex secrets from all log lines and `usage-log.jsonl` previews. `brogrammer stats` (`--days`, `--recent`) renders Today and 7-day usage rollups plus recent turns from `~/.brogrammer/usage-log.jsonl`. In `-b` mode, passes `BROGRAMMER_API_KEY` + `BROGRAMMER_DAEMON_CHILD=1` to a detached child logging to `.brogrammer/daemon.log`, polling for `daemon.pid` up to `5.0s`.
- **Shutdown:** Remote `end_session` cancels active tasks (`2.0s` grace), emits `session_ended`, kills active runner trees, sets `server.should_exit = True`, closes WS (`1000`), and deletes `daemon.pid`/`runtime.json`. Local `brogrammer stop` runs `terminate_process_tree(pid, timeout=5.0)` — graceful `SIGTERM` on POSIX, hard Win32 `TerminateProcess` on Windows.

### 3.2 REST API & Authentication
All HTTP routes and `/ws` require `Authorization: Bearer <64-hex-key>` verified with `secrets.compare_digest` (`auth.py:6-19`). Failures return HTTP `401` or pre-accept WS close `1008`. No TLS or CORS middleware is enabled.

| Endpoint | Method | Response Fields | Notes |
|---|---|---|---|
| `/health` | `GET` | `status: "ok"`, `session_boot_id` (UUID4) | Used by mobile reconnect to detect restarts |
| `/pair/verify` | `POST` | `project_name`, `session_boot_id`, `sessions[]` | Pairing handshake & pruned initial session list (optional `?max_age_hours=`, default `24.0`, `0` = off) |
| `/sessions` | `GET` | `sessions[]` | Reads project slice of `~/.brogrammer/sessions.json` after `prune_expired_sessions` (`?max_age_hours=`) |
| `/context-map` | `GET` | `project_root`, `generated_at`, `files[]` | Reads `.brogrammer/context-map.json` (generates if missing) |
| `/models` | `GET` | `fetched_at`, `models[]` (`id`, `display_name`) | Async `agy models` (`300s` TTL cache; `?refresh=true` bypasses cache; `8.0s` timeout; HTTP `503` on `AgyInfoError`) |
| `/usage` | `GET` | `fetched_at`, `buckets[]` (`group`, `five_hour`, `weekly`, nullable `reset_at`) | Async `agy usage` (`reset_at` null when `100%` Full; `8.0s` timeout; HTTP `503` on `AgyInfoError`) |
| `/commands` | `GET` | `fetched_at`, `commands[]` (`SlashCommandItem`) | Discovers workspace, global user, enabled plugin skills (`SKILL.md`), and headless-compatible `agy` commands |
| `/skills` | `POST` | `command` (`SlashCommandItem`), `path` | Atomically creates `SKILL.md` (`workspace` `.agents/skills/` or `user` `~/.gemini/config/skills/`) and drops idle `agy` proc |

### 3.3 WebSocket Manager, Execution & Safety
- **Session Manager (`ws.py`, `server.py`):** Validates inbound JSON with strict Pydantic (`extra="forbid"`), enforcing mode-aware length caps via `@model_validator` (`SHELL_MAX_CHARS = 500` for Shell Mode; `AGENT_MAX_CHARS = 4000` for Agent Mode) and optional `model` (`1..128`), `effort`, and `orchestrator` (`planner`/`executor`, non-empty) fields on `CommandMessage`. Clears `_active_task_id` immediately upon terminal frame (`done`/`error`) emission, while `_default_dispatch` holds the terminal frame until turn accounting (`usage-log.jsonl`) and post-turn `[QUOTA]` logging finish to prevent sequential-turn races. Outbound `emit()` acquires `_send_lock`, increments `_seq`, stamps `"seq"`, appends to `deque(maxlen=500)`, logs summaries via `ActivityLog`, and sends to `_socket`. `resume_stream(last_seq)` replays frames with `seq > last_seq`. Overlapping `command` frames receive `error: "task already running"`.
- **Shell Runner (`shell_runner.py:1-174`):** Runs `powershell.exe -NoProfile -NonInteractive -Command <wrapped>` (with `$?`/`$LASTEXITCODE` guard) on Windows or `/bin/bash -c` (`/bin/sh -c` fallback) on POSIX. Intercepts standalone `cd`/`set-location`/`sl`/`chdir` to maintain `self.cwd` inside `project_root`. Subprocesses run with `stdin=DEVNULL`, `4096`-byte `stdout`/`stderr` reads, and process-tree kill on timeout/cancel.
- **Agent Runner (`agent_runner.py`):** Invokes `agy --input-format stream-json --output-format stream-json --print-timeout 5m` with `--mode accept-edits` (`safe`) or `--dangerously-skip-permissions --sandbox` (`auto`), plus `--model <id>`, non-redundant `--effort <effort>` (omitted when encoded in `model`), session-only `--settings '{"orchestrator":{...}}'` when Planner/Executor overrides are set, and `--resume <conversation_id>` when continuing a chat. Reuses the live `agy` process only when `(agent_mode, model, effort, planner, executor)` and `conversation_id` all match; otherwise respawns with `--resume <conversation_id>`. On turn 1 of a new chat, injects up to 100 paths from `context-map.json` (keeping any leading `/command` or skill trigger first and appending `[Project files]` after so slash command dispatch stays intact). Maps `init` → `upsert_session()`, `step_update` → `output_chunk`, `result` → `TurnChangeTracker.finish_turn` → `edit_summary`. For planning turns (`/plan`, `/planning`, `/gardener-plan`), `_resolve_plan_document()` scans `~/.gemini/antigravity-cli/brain/<conversation_id>/` for in-turn modified `*.md` artifacts (ignoring `walkthrough.md`, preferring `implementation_plan.md`) and falls back to `turn_result.response`, attaching it as optional `plan_document` on `done`.
- **Shell Guardrails (`guardrails.py:1-176`):** Applied to Shell Mode only in order: (1) control chars → `block`, (2) external absolute paths outside `project_root` → `block`, (3) destructive `git` flags (`push --force/-f/--force-with-lease`, `reset --hard`, `clean -*f`) → `confirm`, (4) destructive verbs (`rm`, `del`, `rmdir`, `rd`, `ri`, `remove-item`, `erase`, `chmod`, `chown`, `sudo`, `su`) after start or `;`/`&&`/`||`/`|` → `confirm`, (5) operators (`>>`, `>`, `&&`, `||`, `;`, `$(`, `` ` ``) → `confirm`, (6) `..` traversal → `block` for escaping `cd`, `confirm` otherwise. `ConfirmationManager` awaits `confirm_response` via an `asyncio.Future`.
- **Scoped Git Revert (`git_revert.py:1-231`):** Snapshots `git status --porcelain=v1 -uall -z` + full-file SHA-256 pre/post Agent turn (`15s` git timeout). Rollback restores only files clean pre-turn (`git restore --staged --worktree --source=HEAD` for tracked edits; `git reset -q HEAD` + `unlink()` for newly added files) and skips pre-dirty files with `pre_dirty_warning`.
- **Context Map & Hook (`context_map.py:1-121`):** Indexes files via `git ls-files --cached --others --exclude-standard -z` (`10s` timeout) or `os.walk` fallback, and appends `# >>> brogrammer context-map >>>` block to `.git/hooks/pre-commit`.

### 3.4 On-Disk State Schemas
- **Global (`$BROGRAMMER_HOME` or `~/.brogrammer/`):** `host-key` (persistent 256-bit Bearer key rotated via `--new-key`), `config.json` (`{ version: 1, default_port: 8765 }`, currently unread), `sessions.json` (`{ projects: { "<root>": [{ conversation_id, created_at, updated_at, last_prompt? }] } }`), and `usage-log.jsonl` (append-only per-turn JSONL records with `timestamp`, `project`, `project_root`, `mode`, `agent_mode`, `model`, `effort`, `orchestrator`, `conversation_id`, `duration_ms`, `status`, `exit_code`, `files_changed`, and `<= 100`-char `redact_secrets()`-scrubbed `prompt_preview`).
- **Per-Project (`<project>/.brogrammer/`):** `daemon.pid` (int), `runtime.json` (`{ host, port, pid, started_at }`), `daemon.log` (append-only `-b` log), `context-map.json` (`{ project_root, generated_at, files[] }`), `mobile-logs.jsonl` (bounded `500`-entry redacted mobile diagnostics).

---

## 4. Mobile Client Internals (`bro-mobile`)

### 4.1 App States, Minimalist Workspace, Home Model Picker, Unified `≡` Drawer & Typing-First Degradation
- **Screens & Minimalist Header ([`App.tsx`](../../bro-mobile/App.tsx), [`Home.tsx`](../../bro-mobile/src/screens/Home.tsx), [`ScanningScreen.tsx`](../../bro-mobile/src/screens/ScanningScreen.tsx), [`ChatScreen.tsx`](../../bro-mobile/src/screens/ChatScreen.tsx)):** Conditional rendering moves through **Booting** (`loadPairing` + `POST /pair/verify`) → **Unpaired** (`Home` with `SCAN`, Download icon + `ActionMenu` `placement="bottom-right"` 3-model picker, and `Settings`, leading into `ScanningScreen`) → **Paired** (`ChatScreen`, defaulting to **Agent Mode** via `mode = "agent"` and `createVoiceState("agent")`). In `ScanningScreen`, auto-scanning is disabled: aligning a valid Brogrammer QR inside the centered camera square turns the border green (`#22C55E`) and enables **Scan**, which probes the host and opens `PairConfirmModal` (`"Pair with this Device and Project"`). The workspace top bar contains three clean controls: **`≡` (Menu/Settings drawer)** left, a centered **`[Model & Effort ▾]`** dropdown pill (`ModelPickerModal`) or non-tappable **`Shell Mode`** label center, and **`+` (New Chat)** right, with a borderless floating **`<project> ▾`** label centered underneath to open `FileTreeModal`. `ModeToolbar` retains only compact `Shell | Agent` and `Safe | Full-Auto` toggles.
- **Typing-First Degradation (`voiceMicGate.ts`, `CommandComposer.tsx`, `useVoiceAssistant.ts`):** Pairing, manual typing, and modal navigation work immediately with `~0 MB` LLM RAM before any model is downloaded (and in Expo Go). Physical tap controls (**Mic**, **Stop**, **Confirm Send**, **Confirm End**, **Cancel**) respond at `0 ms`, bypassing the LLM. `resolveMicTapDecision()` handles Mic taps in strict order: pending confirm/pause → Expo Go native-module check (`OFFLINE_STT_UNAVAILABLE_MESSAGE` / `LOCAL_LLM_UNAVAILABLE_MESSAGE`) → missing Android offline English speech pack → active download notice → no model downloaded (opens **Settings → Local AI Model**) → `ensureRuntimeLoaded()` + start/resume STT.
- **Disconnect Locally & Conversation Retention ([`useBrogrammerSession.ts`](../../bro-mobile/src/hooks/useBrogrammerSession.ts), [`EndSessionModal.tsx`](../../bro-mobile/src/components/modals/EndSessionModal.tsx), [`state.py`](../../bro-cli/src/bro_cli/state.py), [`sessions.ts`](../../bro-mobile/src/services/sessions.ts)):** Both `EndSessionModal` (inside `≡`) and the workspace reconnect banner expose **Disconnect Locally**, tearing down mic/TTS/wake-lock/plan store, unloading the local LLM (`localModels.unloadRuntime()`), and clearing pairing storage (preserving Settings and downloaded GGUF). Both `bro-cli` (`prune_expired_sessions` with atomic `os.replace`) and `bro-mobile` prune conversations whose `updated_at` exceeds `conversationRetentionHours` (`24h` default, `0` = off, whole hours `1..8760`), without touching `agy` internal files.
- **Unified `≡` Drawer & Resources Download ([`settings.ts`](../../bro-mobile/src/services/settings.ts), [`SettingsScreen.tsx`](../../bro-mobile/src/screens/SettingsScreen.tsx)):** `SettingsScreen` acts as the unified `≡` drawer: when paired, it shows **Host IP/Port + Connection Status**, **Speaker On / Muted** toggle, live **5h & Weekly Quota** bars + reset timestamps (`ModelPickerModal` still sets session-scoped `Host Default`/Orchestrator choices), **Active Chat & Switcher** (`SessionPickerModal`), and **End Session** alongside **Resources Download** management (3 curated `Q4_K_M` models with tags, sizes, cellular warning, cancel/retry, non-fatal speech-pack preparation, and switch/delete) and persistent 5-field `AppSettings` (`displayName`, `autoListen: false`, `spokenReadback: true`, `requireOfflineSpeech: false`, `conversationRetentionHours`), hiding paired-only sections when opened from `Home`.
- **Gemini-Style Feed, Markdown Blocks, Tools Pill & Empty Edit Suppression ([`OutputStreamView.tsx`](../../bro-mobile/src/components/OutputStreamView.tsx), [`MarkdownBlocks.tsx`](../../bro-mobile/src/components/MarkdownBlocks.tsx), [`feedHelpers.ts`](../../bro-mobile/src/services/feedHelpers.ts), [`EditSummaryCard.tsx`](../../bro-mobile/src/components/EditSummaryCard.tsx)):** Starting `+ New Chat` or switching chats clears visible entries back to `Ask away, <DisplayName>!`. Consecutive same-stream `output_chunk` deltas coalesce smoothly (`sessionState.ts`). User prompts render in right-aligned rounded bubbles (`Reuse` + `Retry` on errors); Agent replies render left-aligned proportional Markdown (`h1`–`h6`, GFM tables, lists, callouts, `file:///` stripping, native `selectable` text without Copy buttons), separating `[tool]` calls into a collapsible 10–20 word `"Using tools..."` pill above the reply, showing a pulsing `Thinking... Ns` timer while running, suppressing `Exited with code 0` on normal Agent turns, rendering voice `"Change Model"` menus (`localSystem`) as centered collapsible dropdown cards, providing smart sticky auto-scroll + floating `↓` jump pill, toggling instant `Read Aloud ↔ Stop`, and suppressing `EditSummaryCard` when `summary.files.length === 0`.
- **Session-Scoped Plans Drawer & `PlanCard` ([`PlanDrawerModal.tsx`](../../bro-mobile/src/components/PlanDrawerModal.tsx), [`PlanCard.tsx`](../../bro-mobile/src/components/PlanCard.tsx), [`planDrawerHelpers.ts`](../../bro-mobile/src/services/planDrawerHelpers.ts)):** Completed `/plan` entries store `ConversationPlanRecord` entries keyed by `conversation_id` across chat switches and flush completely on session end (`endSession`, `disconnectLocally`, `session_ended`). Both inline `PlanCard` readers and `PlanDrawerModal` (opened via the icon-only `+` button inside the pill composer in Agent Mode) include a header **`Preview` ↔ `Raw MD`** capsule toggle; empty conversations offer **`Start a /plan`** (closes modal, sets `/plan `, focuses input), while populated chats open on the newest plan with revision tabs, status badges (`Pending`, `Approved`, `Changes Requested`, `Disregarded`), **Approve**, **Change**, and **Disregard**.
- **Project File Structure Modal ([`FileTreeModal.tsx`](../../bro-mobile/src/components/FileTreeModal.tsx), [`fileTree.ts`](../../bro-mobile/src/services/fileTree.ts)):** Opened from `<project> ▾` or the composer's folder icon button; builds an expandable, searchable tree from `session.contextFiles` (`/context-map`) with single/multi-select checkboxes and **`Add to prompt`**, **`Explain`**, and **`Check`** actions (`@path` in Agent Mode, bare paths in Shell Mode).
- **Keyboard Safety ([`layout.ts`](../../bro-mobile/src/services/layout.ts)):** `app.json` configures `softwareKeyboardLayoutMode: "resize"`, paired with `KeyboardAvoidingView` (`behavior="padding"`) and `useKeyboardVisible` across modals, composer, and `QrScannerScreen`.

### 4.2 Strictly Offline Native STT, GBNF-Constrained `llama.rn` Controller, Tiered Safety & Local Readback

```mermaid
flowchart LR
    STT["Native OS Offline STT\n(requiresOnDeviceRecognition: true)"]
    Gate["Confidence Gate + muteEpoch\n(>= 0.50; TTS & LLM pause)"]
    Snap["Live-State Snapshot\n(800c draft, <= 12 files)"]
    LLM["llama.rn (n_ctx 1536, q8_0 KV)\n+ GBNF Grammars"]
    Bridge["voiceAppActions + voiceAgentExecutor\n(15 Actions, no_op silent, >= 0.70 send)"]
    Confirm["12s Tiered Confirmation\n(approve | cancel | edit | no_op)"]
    TTS["replyReadback + EchoGuardedSpeaker\n(expo-speech + 600ms/200ms guard)"]

    STT --> Gate --> Snap --> LLM --> Bridge --> Confirm
    Bridge --> TTS
    Confirm --> TTS
```

- **Adaptive Native OS Recognizer (`stt.ts`, `voiceLifecycle.ts`, `useVoiceRecorder.ts`):** Uses `expo-speech-recognition` loaded lazily (`requireOptionalNativeModule("ExpoSpeechRecognition")`) with `continuous: false`, `interimResults: true`, and `addsPunctuation: true` in a managed restart loop (`250 ms` normal restart; exponential `[500, 1000, 2000, 4000] ms` transient backoff halting after `5` consecutive errors). By default (`requireOfflineSpeech: false`), prefers `requiresOnDeviceRecognition: true` and falls back cleanly (pre-flight or once on runtime `"language-not-supported"` / `"service-not-allowed"`, guarded by `attemptedStandardFallback`) to `requiresOnDeviceRecognition: false` with a `4s` notice (`STANDARD_STT_FALLBACK_NOTICE`). When `requireOfflineSpeech: true`, missing/unsupported on-device packs halt and surface `resolveComposerBanner()` feedback (`offlinePackStatus` + `triggerOfflineSpeechPackInstall()` or Settings). `prepareOfflineEnglishSpeechPack()` runs non-fatally at the end of **Resources Download**. Separate `mutedForTts` and `pausedForProcessing` flags + monotonic `muteEpoch` abort recognition during TTS playback and `llama.rn` inference and discard stale events, while `VoiceSessionController` manages `expo-keep-awake` (`VOICE_KEEP_AWAKE_TAG`).
- **Confidence Gating & Compact Snapshot (`voiceAgentRules.ts`, `voiceAgentParser.ts`):** Drops final transcripts with `0 <= confidence < 0.50` (`MIN_STT_CONFIDENCE`) before invoking `llama.rn`, passing through `-1` when an OS engine omits confidence scores. `buildVoiceLiveStateSnapshot()` bounds drafts to `800` chars (`draftTruncated`) and selects up to `12` context files matched against both transcript and draft tokens, keeping `VOICE_AGENT_SYSTEM_PROMPT` / `VOICE_CONFIRMATION_SYSTEM_PROMPT` 100% static for KV-cache prefix reuse.
- **Deterministic Fast-Path Pre-Router & Lazy `llama.rn` + GBNF Grammars (`voiceFastRouter.ts`, `localLlm.ts`, `localModels.ts`):** `tryFastRouteVoiceActions()` and `tryFastRouteConfirmation()` resolve exact control commands, confirmation replies, spoken `slash <command>` triggers, and Agent Mode prompts (replace by default; append on `also`/`plus`) in `~1 ms` without invoking `llama.rn`, reserving `LocalLlmEngine` for Shell Mode command translation, explicit draft polishing, multi-action chains, or 1-word noise filtering (with `sanitizeLlmVoiceActions()` stripping hallucinated `/plan` prefixes). `LocalLlmEngine` checks `TurboModuleRegistry.get("RNLlama") ?? NativeModules.RNLlama` for Expo Go safety, stays unloaded (`~0 MB` RAM) until needed (`ensureRuntimeLoaded`), initializes with `n_ctx: 1536`, `cache_type_k: "q8_0"`, `cache_type_v: "q8_0"`, `n_gpu_layers: 0`, `use_mlock: false`, serializes completions, and unloads cleanly on model switch, delete, `AppState` background/inactive, or unpair. Two portable `llama.cpp` GBNF grammars (`VOICE_ACTION_ARRAY_GBNF` capped at `1..5` actions; `VOICE_CONFIRMATION_GBNF`) constrain output, parsed strictly by `voiceAgentParser.ts`.
- **Centralized Action Bridge, Sequential Executor & 12s Confirmation (`voiceAppActions.ts`, `voiceAgentExecutor.ts`, `voiceSignals.ts`):** `ChatScreen.tsx` registers all 15 voice-callable callbacks once via `createVoiceAppActions()` (mapping `"fileTree"` ↔ `"files"`, `"endSession"` ↔ `"end_session"`). `executeVoiceActions()` runs actions sequentially, ignores `"no_op"` silently, guards `send_message` against empty drafts, running tasks, and `0 <= confidence < 0.70` (`MIN_SEND_CONFIDENCE`), and halts on `send_message` / `end_session` for explicit confirmation via tap (`0 ms`) or `inferConfirmation` (`approve`, `cancel`, `edit` returning to listening with draft intact, `no_op`) with a `12.0s` timeout (`CONFIRM_TIMEOUT_MS`). Destructive host/git actions (`git_revert`, plan approval) remain tap-only.
- **Composer Banner & Local Reply Readback (`CommandComposer.tsx`, `replyReadback.ts`, `speechCue.ts`):** `CommandComposer` renders `resolveComposerBanner()` (`validationError` > `offlinePackMissing` > `modelLoadError` > `voiceError` > pending confirm `Cancel` > `4.0s` auto-clearing `voiceNotice`). When **Spoken Reply Readback** is enabled and a CLI task completes, `speakCompletedEntry()` summarizes via `llama.rn` if already loaded (`"ready"`) or falls back to `buildDirectReadAloudText(entry, 320)`; manual **Read Aloud** speaks up to `1200` chars immediately via `EchoGuardedSpeaker` (`600 ms` tail guard, `200 ms` on interrupt).

### 4.3 Networking, Persistent Model Storage & Android Build
- **REST & WS (`api.ts`, `wsClient.ts`):** `AbortController` timeouts (`5s` `/health` & `/pair/verify` with 1 transient retry + automatic failover across `PairingQR.ips[]`, `10s` `/models` & `/usage`, `3s` others), RN 3-arg `WebSocket` with Bearer header, reconnect backoff (`500 ms → 1000 ms → 2000 ms`) that halts immediately on `401 unauthorized` (`onUnauthorized`) and triggers `reconnectNow()` on `AppState` `"active"` resume. Reconnect checks `/health` `session_boot_id` to choose `resume_stream(last_seq)` (deduping `seq <= lastSeq`) vs `onDaemonRestarted` reset.
- **Persistent Single-Model Storage, Atomic Swap & Build (`localModels.ts`, `localModelStorage.ts`, `useLocalModelManager.ts`, `storage.ts`, `settings.ts`, `app.json`):** `expo-secure-store` encrypts pairing credentials (`PairingQR`) and clean 4-field `AppSettings` (`brogrammer_user_settings`, defaulting `autoListen: false`). Downloaded `Q4_K_M` GGUF weights (`LFM2.5-1.2B-Instruct` `731 MB` default, `Qwen2.5-1.5B-Instruct` `1.12 GB`, `Llama-3.2-1B-Instruct` `808 MB`) live in `Paths.document/local-llm` (never `Paths.cache`) so they persist across APK updates. `downloadAndSwapLocalModel()` checks `Paths.availableDiskSpace >= sizeBytes + 200 MiB`, enforces `expo-network` cellular confirmation, downloads to `.tmp`, verifies exact byte size + `GGUF` magic header + streaming SHA-256 without loading into JS RAM, and unloads/deletes the previous model only after verification succeeds. `app.json` configures `llama.rn` and `expo-speech-recognition` plugins, deduplicated Android permissions, `softwareKeyboardLayoutMode: "resize"`, and `usesCleartextTraffic: true`.

---

## 5. Wire Protocol & System Limits

JSON Schema Draft `2020-12` contracts live in [`shared/schemas/`](../../shared/schemas/) (`rest.schema.json`, `ws-client.schema.json`, `ws-server.schema.json`; all enforce `"additionalProperties": false`).

```mermaid
sequenceDiagram
    participant M as bro-mobile
    participant H as bro-cli
    participant E as Shell / agy

    M->>H: GET /health + POST /pair/verify (Bearer)
    H-->>M: 200 OK (project_name, session_boot_id, sessions[])
    M->>H: WS /ws (Authorization: Bearer)
    M->>H: command (task_id, mode, agent_mode, text, conversation_id?, model?, effort?, orchestrator?)
    H-->>M: ack (seq, task_id, session_boot_id)
    alt Shell destructive match
        H-->>M: confirm_request (seq, action_id, reason, expires_in_sec)
        M->>H: confirm_response (action_id, approved)
    end
    H->>E: Spawn shell or send NDJSON turn
    loop Stream
        E-->>H: stdout / stderr / step_update
        H-->>M: output_chunk (seq, task_id, stream, data)
    end
    opt Agent turn succeeded
        H-->>M: edit_summary (seq, task_id, conversation_id, files[], summary)
    end
    H-->>M: done (seq, task_id, exit_code, plan_document?)
    opt Reconnect
        M->>H: GET /health -> WS /ws + resume_stream (last_seq)
        H-->>M: Replayed frames (seq > last_seq)
    end
    opt Remote shutdown
        M->>H: end_session
        H-->>M: session_ended (seq) + WS Close 1000
    end
```

- **WS Client → Server (7):** `command`, `confirm_response`, `revert_changes`, `cancel`, `end_session`, `resume_stream`, `client_log`.
- **WS Server → Client (8, all carry monotonic `seq >= 1`):** `ack` (only frame carrying `session_boot_id`), `output_chunk` (`stdout`|`stderr`|`agent`), `confirm_request`, `edit_summary`, `revert_result`, `done` (optional `plan_document` string for `/plan` turns), `error` (free-text, no error code), `session_ended`.

### Authoritative Limits & Defaults (`v0.4.0a`)

| Limit / Constant | Value | Enforced At |
|---|---|---|
| Default port / auto-increment range | `8765` / `+99` (`8765..8864`) | `pairing.py`, `ws` probe |
| Shell Mode command max length | `500` chars | `ws.py:17, 35`, `validation.ts:3` |
| Agent Mode prompt max length | `4,000` chars | `ws-client.schema.json:23`, `ws.py:18`, `validation.ts:4` |
| Concurrent active tasks | `1` per daemon | `ws.py`, `useBrogrammerSession.ts` |
| WS replay buffer capacity | `500` frames (in-memory FIFO) | `ws.py:16` |
| Shell command timeout | `30.0s` | `shell_runner.py:12` |
| Destructive confirmation TTL | `60.0s` | `guardrails.py:15` |
| Agent turn timeout / NDJSON line cap | `5m` (`agy` flag) / `1 MiB` | `agent_runner.py:21, 23` |
| Agent context files injected / revert history | `100` files / `50` turns (in-memory) | `agent_runner.py:22`, `git_revert.py:10` |
| Edit summary text cap | `240` chars | `git_revert.py:96` |
| STT confidence gate / `send_message` gate | `0.50` / `0.70` (`-1` pass-through) | `voiceAgentRules.ts:6-7` |
| STT restart delay / transient backoff / max errors | `250 ms` / `500..4000 ms` / `5` | `stt.ts:15-17` |
| Voice action cap / snapshot draft & file cap | `5` actions / `800` chars / `12` files | `voiceAgentRules.ts:3-5` |
| Local LLM context / KV cache / GPU layers | `1536` / `q8_0` / `0` (CPU NEON) | `localLlm.ts:25-27` |
| Model free-space headroom | `200 MiB` (+ model size) | `localModelStorage.ts:10` |
| Voice confirmation TTL / TTS tail guard | `12.0s` / `600 ms` (`200 ms` interrupt) | `voiceSignals.ts:6`, `speechCue.ts:3-4` |
| Composer action banner auto-clear | `4.0s` (normal flow only) | `voiceMicGate.ts:4` |
| `agy` info subprocess timeout / `/models` TTL / mobile timeout | `8.0s` / `300s` / `10.0s` | `agy_info.py:13-14`, `api.ts` |
| `usage-log.jsonl` redacted prompt preview cap | `100` chars | `state.py:18` |
| Conversation auto-delete retention / `autoListen` / `requireOfflineSpeech` defaults | `24h` (`0` = off, max `8760h`) / `false` / `false` | `state.py`, `settings.ts`, `sessions.ts` |

---

## 6. CI, Packaging & Verification Coverage

See [`RELEASING.md`](../../RELEASING.md) for the step-by-step release procedure. Technical coverage boundaries in `v0.1.0`:
- **Automated CI ([`ci.yml`](../../.github/workflows/ci.yml)):** `pytest` on Ubuntu + Windows (Python `3.11` only; no macOS, no Python `3.12+`, no linters/mypy); `tsc` + Jest (`node` env, pure services only) on Ubuntu (Node `20`).
- **Automated Release ([`release.yml`](../../.github/workflows/release.yml)):** Verifies tag vs `pyproject.toml`/`__init__.py` *(not `app.json`)*; publishes PyPI; builds 3 PyInstaller binaries (smoke-tested with `--help`/`start --help` only); builds EAS Android APK (checked only for `>= 1 MB` zip); publishes GitHub Release using `docs/release/**/<TAG>.md` when non-empty.
- **Manual Live LAN E2E ([`scripts/e2e_lan_verify.py`](../../scripts/e2e_lan_verify.py)):** Live auth checks, latency assertions (`/health <= 100ms`, `ack <= 200ms`, stream start `<= 500ms`), `resume_stream`, confirm deny/approve, and optional `--test-shutdown`.

---

## 7. Code-Verified Bottlenecks, Bugs & Limitations (`v0.3.0` Open Items)

Use this catalog to feed upcoming plans in [`docs/update/`](../update/TEMPLATE.md). Resolved `v0.1.0`/`v0.2.0` items (`CommandComposer` draft clearing on failed send, non-atomic `sessions.json` writes, chunk-by-chunk `<Text>` splits, auto-scroll hijacking, non-selectable feed text) have been removed or updated.

### 7.1 Security & Safety

| Severity | Finding & Impact | Location | Recommended Direction |
|---|---|---|---|
| **Critical** | **Shell guardrail bypasses:** `\n` (`\x0a`) is omitted from `_CONTROL_CHAR_RE` and `_UNSAFE_SHELL_OP_RE` (`echo hi\nrm -rf .` returns `allow`). Single pipe `\|`, `(...)`, env prefixes (`FOO=1 rm ...`), PowerShell `& "rm"`, scripting runtimes (`python -c`, `node -e`), flag-attached paths (`--file=/etc/passwd`), `~`/`$HOME`/`%USERPROFILE%`, symlinks, and destructive git forms (`git -C . push --force`, `git checkout -- .`, `git branch -D`) also bypass checks. | `bro-cli/src/bro_cli/guardrails.py:32-123` | Reject or line-split `\n`/`\r`; flag `\|`, `(...)`, flag `=` paths, and tilde/env expansion; treat guardrails as defense-in-depth rather than a hard sandbox. |
| **Critical** | **Plaintext LAN HTTP/WS & app-wide cleartext:** Bearer token, commands, and outputs travel unencrypted on LAN Wi-Fi; Android `usesCleartextTraffic: true` disables HTTPS app-wide. | `bro-cli/src/bro_cli/cli.py:92-98`, `bro-mobile/app.json:45-52` | Scope cleartext to RFC1918 via `network_security_config.xml`, or adopt self-signed TLS pinned in the QR payload. |
| **High** | **Symlink target deletion on revert:** `(project_root / rel).resolve()` follows symlinks before `unlink()`, deleting the tracked target file instead of an agent-created symlink. | `bro-cli/src/bro_cli/git_revert.py:214-219` | Check `is_symlink()` on the unresolved path and unlink the symlink itself after validating its parent stays inside `project_root`. |
| **High** | **PID reuse hazard:** `is_running(pid)` skips cmdline/start-time verification; stale `daemon.pid` can block startup or make `brogrammer stop` kill an unrelated process tree. | `bro-cli/src/bro_cli/daemon.py:45-51, 119-128` | Record process `create_time` + cmd tag in `runtime.json` and verify before signaling. |
| **Medium** | **Unvalidated `conversation_id` on Windows `.cmd` shims:** Only `min_length=1` is checked; metacharacters risk `cmd.exe` injection if `agy` resolves to `.cmd`/`.bat`. | `bro-cli/src/bro_cli/ws.py:27`, `agent_runner.py:44, 58-59` | Restrict `conversation_id` to `^[A-Za-z0-9._:-]{1,128}$`. |

### 7.2 Reliability, Concurrency & State

| Severity | Finding & Impact | Location | Recommended Direction |
|---|---|---|---|
| **High** | **Multi-client WS hijack & `resume_stream` race:** A second `/ws` silently overwrites `self._socket` without closing the first. Live emits start on `attach()` before `resume_stream`, causing out-of-order/duplicate frames; replay overflow is silent. | `bro-cli/src/bro_cli/server.py:187-203`, `ws.py:116-150` | Close/reject prior socket on attach; gate live delivery until resume completes; emit an explicit gap warning on buffer overflow. |
| **High** | **`_send_lock` head-of-line stalling & inline `revert_changes`:** Holding `_send_lock` across `send_json()` lets a stalled peer block subprocess pumps. `revert_changes` runs inline in the WS loop (up to `15s`) without checking `_active_task_id`, blocking `cancel`/`confirm_response` and racing active turns. | `bro-cli/src/bro_cli/ws.py:99, 124-150, 259-270` | Use a bounded outbound queue with send timeouts; reject `revert_changes` during active tasks and offload it. |
| **High** | **`pre-commit` hook breaks non-shell hooks & masks failures:** Appending shell code breaks Python/Node hooks, and trailing `\|\| true` overwrites `$?` of existing hooks. | `bro-cli/src/bro_cli/context_map.py:107-115` | Preserve `$?` (`rc=$?; ...; exit $rc`), skip non-`sh` shebangs with a warning, and avoid appending after `exit`/`exec`. |
| **High** | **No Python timeout on `agy` & `1 MiB` NDJSON corruption:** A hung `agy` deadlocks the daemon; an NDJSON line >1 MiB raises `ValueError` without killing `self._proc`, corrupting the next turn. | `bro-cli/src/bro_cli/agent_runner.py:21, 163, 263` | Add a Python watchdog timeout and call `kill_active()` on `ValueError`/parse failures. |
| **High** | **Mobile validation & modal bugs:** `CONTROL_CHAR_RE` `/g` flag causes stateful `lastIndex` bypasses; `onDaemonRestarted` leaves entries `running: true`; task-less `error` frames are dropped; `ConfirmActionModal` omits `onRequestClose` and skews countdown on late replay. | `bro-mobile/src/services/validation.ts:5, 94`, `useBrogrammerSession.ts:264-270`, `ConfirmActionModal.tsx:14-29` | Drop `/g` on `CONTROL_CHAR_RE`; finalize stuck entries on restart; use server `expires_at`. |
| **Medium** | **No cross-process lock on `sessions.json`, leaked `_pre_snapshots` & binary WS crash:** Atomic `os.replace` writes now protect `sessions.json` from partial writes, while multi-daemon races still lack file locks; failed/canceled agent turns leak `_pre_snapshots`; binary WS frames raise unhandled `KeyError`. | `bro-cli/src/bro_cli/state.py`, `server.py`, `git_revert.py:105-115` | Add cross-process file locks; pop `_pre_snapshots` in `finally`; reject binary WS frames cleanly. |

### 7.3 Performance, Memory & Scaling

| Severity | Finding & Impact | Location | Recommended Direction |
|---|---|---|---|
| **High** | **Event-loop blocking in `bro-cli`:** Synchronous `terminate_process_tree()` (up to `3.5s`), `generate_context_map()` (up to `10s`), and `sessions.json`/`context-map.json` I/O block the asyncio loop. | `bro-cli/src/bro_cli/shell_runner.py:85, 165`, `agent_runner.py:133`, `server.py:167-179` | Offload via `asyncio.to_thread`. |
| **High** | **Full-file SHA-256 twice per Agent turn:** `git status -uall` expands untracked folders and hashes every dirty/untracked file in both `begin_turn` and `finish_turn`; large binaries trigger multi-second stalls or the `15s` timeout. | `bro-cli/src/bro_cli/git_revert.py:44-80` | Fast-path with `(mtime_ns, size)` metadata and skip/cap oversized blobs. |
| **Medium** | **Non-virtualized `ScrollView` & unbounded feed history:** Consecutive `output_chunk` deltas now coalesce cleanly, sticky auto-scroll stays anchored only near bottom with a `↓` pill, and prose is native `selectable`, though very long sessions still render inside a non-virtualized `ScrollView`. | `bro-mobile/src/components/OutputStreamView.tsx`, `useBrogrammerSession.ts` | Cap in-memory feed history and consider virtualized `FlatList` if multi-hour logs cause frame drops. |
| **Medium** | **On-device LLM storage & RAM budget:** Local 1B–1.5B `Q4_K_M` weights require `0.73–1.12 GB` in `Paths.document/local-llm` (`+200 MiB` swap headroom) and `~1 GB` RAM while loaded; Android offline English speech pack must also be installed for strictly offline STT. | `bro-mobile/src/services/localModelStorage.ts`, `localLlm.ts`, `stt.ts` | Keep single-model storage, lazy-load on first Mic tap, and unload on background/unpair. |
| **Medium** | **Uncoalesced `4 KiB` shell chunks & UTF-8 split corruption:** Line-flushed commands burn 1 replay slot per line, and independent `decode("utf-8")` splits multi-byte chars across `4 KiB` reads (plus Windows OEM encoding issues). | `bro-cli/src/bro_cli/shell_runner.py:56-69` | Use `codecs.getincrementaldecoder("utf-8")` and coalesce chunks over ~30–50 ms. |
| **Medium** | **Unbounded context map & alphabetical `[:100]` starvation:** No file/depth cap during generation; `files[:100]` alphabetically starves `src/` behind `.github/`/`assets/`/`docs/`. | `bro-cli/src/bro_cli/context_map.py:63-85`, `agent_runner.py:20, 73` | Cap total files/depth and prioritize source files over static assets. |
| **Medium** | **PyInstaller one-file overhead & Windows `_MEI*` leaks:** `--background` runs startup checks + context-map twice against a `5s` timeout; every `git commit` unpacks the single-file bundle; Windows `brogrammer stop` (`TerminateProcess`) leaks `%TEMP%\_MEI*` folders. | `bro-cli/brogrammer.spec:43-62`, `cli.py:131-179`, `daemon.py:80, 106` | Skip duplicate parent init in `-b`, raise timeout, add graceful local HTTP/signal stop on Windows, prune unused bundle imports. |

### 7.4 Protocol, Git Edge Cases, Packaging & Test Gaps

| Severity | Finding & Impact | Location | Recommended Direction |
|---|---|---|---|
| **Medium** | **Rigid protocol without version handshake:** `additionalProperties: false` everywhere with no `protocol_version` field breaks forward compatibility; no structured `error.code`, no interactive PTY/`stdin`, and no diff viewer. | `shared/schemas/*.json`, `ws.py:17-66`, `api.ts:38-42` | Add `protocol_version` to `/health` & `/pair/verify`, optional `error.code`, and a diff endpoint. |
| **Medium** | **Git revert edge cases:** Renames (`R`), subdirectory launches, agent-created commits, unborn `HEAD`, non-git dirs, and subsequent manual edits can fail or clobber newer changes. | `bro-cli/src/bro_cli/git_revert.py:44-231` | Resolve repo root via `git rev-parse --show-toplevel`, track both rename paths, and verify post-turn hash before restoring. |
| **Medium** | **Platform & installer gaps:** Standalone binaries omit Windows ARM64, macOS Intel, Linux ARM64, and Alpine/musl; mobile is Android-only; installers omit `brocli` alias, fail while upgrading a running daemon, lack uninstallers and code signing. | `scripts/install.ps1`, `scripts/install.sh`, `.github/workflows/release.yml:107-116`, `bro-mobile/eas.json` | Add `brocli` alias and running-process check in installers; expand release matrix as needed. |
| **Low** | **Spec/config drift & test blind spots:** `agy-stream-json-spec.md` omits `state == "ERROR"` and `denied_actions`; `bro-mobile/package.json` version is `1.0.0`; `release.yml` skips `app.json` version check; `e2e_lan_verify.py:33` uses PowerShell-only `Remove-Item`; zero React component rendering tests. | `shared/documentation/agy-stream-json-spec.md`, `bro-mobile/package.json:3`, `scripts/e2e_lan_verify.py:33` | Sync specs/versions, check `app.json` in `release.yml`, make E2E probe OS-aware, add component render tests. |

---

## 8. Maintenance Checklist

- [ ] Bump **Current Version** and **Last Audited** when cutting a release
- [ ] Update Sections 3–6 when endpoints, WS frames, limits, STT stages, or CI checks change
- [ ] Remove fixed items from Section 7 and record any newly introduced trade-offs

---

## 9. Broadcast Discovery, Project-Based Pairing & Concurrent PTY Terminals (2026-12-22)

This update introduces three coordinated changes that supersede earlier single-task / Agent-default notes above:

- **HMAC-Signed RFC1918 Broadcast Discovery & PIN Exchange (`discovery.py`, `pairing.py`, `discovery.ts`, `NearbyHostsModal.tsx`):**
  - `DiscoveryBroadcaster` announces signed JSON beacons on UDP port `48765` every `2.0s` (replying unicast to `BROGRAMMER_DISCOVER_V1`) strictly on RFC1918 private LAN IPs (`10.*`, `172.16–31.*`, `192.168.*`), warning if `--host` is non-private.
  - Beacons never contain `api_key` or `pin`. Each beacon carries `ts` and `auth_tag = HMAC-SHA256(host_key, f"{v}|{host_id}|{project_id}|{ip}|{port}|{session_boot_id}|{ts}")`; mobile checks `|now - ts| <= 30s` and verifies locally (pure-TS HMAC for Hermes/Node parity) **before** sending any Bearer key.
  - `POST /pair/exchange` is the sole unauthenticated mutation route: verifies a single-use 6-digit CSPRNG PIN (`300s` TTL, constant-time compare, `5` failures per client IP -> `429`, `15` global failures / expired / consumed -> `410`). QR pairing (`ScanningScreen`) remains as fallback.
  - `brogrammer allow-firewall` includes inbound UDP `48765` alongside TCP `8765`. `react-native-udp` is lazily loaded so Expo Go / older APKs degrade cleanly to QR.
- **Project-Based Pairing (`projects.py`, `projects.ts`, `storage.ts`, `useAppBoot.ts`, `SideNavDrawer.tsx`):**
  - `bro-cli` persists a 32-hex `host_id` in `~/.brogrammer/host-id` and derives a deterministic 16-hex `project_id` from resolved `project_root`. Both are returned by `/pair/verify` and `/pair/exchange` and included in `DiscoveryBeacon`.
  - Mobile upgrades `brogrammer_project_pairings` cleanly from legacy `projectName`-keyed entries to `projectId`-keyed `SavedProjectRecord` entries plus a `hostId`-keyed key store (`brogrammer_host_keys`). Verified matching beacons silently update saved `ip`/`port`.
  - `SideNavDrawer` is now terminal-only and project-grouped (lists every paired project even with `0` tabs, online/offline indicator, active project's live shell tabs, `+ New Terminal`, and remove action). Switching projects or **Disconnect Locally** keeps the old daemon/tabs running; only **End Session** stops the daemon and kills its tabs. Boot failure lands calmly on Home/Projects without a blocking error modal.
- **Terminal-Only Workspace & Concurrent Plain PTY Tabs (`terminal_manager.py`, `ws.py`, `terminalProviders.ts`, `terminalTabs.ts`, `TerminalTabBar.tsx`, `XtermView.tsx`, `SessionHeader.tsx`):**
  - **Concurrency & Exclusive WS:** `WsSessionManager.attach_exclusive()` closes any stale prior socket (`1001`) so at most 1 active phone mirrors a daemon. `TerminalManager` runs up to `6` concurrent PTY tabs per project (`pywinpty` ConPTY on Windows with interactive user-profile `pwsh`/`powershell.exe`; stdlib `pty` on POSIX with `$SHELL`/`bash`), each with a `262_144`-byte (`256 KB`) UTF-8 ring buffer replayed on reconnect (`GET /terminals` + WS `terminal_list`/`terminal_output`). Exited tabs remain open with `[Exited (code N)]` + **Restart**; closing the last tab shows a `"New Shell"` empty state.
  - **Provider Detection & Icon-Only Tab Bar:** `detect_terminal_provider()` inspects `psutil` child processes (including Node/npm wrapper `cmdline` tokens) to emit `terminal_provider_changed` (`shell` | `agy` | `claude` | `codex`). `TerminalTabBar` renders pure icon-only tabs via `TERMINAL_PROVIDER_ICONS` (vector icons; swap point for future PNG/SVG assets).
  - **Header & Composer:** `SessionHeader` removes `"Shell Mode"`, `Shell ↔ Agent`, `Safe / Full-Auto`, and `New Chat`, displaying `{projectName} ▾` centered and showing `Model & Effort ▾` only when the active tab detects `agy`/`claude`/`codex` (sends `/model\r` straight to the live tab). `CommandComposer` / `InputPill` remain preserved with shell input raised to `4,000` chars (`validateTerminalInput`), literal voice dictation in Shell mode, and `@path` vs bare `path` mentions in `FileTreeModal` based on active tab provider.
  - **Offline `xterm.js`:** `XtermView` embeds locally bundled `@xterm/xterm` + `@xterm/addon-fit` (`src/assets/xtermAssets.ts`, zero CDN) inside lazy-loaded `react-native-webview` with tap-vs-scroll guard, direct tap-to-select CLI menus (`resolveTerminalMenuTap`), quick-key bar (`Ctrl+C`, `Esc`, `Tab`, `↑`, `↓`, `Enter`), and opt-in `[⌨]` direct keystrokes.
  - **Legacy Backend:** Existing `bro-cli` `agent_runner.py`, `git_revert.py`, `/models`, `/usage`, `/commands`, `/skills`, and `sessions.json` remain intact on disk; Agent Mode and revert UI are removed from the mobile terminal workspace.
  - **Android Dev Build:** `react-native-udp` and `react-native-webview` require rebuilding the Expo Dev Client APK before running on device.
