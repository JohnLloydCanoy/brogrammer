# Brogrammer System Architecture

**Current Version:** `v0.1.0`  
**Last Audited:** `2026-12-09`  
**Stack:** Python `>= 3.11` (FastAPI / Uvicorn / Typer / Pydantic / psutil) · React Native `0.88.1` (Expo `~58.1.1` / React `19.3.0` / `whisper.rn` `^0.7.4`) · JSON Schema Draft `2020-12`  
**Companion Docs:** [User Manual](./MANUAL.md) · [Update Plans](../update/TEMPLATE.md) · [Release Notes](../release/TEMPLATE.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Topology & Architectural Invariants

- **LAN-Only Transport:** Direct local Wi-Fi REST + WebSocket (`http://` / `ws://`); zero cloud relay or public ports.
- **Offline STT:** On-device Whisper transcription in `bro-mobile`; no audio leaves the phone.
- **Single Active Execution:** `WsSessionManager` executes at most one command or Agent turn at a time per daemon.
- **Project-Scoped Safety:** Shell `cd`/guardrails constrain operations to `project_root`; Agent turns use pre/post Git snapshots for scoped rollback.

```mermaid
flowchart LR
    subgraph Mobile["bro-mobile (Android Expo / RN)"]
        QR["QrScannerScreen"]
        Voice["OfflineSttEngine (whisper.rn)"]
        UI["SessionWorkspace + Modals"]
        Store["expo-secure-store"]
        Net["api.ts + wsClient.ts"]
    end

    subgraph Host["bro-cli (FastAPI / Uvicorn)"]
        Auth["auth.py (Bearer Auth)"]
        Rest["REST Endpoints"]
        WsMgr["WsSessionManager"]
        Guard["guardrails.py"]
        Shell["shell_runner.py"]
        Agent["agent_runner.py (agy)"]
        Revert["git_revert.py"]
        Ctx["context_map.py"]
        Disk["~/.brogrammer & .brogrammer"]
    end

    QR --> Net
    Voice --> UI
    UI --> Net
    Store --> Net
    Net -- "LAN HTTP + WS" --> Auth
    Auth --> Rest
    Auth --> WsMgr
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
| **Host (`bro-cli`)** | [`bro-cli/src/bro_cli/cli.py`](../../bro-cli/src/bro_cli/cli.py) | Typer CLI (`start`, `stop`, `context-map`), foreground/background launch |
| | [`bro-cli/src/bro_cli/daemon.py`](../../bro-cli/src/bro_cli/daemon.py) | PID helpers, detached child spawn, `psutil` process-tree termination |
| | [`bro-cli/src/bro_cli/checks.py`](../../bro-cli/src/bro_cli/checks.py) | Startup prerequisite checks (`git` fatal; `agy` + profile warning) |
| | [`bro-cli/src/bro_cli/pairing.py`](../../bro-cli/src/bro_cli/pairing.py) | Keygen, LAN IP detection, port probing, terminal QR rendering |
| | [`bro-cli/src/bro_cli/auth.py`](../../bro-cli/src/bro_cli/auth.py) | Bearer header parser + constant-time `secrets.compare_digest` |
| | [`bro-cli/src/bro_cli/server.py`](../../bro-cli/src/bro_cli/server.py) | FastAPI app factory, REST routes, `/ws` route, runner/revert/shutdown wiring |
| | [`bro-cli/src/bro_cli/ws.py`](../../bro-cli/src/bro_cli/ws.py) | Strict Pydantic client schemas, `WsSessionManager`, `seq` counter, replay deque |
| | [`bro-cli/src/bro_cli/shell_runner.py`](../../bro-cli/src/bro_cli/shell_runner.py) | OS shell runner, persistent `cwd`, stdout/stderr pumps, timeout & tree cancel |
| | [`bro-cli/src/bro_cli/agent_runner.py`](../../bro-cli/src/bro_cli/agent_runner.py) | Headless `agy` `stream-json` subprocess manager, session resume, context injection |
| | [`bro-cli/src/bro_cli/guardrails.py`](../../bro-cli/src/bro_cli/guardrails.py) | Shell command classifier (`allow`/`confirm`/`block`) and `ConfirmationManager` |
| | [`bro-cli/src/bro_cli/git_revert.py`](../../bro-cli/src/bro_cli/git_revert.py) | Pre/post `git status` + SHA-256 diffing and scoped turn rollback |
| | [`bro-cli/src/bro_cli/context_map.py`](../../bro-cli/src/bro_cli/context_map.py) | Repo file indexer (`git ls-files` / `os.walk`) and Git `pre-commit` hook chainer |
| | [`bro-cli/src/bro_cli/state.py`](../../bro-cli/src/bro_cli/state.py) | Persistence helpers for `~/.brogrammer/` and `<project>/.brogrammer/` |
| **Mobile (`bro-mobile`)** | [`bro-mobile/App.tsx`](../../bro-mobile/App.tsx) | Conditional screen navigation (Booting → QR Scanner → Paired Workspace) |
| | [`bro-mobile/src/hooks/useBrogrammerSession.ts`](../../bro-mobile/src/hooks/useBrogrammerSession.ts) | Feed state, WS reducers, active task/revert/confirm/session tracking |
| | [`bro-mobile/src/hooks/useVoiceRecorder.ts`](../../bro-mobile/src/hooks/useVoiceRecorder.ts) | Voice state machine (`idle` → `loading_model` → `recording` → `transcribing`) |
| | [`bro-mobile/src/services/stt.ts`](../../bro-mobile/src/services/stt.ts) & [`wav.ts`](../../bro-mobile/src/services/wav.ts) | PCM audio capture, in-memory WAV Base64 encoding, `whisper.rn` decoding |
| | [`bro-mobile/src/services/api.ts`](../../bro-mobile/src/services/api.ts) & [`wsClient.ts`](../../bro-mobile/src/services/wsClient.ts) | QR validation, REST client, WS client with reconnect & `resume_stream` |
| | [`bro-mobile/src/services/storage.ts`](../../bro-mobile/src/services/storage.ts) | Android Keystore-backed pairing persistence (`expo-secure-store`) |
| | [`bro-mobile/src/components/`](../../bro-mobile/src/components/) | `QrScannerScreen`, `ModeToolbar`, `OutputStreamView`, `CommandComposer`, modals |
| **Shared & Ops** | [`shared/schemas/`](../../shared/schemas/) | JSON Schema Draft `2020-12` (`rest`, `ws-client`, `ws-server`) & fixtures |
| | [`shared/documentation/agy-stream-json-spec.md`](../../shared/documentation/agy-stream-json-spec.md) | Headless `agy` NDJSON wire contract |
| | [`scripts/`](../../scripts/) & [`.github/workflows/`](../../.github/workflows/) | `install.ps1`, `install.sh`, `e2e_lan_verify.py`, `ci.yml`, `release.yml` |

---

## 3. Host Daemon Internals (`bro-cli`)

### 3.1 Startup, Discovery & Lifecycle
- **Checks (`checks.py:21-51`, `cli.py:131-143`):** Exits `1` if `git` is missing; warns if `agy` or `~/.gemini/antigravity-cli/installation_id` is absent. Initializes state dirs, builds `context-map.json`, chains `.git/hooks/pre-commit`, and rejects duplicate daemons via `daemon.pid` + `psutil.pid_exists()` (excluding `STATUS_ZOMBIE`).
- **Network binding (`pairing.py:48-105`, `cli.py:183-189`):** Binds to `--host` if set, else `"0.0.0.0"` and advertises the routing IP from a UDP `connect(("8.8.8.8", 80))` probe (fallbacks: `gethostbyname(gethostname())`, then `127.0.0.1`). Probes ports starting at `--port` (`SO_EXCLUSIVEADDRUSE` on Windows).
- **Foreground vs `--background` (`cli.py:50-198`, `daemon.py:54-95`):** Generates an in-memory 256-bit key (`secrets.token_hex(32)`), writes `runtime.json` before `daemon.pid`, runs Uvicorn (`access_log=False`), and renders QR JSON `{"ip","port","key"}`. In `-b` mode, passes `BROGRAMMER_API_KEY` + `BROGRAMMER_DAEMON_CHILD=1` to a detached child (`CREATE_NEW_PROCESS_GROUP | DETACHED_PROCESS` on Windows; `start_new_session=True` on POSIX) logging to `.brogrammer/daemon.log`, polling for `daemon.pid` up to `5.0s`.
- **Shutdown:** Remote `end_session` cancels active tasks (`2.0s` grace), emits `session_ended`, kills active runner trees, sets `server.should_exit = True`, closes WS (`1000`), and deletes `daemon.pid`/`runtime.json`. Local `brogrammer stop` runs `terminate_process_tree(pid, timeout=5.0)` — graceful `SIGTERM` on POSIX, hard Win32 `TerminateProcess` on Windows.

### 3.2 REST API & Authentication
All HTTP routes and `/ws` require `Authorization: Bearer <64-hex-key>` verified with `secrets.compare_digest` (`auth.py:6-19`). Failures return HTTP `401` or pre-accept WS close `1008`. No TLS or CORS middleware is enabled.

| Endpoint | Method | Response Fields | Notes |
|---|---|---|---|
| `/health` | `GET` | `status: "ok"`, `session_boot_id` (UUID4) | Used by mobile reconnect to detect restarts |
| `/pair/verify` | `POST` | `project_name`, `session_boot_id`, `sessions[]` | Pairing handshake & initial session list |
| `/sessions` | `GET` | `sessions[]` | Reads project slice of `~/.brogrammer/sessions.json` |
| `/context-map` | `GET` | `project_root`, `generated_at`, `files[]` | Reads `.brogrammer/context-map.json` (generates if missing) |

### 3.3 WebSocket Manager, Execution & Safety
- **Session Manager (`ws.py:92-283`):** Validates inbound JSON with strict Pydantic (`extra="forbid"`). Outbound `emit()` acquires `_send_lock`, increments `_seq`, stamps `"seq"`, appends to `deque(maxlen=500)`, and sends to `_socket`. `resume_stream(last_seq)` replays frames with `seq > last_seq`. Overlapping `command` frames receive `error: "task already running"`.
- **Shell Runner (`shell_runner.py:1-174`):** Runs `powershell.exe -NoProfile -NonInteractive -Command <wrapped>` (with `$?`/`$LASTEXITCODE` guard) on Windows or `/bin/bash -c` (`/bin/sh -c` fallback) on POSIX. Intercepts standalone `cd`/`set-location`/`sl`/`chdir` to maintain `self.cwd` inside `project_root`. Subprocesses run with `stdin=DEVNULL`, `4096`-byte `stdout`/`stderr` reads, and process-tree kill on timeout/cancel.
- **Agent Runner (`agent_runner.py:1-327`):** Invokes `agy --input-format stream-json --output-format stream-json --print-timeout 5m` with `--mode accept-edits` (`safe`) or `--dangerously-skip-permissions --sandbox` (`auto`), plus `--resume <conversation_id>` when continuing a chat. Reuses the live `agy` process only when mode and `conversation_id` match; otherwise respawns. First turn of a new chat prepends up to 100 paths from `context-map.json`. Maps `init` → `upsert_session()`, `step_update` → `output_chunk` (`agent` / `[tool]` / `[tool error]`), `result` → `TurnChangeTracker.finish_turn` → `edit_summary` → `done` (surfacing Safe-mode `denied_actions` to `stderr`).
- **Shell Guardrails (`guardrails.py:1-176`):** Applied to Shell Mode only in order: (1) control chars → `block`, (2) external absolute paths outside `project_root` → `block`, (3) destructive `git` flags (`push --force/-f/--force-with-lease`, `reset --hard`, `clean -*f`) → `confirm`, (4) destructive verbs (`rm`, `del`, `rmdir`, `rd`, `ri`, `remove-item`, `erase`, `chmod`, `chown`, `sudo`, `su`) after start or `;`/`&&`/`||`/`|` → `confirm`, (5) operators (`>>`, `>`, `&&`, `||`, `;`, `$(`, `` ` ``) → `confirm`, (6) `..` traversal → `block` for escaping `cd`, `confirm` otherwise. `ConfirmationManager` awaits `confirm_response` via an `asyncio.Future`.
- **Scoped Git Revert (`git_revert.py:1-231`):** Snapshots `git status --porcelain=v1 -uall -z` + full-file SHA-256 pre/post Agent turn (`15s` git timeout). Rollback restores only files clean pre-turn (`git restore --staged --worktree --source=HEAD` for tracked edits; `git reset -q HEAD` + `unlink()` for newly added files) and skips pre-dirty files with `pre_dirty_warning`.
- **Context Map & Hook (`context_map.py:1-121`):** Indexes files via `git ls-files --cached --others --exclude-standard -z` (`10s` timeout) or `os.walk` fallback, and appends `# >>> brogrammer context-map >>>` block to `.git/hooks/pre-commit`.

### 3.4 On-Disk State Schemas
- **Global (`$BROGRAMMER_HOME` or `~/.brogrammer/`):** `config.json` (`{ version: 1, default_port: 8765 }`, currently unread) and `sessions.json` (`{ projects: { "<root>": [{ conversation_id, created_at, updated_at, last_prompt? }] } }`).
- **Per-Project (`<project>/.brogrammer/`):** `daemon.pid` (int), `runtime.json` (`{ host, port, pid, started_at }`), `daemon.log` (append-only `-b` log), `context-map.json` (`{ project_root, generated_at, files[] }`).

---

## 4. Mobile Client Internals (`bro-mobile`)

### 4.1 App States & Hook Model
- Conditional rendering in [`App.tsx`](../../bro-mobile/App.tsx): **Booting** (`loadPairing` + `POST /pair/verify`) → **Unpaired** (`QrScannerScreen`) → **Paired** (`SessionWorkspace`). Failed boot verification keeps saved credentials in storage until overwritten or unpaired.
- [`useBrogrammerSession.ts`](../../bro-mobile/src/hooks/useBrogrammerSession.ts) owns `status`, `entries: FeedEntry[]`, `activeTaskId`, `revertingTaskIds`, `pendingConfirm`, `sessions`, `contextFiles`, and `activeConversationId`.

### 4.2 Offline Whisper STT Pipeline

```mermaid
flowchart LR
    Mic["AudioRecord\n(16kHz Mono 16-bit PCM)"]
    Bridge["RN Bridge\n(Base64 chunks)"]
    JS["stt.ts + wav.ts\n(Uint8Array[] -> WAV Base64 URI)"]
    JSI["whisper.rn C++ JSI\n(ggml-tiny.en-q5_1, CPU-only)"]
    Draft["CommandComposer\n(Editable 500-char draft)"]

    Mic --> Bridge --> JS --> JSI --> Draft
```

- **Capture (`stt.ts:11-14, 120-139`):** `@fugood/react-native-audio-pcm-stream` (`VOICE_RECOGNITION = 6`, `4096 B` ≈ `128 ms/chunk`).
- **Model (`stt.ts:8, 37-49, 89-117`):** Bundled `ggml-tiny.en-q5_1.bin` (`30.68 MB`), lazily extracted to Android cache via `Asset.fromModule(...).downloadAsync()` on first mic tap and loaded CPU-only (`whisper.rn` forces `params.use_gpu = false` on Android).
- **Decode (`wav.ts:50-100`, `stt.ts:142-170`):** Assembles an in-memory 44-byte RIFF/WAVE header (no temp `.wav` disk I/O), Base64-encodes to `data:audio/wav;base64,...`, and runs batch `whisperCtx.transcribe(..., { language: "en" })`.

### 4.3 Networking, Storage & Android Build
- **REST & WS (`api.ts`, `wsClient.ts`):** `AbortController` timeouts (`2s` `/health`, `3s` others), RN 3-arg `WebSocket` with Bearer header, unlimited reconnect backoff (`500 ms → 1000 ms → 2000 ms`, no jitter/heartbeat). Reconnect checks `/health` `session_boot_id` to choose `resume_stream(last_seq)` (deduping `seq <= lastSeq`) vs `onDaemonRestarted` reset.
- **Storage & Build (`storage.ts`, `app.json`, `eas.json`):** Uses `expo-secure-store` (Android Keystore AES, excluded from Auto Backup, `requireAuthentication` off). Expo SDK 58 defaults (`minSdkVersion = 24`, `compileSdkVersion = targetSdkVersion = 36`), global `usesCleartextTraffic: true`, internal Android APK profiles only.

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
    M->>H: command (task_id, mode, agent_mode, text, conversation_id?)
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
    H-->>M: done (seq, task_id, exit_code)
    opt Reconnect
        M->>H: GET /health -> WS /ws + resume_stream (last_seq)
        H-->>M: Replayed frames (seq > last_seq)
    end
    opt Remote shutdown
        M->>H: end_session
        H-->>M: session_ended (seq) + WS Close 1000
    end
```

- **WS Client → Server (6):** `command`, `confirm_response`, `revert_changes`, `cancel`, `end_session`, `resume_stream`.
- **WS Server → Client (8, all carry monotonic `seq >= 1`):** `ack` (only frame carrying `session_boot_id`), `output_chunk` (`stdout`|`stderr`|`agent`), `confirm_request`, `edit_summary`, `revert_result`, `done`, `error` (free-text, no error code), `session_ended`.

### Authoritative Limits & Defaults (`v0.1.0`)

| Limit / Constant | Value | Enforced At |
|---|---|---|
| Default port / auto-increment range | `8765` / `+99` (`8765..8864`) | `pairing.py:17, 78` |
| Command / prompt max length | `500` chars | `ws-client.schema.json:23`, `ws.py:26`, `validation.ts:3` |
| Concurrent active tasks | `1` per daemon | `ws.py:186`, `useBrogrammerSession.ts:190` |
| WS replay buffer capacity | `500` frames (in-memory FIFO) | `ws.py:14, 98` |
| Shell command timeout | `30.0s` | `shell_runner.py:12` |
| Destructive confirmation TTL | `60.0s` | `guardrails.py:15` |
| Agent turn timeout / NDJSON line cap | `5m` (`agy` flag) / `1 MiB` | `agent_runner.py:19, 21` |
| Agent context files injected / revert history | `100` files / `50` turns (in-memory) | `agent_runner.py:20`, `git_revert.py:10` |
| Edit summary text cap | `240` chars | `git_revert.py:96` |
| Voice recording max duration / model size | `15s` (~480 KB PCM) / `30.68 MB` | `stt.ts:14`, `assets/models/ggml-tiny.en-q5_1.bin` |

---

## 6. CI, Packaging & Verification Coverage

See [`RELEASING.md`](../../RELEASING.md) for the step-by-step release procedure. Technical coverage boundaries in `v0.1.0`:
- **Automated CI ([`ci.yml`](../../.github/workflows/ci.yml)):** `pytest` on Ubuntu + Windows (Python `3.11` only; no macOS, no Python `3.12+`, no linters/mypy); `tsc` + Jest (`node` env, pure services only) on Ubuntu (Node `20`).
- **Automated Release ([`release.yml`](../../.github/workflows/release.yml)):** Verifies tag vs `pyproject.toml`/`__init__.py` *(not `app.json`)*; publishes PyPI; builds 3 PyInstaller binaries (smoke-tested with `--help`/`start --help` only); builds EAS Android APK (checked only for `>= 1 MB` zip); publishes GitHub Release using `docs/release/**/<TAG>.md` when non-empty.
- **Manual Live LAN E2E ([`scripts/e2e_lan_verify.py`](../../scripts/e2e_lan_verify.py)):** Live auth checks, latency assertions (`/health <= 100ms`, `ack <= 200ms`, stream start `<= 500ms`), `resume_stream`, confirm deny/approve, and optional `--test-shutdown`.

---

## 7. Code-Verified Bottlenecks, Bugs & Limitations (`v0.1.0` Audit)

Use this catalog to feed upcoming plans in [`docs/update/`](../update/TEMPLATE.md).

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
| **Critical** | **Mobile trapped when host dies:** `End Session` unpairs only on server `session_ended`; if host crashed or Wi-Fi dropped, there is no in-app unpair/QR escape hatch. | `bro-mobile/App.tsx:117-125`, `useBrogrammerSession.ts:238-240`, `EndSessionModal.tsx` | Add a **Disconnect / Unpair Locally** button in `EndSessionModal` and on reconnect banners. |
| **High** | **Multi-client WS hijack & `resume_stream` race:** A second `/ws` silently overwrites `self._socket` without closing the first. Live emits start on `attach()` before `resume_stream`, causing out-of-order/duplicate frames; replay overflow is silent. | `bro-cli/src/bro_cli/server.py:187-203`, `ws.py:116-150` | Close/reject prior socket on attach; gate live delivery until resume completes; emit an explicit gap warning on buffer overflow. |
| **High** | **`_send_lock` head-of-line stalling & inline `revert_changes`:** Holding `_send_lock` across `send_json()` lets a stalled peer block subprocess pumps. `revert_changes` runs inline in the WS loop (up to `15s`) without checking `_active_task_id`, blocking `cancel`/`confirm_response` and racing active turns. | `bro-cli/src/bro_cli/ws.py:99, 124-150, 259-270` | Use a bounded outbound queue with send timeouts; reject `revert_changes` during active tasks and offload it. |
| **High** | **`pre-commit` hook breaks non-shell hooks & masks failures:** Appending shell code breaks Python/Node hooks, and trailing `\|\| true` overwrites `$?` of existing hooks. | `bro-cli/src/bro_cli/context_map.py:107-115` | Preserve `$?` (`rc=$?; ...; exit $rc`), skip non-`sh` shebangs with a warning, and avoid appending after `exit`/`exec`. |
| **High** | **Unawaited `AudioRecord.init()` promise:** Native `init(options, Promise)` is async; missing `await` lets failed hardware/mic init silently record 0 bytes with an unhandled rejection. | `bro-mobile/src/services/stt.ts:120-133`, `src/types/audio-pcm-stream.d.ts:15` | Type `init()` as `Promise<void>` and `await` inside `try/catch` before setting `recording = true`. |
| **High** | **No Python timeout on `agy` & `1 MiB` NDJSON corruption:** A hung `agy` deadlocks the daemon; an NDJSON line >1 MiB raises `ValueError` without killing `self._proc`, corrupting the next turn. | `bro-cli/src/bro_cli/agent_runner.py:21, 163, 263` | Add a Python watchdog timeout and call `kill_active()` on `ValueError`/parse failures. |
| **High** | **Mobile reconnect, validation & modal bugs:** `wsClient` polls `/health` every `2s` forever even on `401` (no WS heartbeat or `AppState` handling); `CONTROL_CHAR_RE` `/g` flag causes stateful `lastIndex` bypasses; `CommandComposer` clears `draft` when `sendCommand` returns `false`; `onDaemonRestarted` leaves entries `running: true`; task-less `error` frames are dropped; `ConfirmActionModal` omits `onRequestClose` and skews countdown on late replay. | `bro-mobile/src/services/wsClient.ts:221-252`, `validation.ts:5, 94`, `CommandComposer.tsx:57-58`, `useBrogrammerSession.ts:143-174`, `ConfirmActionModal.tsx:14-29` | Stop polling on `401`; add WS ping + `AppState` listener; drop `/g` on `CONTROL_CHAR_RE`; preserve draft on failed send; finalize stuck entries on restart; use server `expires_at`. |
| **Medium** | **Non-atomic `sessions.json`, leaked `_pre_snapshots` & binary WS crash:** Concurrent daemons write `sessions.json` without locks/atomic rename; failed/canceled agent turns leak `_pre_snapshots`; binary WS frames raise unhandled `KeyError`. | `bro-cli/src/bro_cli/state.py:82-122`, `server.py:100-101, 192-195`, `git_revert.py:105-115` | Use file locks + `os.replace`; pop `_pre_snapshots` in `finally`; reject binary WS frames cleanly. |

### 7.3 Performance, Memory & Scaling

| Severity | Finding & Impact | Location | Recommended Direction |
|---|---|---|---|
| **High** | **Mobile STT Base64 double-roundtrip & ~640k JS string concatenations:** Stopping a `15s` clip runs ~640,060 pure-JS `out +=` operations on the UI thread to build a `640 KB` Base64 URI that `whisper.rn` immediately decodes back in C++, even though `whisperCtx.transcribeData(ArrayBuffer)` exists. | `bro-mobile/src/services/wav.ts:9-24, 92-100`, `stt.ts:127-131, 160-166` | Pass the raw `ArrayBuffer` directly to `transcribeData(...)`. |
| **High** | **Event-loop blocking in `bro-cli`:** Synchronous `terminate_process_tree()` (up to `3.5s`), `generate_context_map()` (up to `10s`), and `sessions.json`/`context-map.json` I/O block the asyncio loop. | `bro-cli/src/bro_cli/shell_runner.py:85, 165`, `agent_runner.py:133`, `server.py:167-179` | Offload via `asyncio.to_thread`. |
| **High** | **Full-file SHA-256 twice per Agent turn:** `git status -uall` expands untracked folders and hashes every dirty/untracked file in both `begin_turn` and `finish_turn`; large binaries trigger multi-second stalls or the `15s` timeout. | `bro-cli/src/bro_cli/git_revert.py:44-80` | Fast-path with `(mtime_ns, size)` metadata and skip/cap oversized blobs. |
| **High** | **Non-virtualized `ScrollView` + O(K²) chunk copying:** Every `output_chunk` clones `entries` + `segments` and mounts a new `<Text>` inside an unbounded `ScrollView`, while `onContentSizeChange` hijacks scroll. | `bro-mobile/src/hooks/useBrogrammerSession.ts:90-102`, `OutputStreamView.tsx:25-83` | Coalesce consecutive chunks (~50–100 ms), cap history, switch to `FlatList`, sticky-scroll only at bottom, enable `selectable`. |
| **Medium** | **Whisper cold-start latency & leading clip loss:** Lazy first-tap init extracts `30.68 MB` into evictable Android cache and MD5-hashes it every cold start; `RNLiveAudioStream` drops the first 2 buffers (≥256 ms lost); no cancel handle, streaming partials, or `contextFiles` prompt biasing. | `bro-mobile/src/services/stt.ts:37-49, 166, 195-199`, `useVoiceRecorder.ts:27-29` | Preload on mount as a singleton, store model outside cache, wire `stop()` cancel handle, pass repo vocabulary via `prompt`. |
| **Medium** | **Uncoalesced `4 KiB` shell chunks & UTF-8 split corruption:** Line-flushed commands burn 1 replay slot per line, and independent `decode("utf-8")` splits multi-byte chars across `4 KiB` reads (plus Windows OEM encoding issues). | `bro-cli/src/bro_cli/shell_runner.py:56-69` | Use `codecs.getincrementaldecoder("utf-8")` and coalesce chunks over ~30–50 ms. |
| **Medium** | **Unbounded context map & alphabetical `[:100]` starvation:** No file/depth cap during generation; `files[:100]` alphabetically starves `src/` behind `.github/`/`assets/`/`docs/`. | `bro-cli/src/bro_cli/context_map.py:63-85`, `agent_runner.py:20, 73` | Cap total files/depth and prioritize source files over static assets. |
| **Medium** | **PyInstaller one-file overhead & Windows `_MEI*` leaks:** `--background` runs startup checks + context-map twice against a `5s` timeout; every `git commit` unpacks the single-file bundle; Windows `brogrammer stop` (`TerminateProcess`) leaks `%TEMP%\_MEI*` folders. | `bro-cli/brogrammer.spec:43-62`, `cli.py:131-179`, `daemon.py:80, 106` | Skip duplicate parent init in `-b`, raise timeout, add graceful local HTTP/signal stop on Windows, prune unused bundle imports. |

### 7.4 Protocol, Git Edge Cases, Packaging & Test Gaps

| Severity | Finding & Impact | Location | Recommended Direction |
|---|---|---|---|
| **Medium** | **Rigid protocol without version handshake:** `additionalProperties: false` everywhere with no `protocol_version` field breaks forward compatibility; no structured `error.code`, no interactive PTY/`stdin`, no diff viewer, and `500`-char Agent prompt cap. | `shared/schemas/*.json`, `ws.py:17-66`, `api.ts:38-42` | Add `protocol_version` to `/health` & `/pair/verify`, optional `error.code`, higher Agent prompt cap, and a diff endpoint. |
| **Medium** | **Git revert edge cases:** Renames (`R`), subdirectory launches, agent-created commits, unborn `HEAD`, non-git dirs, and subsequent manual edits can fail or clobber newer changes. | `bro-cli/src/bro_cli/git_revert.py:44-231` | Resolve repo root via `git rev-parse --show-toplevel`, track both rename paths, and verify post-turn hash before restoring. |
| **Medium** | **Platform & installer gaps:** Standalone binaries omit Windows ARM64, macOS Intel, Linux ARM64, and Alpine/musl; mobile is Android-only; installers omit `brocli` alias, fail while upgrading a running daemon, lack uninstallers and code signing. | `scripts/install.ps1`, `scripts/install.sh`, `.github/workflows/release.yml:107-116`, `bro-mobile/eas.json` | Add `brocli` alias and running-process check in installers; expand release matrix as needed. |
| **Low** | **Spec/config drift & test blind spots:** `agy-stream-json-spec.md` omits `state == "ERROR"` and `denied_actions`; `bro-mobile/app.json:23-32` duplicates all 4 Android permissions; `bro-mobile/package.json` version is `1.0.0` (with unused `expo-file-system`/`buffer`); `release.yml` skips `app.json` version check; `e2e_lan_verify.py:33` uses PowerShell-only `Remove-Item`; zero React hook/component or mobile schema tests. | `shared/documentation/agy-stream-json-spec.md`, `bro-mobile/app.json:23-32`, `bro-mobile/package.json:3-14`, `scripts/e2e_lan_verify.py:33` | Sync specs/versions, clean `app.json` & `package.json`, check `app.json` in `release.yml`, make E2E probe OS-aware, add mobile hook & schema tests. |

---

## 8. Maintenance Checklist

- [ ] Bump **Current Version** and **Last Audited** when cutting a release
- [ ] Update Sections 3–6 when endpoints, WS frames, limits, STT stages, or CI checks change
- [ ] Remove fixed items from Section 7 and record any newly introduced trade-offs
