# Brogrammer System Architecture

**Current Version:** `v0.5.2`  
**Last Audited:** `2026-12-30`  
**Stack:** Python `>= 3.11` (FastAPI / Uvicorn / Typer / Pydantic / psutil / pyte / pywinpty / cryptography) · React Native `0.88.1` (Expo `~58.1.1` / React `19.3.0` / `@xterm/xterm` `^6.0.0` / `react-native-webview` `^14.0.1` / `react-native-udp` `^4.1.7` / `llama.rn` `^0.13.0` / `expo-speech-recognition` `^58.2.0`) · JSON Schema Draft `2020-12`  
**Companion Docs:** [User Manual](./MANUAL.md) · [Update Plans](../update/TEMPLATE.md) · [Release Notes](../release/TEMPLATE.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Topology & Architectural Invariants

- **LAN-Only Encrypted Transport:** Direct local Wi-Fi HTTPS + WSS by default using a self-signed certificate and SHA-256 fingerprint pinning (`tls.py`, `withBrogrammerTlsPinning`, `usesCleartextTraffic: false`). Plaintext `--no-tls` exists only as an explicit fallback for legacy clients. Zero cloud relay or public ports.
- **Project-Based Pairing & RFC1918 Discovery:** Hosts persist a 32-hex `host_id` and derive a deterministic 16-hex `project_id`. HMAC-signed UDP beacons (`48765`) advertise only private RFC1918 IPs (`10.*`, `172.16–31.*`, `192.168.*`), never secrets; `POST /pair/exchange` is the sole unauthenticated mutation route (single-use 6-digit PIN). QR pairing remains available as fallback.
- **Concurrent Direct PTY Workspace + Exclusive WS:** `WsSessionManager.attach_exclusive()` enforces at most one active mobile client per daemon. `TerminalManager` runs up to `6` concurrent PTY tabs per project (`pywinpty` ConPTY on Windows, stdlib `pty` on POSIX) with a `256 KB` ring buffer and a live Chat Middleware view (`terminal_chat_state`, incremental `terminal_chat_patch`, and `terminal_plan_document`).
- **Project-Scoped Safety:** Both Direct PTY input (`send_input_guarded` / `submit_chat_prompt_guarded`) and legacy shell commands pass through hardened `guardrails.py` (`\n`, `|`, `(...)`, `--flag=/abs`, `~`/`$HOME`/`%USERPROFILE%`, relative symlink escapes, destructive git checks). Per-turn Git snapshots (`git_revert.py`) support scoped rollback.
- **On-Device Voice & LLM:** Adaptive native OS speech recognition (`expo-speech-recognition`) + lazy-loaded GBNF-constrained `llama.rn` (`n_ctx: 1536`, `q8_0` KV cache) with a `60 s` background unload grace window (`createLlmBackgroundUnloadScheduler`) and zero cloud LLM calls.

```mermaid
flowchart LR
    subgraph Mobile["bro-mobile (Android Expo / RN)"]
        Boot["App.tsx + useAppBoot + SideNavDrawer"]
        Pair["Home + ScanningScreen + NearbyHostsModal + PairConfirmModal"]
        Workspace["ChatScreen + TerminalTabBar + TerminalChatOverlay + XtermView"]
        Modals["ModelPickerModal + SlashCommandsModal + PlanDrawerModal + FileTreeModal"]
        Voice["useVoiceAssistant + stt.ts + localLlm.ts + voiceFastRouter.ts"]
        Net["api.ts (Happy-Eyeballs) + wsClient.ts (30s backoff/pause) + tlsPinning.ts"]
    end

    subgraph Host["bro-cli (FastAPI / Uvicorn)"]
        Auth["auth.py (Bearer Auth)"]
        Rest["api/routes.py (REST Endpoints)"]
        WsMgr["api/ws.py (WsSessionManager)"]
        PTY["runners/terminal_manager.py (PTY Tabs <= 6)"]
        MW["middleware/ (Screen + Chat Diffs + Plans)"]
        Guard["runners/guardrails.py"]
        Revert["services/git_revert.py"]
        Models["services/cli_models.py + runners/model_switcher.py"]
        Legacy["Legacy Headless: TurnDispatcher + ShellRunner + AgentRunner"]
        Mon["monitor/mobile_logs.py (async O(1) JSONL)"]
        Disk["~/.brogrammer & <project>/.brogrammer"]
    end

    Boot --> Pair --> Net
    Workspace --> Modals
    Workspace --> Voice
    Voice --> Net
    Net -- "LAN HTTPS + WSS (pinned)" --> Auth
    Auth --> Rest
    Auth --> WsMgr
    WsMgr --> PTY --> MW
    PTY --> Guard
    PTY --> Revert
    PTY --> Models
    WsMgr --> Legacy
    WsMgr --> Mon --> Disk
    Rest --> Disk
    Rest --> Models
```

---

## 2. Module Map

| Area | Path | Responsibility |
|---|---|---|
| **Host (`bro-cli`)** | [`bro-cli/src/bro_cli/cli.py`](../../bro-cli/src/bro_cli/cli.py) | Typer CLI (`start`, `stop`, `context-map`, `stats`, `mobile-logs`, `allow-firewall`, `self-check`), non-blocking startup firewall probe |
| | [`bro-cli/src/bro_cli/app.py`](../../bro-cli/src/bro_cli/app.py) | FastAPI app factory, sync/async lifespan hooks, `ServerState` wiring |
| | [`bro-cli/src/bro_cli/common.py`](../../bro-cli/src/bro_cli/common.py) | Shared constants, UTC helpers, unique-temp `write_json_atomic()` with Windows replace retry |
| | [`bro-cli/src/bro_cli/api/auth.py`](../../bro-cli/src/bro_cli/api/auth.py) | Bearer header parser + constant-time `secrets.compare_digest` |
| | [`bro-cli/src/bro_cli/api/schemas.py`](../../bro-cli/src/bro_cli/api/schemas.py) | Strict Pydantic v2 REST/WS schemas (`extra="forbid"`) |
| | [`bro-cli/src/bro_cli/api/routes.py`](../../bro-cli/src/bro_cli/api/routes.py) | `/pair/exchange` + authenticated REST routes (`/health`, `/pair/verify`, `/terminals`, `/sessions`, `/context-map`, `/file`, `/models`, `/usage`, `/commands`, `/skills`) |
| | [`bro-cli/src/bro_cli/api/ws.py`](../../bro-cli/src/bro_cli/api/ws.py) | `WsSessionManager`, `attach_exclusive()`, bounded outbound queue, `seq` replay, terminal/confirm/revert routing |
| | [`bro-cli/src/bro_cli/runners/terminal_manager.py`](../../bro-cli/src/bro_cli/runners/terminal_manager.py) | Concurrent PTY tab lifecycle (up to `6`, `2` default with `--eco`), shared adaptive batch provider monitor (paused when disconnected), `25 ms` output coalescing, guarded input/submit, per-turn Git snapshots, trailing-burst `chat_dirty` emits |
| | [`bro-cli/src/bro_cli/runners/model_switcher.py`](../../bro-cli/src/bro_cli/runners/model_switcher.py) | Verified `/model` TUI state machine (`agy`, `claude`, `codex`) with Escape dismissal & cancellation cleanup |
| | [`bro-cli/src/bro_cli/runners/guardrails.py`](../../bro-cli/src/bro_cli/runners/guardrails.py) | Shell classifier (`allow`/`confirm`/`block`) with newline/pipe/symlink/tilde/env checks + `ConfirmationManager` |
| | [`bro-cli/src/bro_cli/runners/dispatcher.py`](../../bro-cli/src/bro_cli/runners/dispatcher.py), [`shell_runner.py`](../../bro-cli/src/bro_cli/runners/shell_runner.py), [`agent_runner.py`](../../bro-cli/src/bro_cli/runners/agent_runner.py) | Legacy headless `command` path (`AgentRunner` includes wall-clock `turn_timeout_sec`, `akill_active()`, offloaded I/O, and pipe/line-limit recovery) |
| | [`bro-cli/src/bro_cli/middleware/`](../../bro-cli/src/bro_cli/middleware/) | `pyte` virtual screen with immutable `history.top` caching, provider adapters (`agy`, `claude`, `codex`), `terminal_chat_patch` diffs, `terminal_plan_document` capture |
| | [`bro-cli/src/bro_cli/monitor/mobile_logs.py`](../../bro-cli/src/bro_cli/monitor/mobile_logs.py) | `MobileLogMonitor` (`record_async()`, deque-cached O(1) JSONL append & atomic cap compaction, secret redaction) |
| | [`bro-cli/src/bro_cli/services/`](../../bro-cli/src/bro_cli/services/) | `activity_log.py` (`ShutdownCancellationFilter`, `ActivityLogHandler`), `agy_info.py`, `attachments.py` (`AttachmentStore`), `checks.py` (`check_runtime_bundle()`), `cli_models.py` (dynamic cache/config discovery), `context_map.py` (`load_or_generate_context_map()` + atomic writes + safe POSIX exit-code-preserving hook), `daemon.py` (PID reuse checks + `NoSuchProcess`-safe kill), `discovery.py` (adaptive `2s`/`15s` beacons), `file_reader.py` (guarded read-only UTF-8 file reader), `git_revert.py` (symlink-safe + post-turn edit guard + `discard_turn()`), `pairing.py`, `process_control.py` (Windows `KILL_ON_JOB_CLOSE` Job Object + low priority), `project_watcher.py` (10s debounced `watchfiles` watcher paused when disconnected), `projects.py`, `skills.py`, `state.py` (cross-process locked `sessions.json` + `create_time`), `stats.py`, `tls.py` |
| **Mobile (`bro-mobile`)** | [`bro-mobile/App.tsx`](../../bro-mobile/App.tsx) | Root state (Booting → Home/Scanning → Paired `ChatScreen`), beacon IP/`ips`/`tls_fp` sync, drawer online refresh |
| | [`bro-mobile/src/screens/`](../../bro-mobile/src/screens/) | `Home.tsx`, `ScanningScreen.tsx`, `ChatScreen.tsx`, `SettingsScreen.tsx` |
| | [`bro-mobile/src/hooks/`](../../bro-mobile/src/hooks/) | `useAppBoot.ts`, `useAsyncResource.ts`, `useBrogrammerSession.ts`, `useKeyboardVisible.ts`, `useLocalModelManager.ts`, `usePairingFlow.ts`, `useVoiceAssistant.ts`, `useVoiceRecorder.ts` |
| | [`bro-mobile/src/components/chat/`](../../bro-mobile/src/components/chat/) | `SessionHeader.tsx`, `TerminalTabBar.tsx`, `TerminalChatOverlay.tsx` (`ScrollView` + memoized cards), `XtermView.tsx` (hidden-suspended WebView + 16 ms batch writes), `ChatInteractionBlock.tsx`, `EditSummaryCard.tsx`, `MarkdownBlocks.tsx`, `TerminalUrlPopup.tsx`, `ThinkingWaveIndicator.tsx` |
| | [`bro-mobile/src/components/modals/`](../../bro-mobile/src/components/modals/) | `SideNavDrawer.tsx` (live online status dots), `NearbyHostsModal.tsx`, `PairConfirmModal.tsx`, `ModelPickerModal.tsx`, `SlashCommandsModal.tsx` (multi-provider), `PlanDrawerModal.tsx`, `FileTreeModal.tsx`, `FilePreviewPane.tsx` (read-only `.md`/`.svg`/code viewer), `ConfirmActionModal.tsx`, `EndSessionModal.tsx`, `LiveModeConfirmModal.tsx` |
| | [`bro-mobile/src/components/ui/`](../../bro-mobile/src/components/ui/) & [`voice/`](../../bro-mobile/src/components/voice/) | Palette/layout primitives, `ActionMenu`, `InputPill`, `ModalSheet`, `SideDrawer`, `SuggestionTray`, `LiveVoiceDock` |
| | [`bro-mobile/src/services/core/`](../../bro-mobile/src/services/core/) | `clientLogger.ts`, `settings.ts`, `storage.ts` (persists `PairingQR.ips[]`, `tls_fp`, `hostId` keys, `SavedProjectRecord`s) |
| | [`bro-mobile/src/services/network/`](../../bro-mobile/src/services/network/) | `api.ts` (Happy-Eyeballs staggered `/health` racing + `rotatePairingQrPrimary()`), `wsClient.ts` (`500 ms → 30 s` jittered backoff, background pause/resume, fallback failover), `discovery.ts`, `http.ts`, `pairingFlow.ts`, `qrScanner.ts`, `tlsPinning.ts` |
| | [`bro-mobile/src/services/session/`](../../bro-mobile/src/services/session/) | `projects.ts` (`isProjectOnline()`, `probeOnlineProjectIds()`), `terminalTabs.ts` (ref-backed buffer store), `terminalChatView.ts` (`applyTerminalChatPatch()`, `resolveWebViewSyncAction()`), `chatSuggestions.ts`, `slashCommands.ts`, `models.ts`, `planMarkdown.ts`, `fileTree.ts`, `filePreview.ts`, `sessions.ts`, `sessionState.ts`, `chatCache.ts`, `terminalInputDraft.ts`, `terminalMenuTap.ts`, `terminalUrls.ts` |
| | [`bro-mobile/src/services/speech/`](../../bro-mobile/src/services/speech/) & [`voice/`](../../bro-mobile/src/services/voice/) | `localLlm.ts` (`60 s` background unload scheduler), `localModelStorage.ts`, `stt.ts`, `voiceMicGate.ts` (`resolveAutoListenDecision()`), `speechCleaner.ts`, `speechCue.ts`, `voiceFastRouter.ts`, `voiceAgentParser.ts`, `voiceAppActions.ts`, `voiceLifecycle.ts`, `voiceSignals.ts`, `replyReadback.ts` |
| | [`bro-mobile/src/services/ui/`](../../bro-mobile/src/services/ui/) | `composerHelpers.ts`, `layout.ts`, `planDrawerHelpers.ts`, `reviewHelpers.ts`, `validation.ts` |
| **Shared & Ops** | [`shared/schemas/`](../../shared/schemas/) | JSON Schema Draft `2020-12` (`rest`, `ws-client`, `ws-server`) & fixtures |
| | [`scripts/`](../../scripts/) & [`.github/workflows/`](../../.github/workflows/) | `install.ps1`, `install.sh`, `e2e_lan_verify.py`, `ci.yml`, `release.yml` |

---

## 3. Host Daemon Internals (`bro-cli`)

### 3.1 Startup, Identity, Safety & Lifecycle
- **Checks & Packaging (`checks.py`, `brogrammer.spec`, `cli.py`):** Exits `1` if `git` is missing; warns if `agy` or `~/.gemini/antigravity-cli/installation_id` is absent. `brogrammer self-check` verifies bundled `pyte`, `wcwidth`, and Windows `winpty` native binaries (`conpty.dll`, `OpenConsole.exe`, `_winpty*.pyd`).
- **TLS, Keys & Discovery (`tls.py`, `pairing.py`, `discovery.py`, `projects.py`):** Persists a 256-bit Bearer key (`~/.brogrammer/host-key`), 32-hex `host_id` (`~/.brogrammer/host-id`), deterministic 16-hex `project_id`, and self-signed TLS cert (`tls_fp` SHA-256). `select_best_lan_ips()` ranks active physical RFC1918 LAN IPs and embeds up to `4` fallback `ips[]`. `DiscoveryBroadcaster` sends HMAC-signed UDP beacons (`48765`, `2.0s` interval) on private LAN IPs only.
- **Non-Blocking Startup Firewall Check (`cli.py`, `pairing.py`):** Prints QR, target URL, and PIN immediately without waiting on `netsh`. On Windows, runs `check_windows_firewall_hint()` in a tracked background task (querying named Brogrammer rule(s) first before falling back to `name=all`) and cancels pending startup tasks on shutdown.
- **PID Reuse Protection & Safe Hook (`daemon.py`, `state.py`, `context_map.py`):** `write_runtime_info()` records process `create_time`; `is_brogrammer_process()` / `is_daemon_running()` verify liveness, `create_time` (`±2.0s`), and cmdline/name before `stop_daemon()` terminates a process or `start` rejects duplicates. `install_pre_commit_hook()` skips symlinks, binary files, non-POSIX shebangs, hook managers (`pre-commit`, `husky`, `lefthook`), and `exec`-ending scripts, writes atomically, and preserves existing hook `$?` exit codes.
- **Locked Global State (`state.py`, `common.py`):** `write_json_atomic()` uses unique per-call sibling temp files with bounded Windows `PermissionError` retry. `sessions.json` reads/writes/pruning are serialized across threads and processes via `_sessions_file_lock()` (`threading.RLock` + `msvcrt.locking` on Windows / `fcntl.flock` on POSIX).

### 3.2 REST API & Authentication
All routes except `POST /pair/exchange` require `Authorization: Bearer <64-hex-key>` verified with `secrets.compare_digest`.

| Endpoint | Method | Response Fields | Notes |
|---|---|---|---|
| `/health` | `GET` | `status: "ok"`, `session_boot_id` | Used by boot, Happy-Eyeballs probing, drawer online check, and WS reconnect |
| `/pair/exchange` | `POST` | `key`, `host_id`, `project_id`, `project_name`, `session_boot_id`, `sessions[]`, `tls_fp?` | Sole unauthenticated mutation route; single-use 6-digit PIN (`5m` TTL, `429` per-IP / `410` global) |
| `/pair/verify` | `POST` | `host_id`, `project_id`, `project_name`, `session_boot_id`, `sessions[]` | Verifies pairing & prunes expired sessions (`?max_age_hours=`, default `24.0`) |
| `/terminals` | `GET` | `terminals[]` | Lists active/exited PTY tabs |
| `/sessions` | `GET` | `sessions[]` | Reads locked project slice of `~/.brogrammer/sessions.json` |
| `/context-map` | `GET` | `project_root`, `generated_at`, `files[]` | Offloaded via `asyncio.to_thread(load_or_generate_context_map, ...)`; `?refresh=1` regenerates atomically |
| `/attachments` | `POST` | `id`, `filename`, `mime_type`, `size_bytes`, `rel_path` | Dependency-free JSON/base64 upload (`10 MiB` decoded / `14 MiB` route body cap / `50 MiB` session quota) staged under `.brogrammer/attachments/<boot_id>/` |
| `/file` | `GET` | `path`, `content`, `mime_type`, `size_bytes` | Authenticated read-only UTF-8 project file reader (`?path=`, `512 KiB` cap, `.gitignore` + secret denylist, symlink guard, `Cache-Control: no-store`) |
| `/models` | `GET` | `fetched_at`, `models[]` | `provider=agy|claude|codex`; dynamic local discovery for Claude (`settings.json`/`settings.local.json`/`availableModels`/env) and Codex (`models_cache.json`/`config.toml` profiles/env) |
| `/usage` | `GET` | `fetched_at`, `buckets[]` | Async `agy usage` (`8.0s` timeout; `503` on error) |
| `/commands` | `GET` | `fetched_at`, `commands[]` | Multi-provider slash/skill discovery (`agy`, `claude`, `codex`) |
| `/skills` | `POST` | `command`, `path` | Creates `agy` `SKILL.md` (`workspace` or `user` scope) atomically |

### 3.3 Direct PTY, Chat Middleware, Model Switching & Legacy Headless Stack
- **Primary Workspace (`terminal_manager.py`, `middleware/`, `process_control.py`):** Manages up to `6` concurrent PTY tabs (`2` default with `--eco`), attaches Windows ConPTY children to a `KILL_ON_JOB_CLOSE` Job Object (`process_control.py`), runs the daemon at below-normal OS priority, detects active CLI providers (`shell` | `agy` | `claude` | `codex`) via a single shared adaptive batch snapshot (paused when no client is attached), coalesces raw `terminal_output` over `25 ms`, caches immutable `pyte` `history.top` rows, emits incremental `terminal_chat_patch` diffs (`150 ms` debounce, `250 ms` in `--eco`), enforces `guardrails.py` on PTY inputs/submits, records automatic per-turn Git snapshots (`edit_summary` with `tab_id` + `discard_turn()`), and captures `terminal_plan_document` artifacts for reconnect replay.
- **Verified `/model` Switcher (`model_switcher.py`):** Drives `/model` in `agy`/`claude`/`codex`, verifies effort/orchestrator targets before pressing Enter, confirms picker closure, and sends `\x1b` cleanly on mismatch, timeout, or `asyncio.CancelledError`.
- **Non-Blocking Mobile Diagnostics (`monitor/mobile_logs.py`):** `MobileLogMonitor.record_async()` runs in a worker thread with a lazily hydrated `deque(maxlen=500)` for O(1) appends and zero-re-read atomic compaction.
- **Legacy Headless Stack (`dispatcher.py`, `shell_runner.py`, `agent_runner.py`):** Retained for protocol compatibility and `scripts/e2e_lan_verify.py`. `AgentRunner` enforces wall-clock `turn_timeout_sec` (`print_timeout + 15s`), offloads file I/O and `akill_active()`, and recovers cleanly from broken pipes and `>1 MiB` NDJSON line overruns.

---

## 4. Mobile Client Internals (`bro-mobile`)

- **Project-Based Pairing & Drawer (`useAppBoot.ts`, `projects.ts`, `SideNavDrawer.tsx`):** Saves `SavedProjectRecord` entries (`projectId`-keyed) plus `hostId`-keyed Bearer keys in `expo-secure-store`. Opening `SideNavDrawer` triggers a non-blocking `/health` probe (`1500 ms` timeout, `Promise.allSettled`) to render live online/offline dots across Home and ChatScreen.
- **Dual-Mode Terminal & Chat Workspace (`ChatScreen.tsx`, `TerminalChatOverlay.tsx`, `XtermView.tsx`):** Stores raw PTY output in a ref-backed store (`createTerminalBufferStore()`), applies structural-sharing `reconcileTerminalChatState()` / `applyTerminalChatPatch()`, virtualizes Chat View via `FlatList` + `React.memo`, and suspends hidden `XtermView` output/blink with `16 ms` batched writes.
- **Multi-Provider Modals & Plans (`SlashCommandsModal.tsx`, `PlanDrawerModal.tsx`, `SessionHeader.tsx`):** Dead no-op `Image`/`File` buttons are removed. `SlashCommandsModal` and `/` autocomplete support `agy`, `claude`, and `codex` (scoping `"+ New Skill"` to `agy`). `PlanDrawerModal` renders per-tab `activePlans` from `terminal_plan_document`.
- **Voice Assistant (`useVoiceAssistant.ts`, `voiceMicGate.ts`, `localLlm.ts`, `speechCleaner.ts`, `stt.ts`, `speechCue.ts`):** `Auto-Listen` routes through `resolveAutoListenDecision()` (works with or without a downloaded LLM; Live-mode TTS mutes mic capture with tap/hold orb interrupt). `createLlmBackgroundUnloadScheduler()` waits `60 s` in `"background"` (ignoring `"inactive"`). Fixed waits are tuned: `1200 ms` silence auto-send, `400 ms` speculative polish, `350 ms` terminal readback settle, `250 ms` STT restart, `600 ms` / `300 ms` echo guards.
- **Networking & Failover (`storage.ts`, `api.ts`, `wsClient.ts`):** `savePairing()` / `loadPairing()` persist and validate fallback `ips[]` alongside `tls_fp`. `probeHostHealthWithFallback()` uses Happy-Eyeballs staggered `/health` racing (`150 ms` stagger, `2500 ms` timeout, `AbortController` cancellation, `healthAttempts: 1` on cold boot) and rotates the winning IP to primary via `rotatePairingQrPrimary()`. `BrogrammerWsClient` uses `500 ms → 30 s` exponential backoff (`±20%` jitter after attempt 0), `reconnectingInFlight` dedup, background pause / foreground resume (`AppState`), and fallback IP failover (`onHostIpChanged`).

---

## 5. Wire Protocol & Key Limits

JSON Schema Draft `2020-12` contracts live in [`shared/schemas/`](../../shared/schemas/) (`rest.schema.json`, `ws-client.schema.json`, `ws-server.schema.json`, all `"additionalProperties": false`).

- **WS Client → Server (14):** Primary PTY (`create_terminal`, `restart_terminal`, `close_terminal`, `terminal_input`, `terminal_resize`, `terminal_chat_submit`, `terminal_set_model`) + session/legacy (`command`, `confirm_response`, `revert_changes`, `cancel`, `end_session`, `resume_stream`, `client_log`).
- **WS Server → Client (17, monotonic `seq >= 1`):** Primary PTY (`terminal_list`, `terminal_output`, `terminal_provider_changed`, `terminal_exited`, `terminal_closed`, `terminal_chat_state`, `terminal_chat_patch`, `terminal_plan_document`) + sync/session/legacy (`project_files_updated`, `ack`, `output_chunk`, `confirm_request`, `edit_summary`, `revert_result`, `done`, `error`, `session_ended`).

| Limit / Constant | Value | Enforced At |
|---|---|---|
| Default TCP / UDP discovery ports | `8765` (`+99`) / `48765` | `common.py`, `discovery.py` |
| Concurrent PTY tabs / ring buffer | `6` / `256 KB` | `terminal_manager.py` |
| Fallback LAN `ips[]` max | `4` | `pairing.py`, `api.ts`, `storage.ts` |
| `/health` probe timeout / stagger / drawer probe | `2500 ms` / `150 ms` / `1500 ms` | `api.ts`, `projects.ts` |
| WS reconnect backoff / jitter | `500 ms → 30 s` / `±20%` (attempt >= 1) | `wsClient.ts` |
| Shell / Agent / Terminal input max | `500` / `4,000` / `4,000` chars | `api/schemas.py`, `validation.ts` |
| `AgentRunner` wall-clock timeout / NDJSON cap | `print_timeout + 15s` (`315s`) / `1 MiB` | `agent_runner.py` |
| Destructive confirmation TTL | `60.0s` | `guardrails.py` |
| Mobile log JSONL cap | `500` entries | `monitor/mobile_logs.py` |
| LLM background unload grace | `60,000 ms` | `localLlm.ts` |
| Live silence auto-send / speculative polish / readback settle | `1200 ms` / `400 ms` / `350 ms` | `speechCleaner.ts` |
| STT normal restart / echo tail & interrupt guards | `250 ms` / `600 ms` & `300 ms` | `stt.ts`, `speechCue.ts` |
| Conversation auto-delete retention default | `24h` (`0` = off, max `8760h`) | `state.py`, `settings.ts` |

---

## 6. CI, Packaging & Verification

- **CI ([`ci.yml`](../../.github/workflows/ci.yml)):** Concurrency-cancelled on non-`main` refs; runs `ruff check` and cross-platform `mypy` (`linux` + `win32`); `pytest` + `brogrammer self-check` on Ubuntu (`3.11`, `3.12`), Windows (`3.11`, `3.12`), and macOS (`3.12`); `tsc --noEmit` + Jest on Ubuntu (Node `22`).
- **Release ([`release.yml`](../../.github/workflows/release.yml)):** `verify` asserts tag matches all four manifests (`bro-cli/pyproject.toml`, `bro-cli/src/bro_cli/__init__.py`, `bro-mobile/app.json`, `bro-mobile/package.json`) plus `bro-mobile/package-lock.json` (`version` and `packages[""].version`), runs `ruff`, cross-platform `mypy`, `pytest`, `brogrammer self-check`, and `bro-mobile` checks on Node `22`; publishes PyPI; builds PyInstaller binaries (with `brogrammer.exe self-check` verifying `pyte`, `wcwidth`, and Windows `winpty` native DLL/PYD/EXE files); builds EAS Android APK; publishes GitHub Release.
- **Version Sync Test:** `bro-cli/tests/test_packaging.py::test_repo_versions_are_in_sync` prevents drift across all four manifests and `bro-mobile/package-lock.json` root versions in regular test runs.
- **Live LAN E2E ([`scripts/e2e_lan_verify.py`](../../scripts/e2e_lan_verify.py)):** Manual end-to-end auth, latency, replay, confirm, and shutdown verification.

---

## 7. Remaining Known Limitations

Items `#5`–`#14` (burst rendering, Direct PTY guardrails/revert/plans, PyInstaller `winpty`/`pyte` bundling, Auto-Listen & voice waits, no-op controls/multi-provider slash/online dots, fallback IP persistence & Happy-Eyeballs/backoff, event-loop blocking & `AgentRunner` hangs, PID reuse/`pre-commit`/`sessions.json` race, dynamic model discovery & hardened `/model` switching, mobile orphan cleanup & version/doc drift) are **resolved**. Remaining future improvements:

- **Protocol versioning:** Add an explicit `protocol_version` handshake field and structured `error.code` in `shared/schemas/`.
- **Git revert scaling & edge cases:** Fast-path `(mtime_ns, size)` before full-file SHA-256 on large dirty trees; handle renames (`R`), subdirectory launches, and unborn `HEAD`.
- **Context-map ranking:** Add file/depth caps and prioritize source directories ahead of static assets before `[:100]` truncation.
- **Legacy headless stack retirement:** `dispatcher.py` / `shell_runner.py` / `agent_runner.py` remain for `e2e_lan_verify.py` and legacy `command` compatibility; retire only with a breaking-protocol release.
- **Platform & test breadth:** Expand installer polish (uninstaller, `brocli` alias, code signing), OS-aware `e2e_lan_verify.py`, and React Native component render tests.

---

## 8. Maintenance Checklist

- [ ] Bump `bro-cli/pyproject.toml`, `bro-cli/src/bro_cli/__init__.py`, `bro-mobile/app.json`, `bro-mobile/package.json` (`package-lock.json` root), and this doc's **Current Version** / **Last Audited** together when cutting a release.
- [ ] Keep Sections 2–6 aligned whenever endpoints, WS frames, limits, or CI checks change.
- [ ] Update Section 7 whenever known limitations are resolved or introduced.
