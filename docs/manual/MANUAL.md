# Brogrammer User Manual

**Applies to:** Brogrammer `v0.4.1`  
**Last Updated:** `2026-12-29`  
**Companion Docs:** [System Architecture](./ARCHITECTURE.md) · [README](../../README.md) · [Changelog](../../CHANGELOG.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Overview & Supported Platforms

**Brogrammer** links your Android phone to your laptop over **local Wi-Fi** so you can control shell commands and AI coding sessions hands-free while keeping your laptop free for foreground work. Natural voice intent parsing and reply summaries run **100% locally** on your phone (`llama.rn` GGUF LLM) with **zero API keys** and **zero cloud AI calls**, paired with Android's **Native OS Speech Recognizer** (preferring on-device STT, with automatic fallback to standard Android STT on phones without an offline pack).

### Prerequisites
- **Laptop (Host):** `git` on `PATH` *(required)*; authenticated `agy` CLI on `PATH` *(optional — required for Agent Mode)*; Python `>= 3.11` *(only if installing from PyPI)*.
- **Phone:** Android `7.0+` (API 24+) on the **same local Wi-Fi network** as your laptop. Pairing and manual typing work immediately with zero downloads; for hands-free AI voice, complete **Resources Download** once (`0.73–1.12 GB` + `200 MB` free headroom), which downloads the AI model and prepares Android English speech recognition together.

### Platform Support Matrix (`v0.4.1`)

| Platform / Architecture | Standalone Binary | PyPI (`pipx` / `uv` / `pip`) | Mobile App |
|---|---|---|---|
| Windows `x86_64` (`AMD64`) | Supported (`brogrammer-windows-amd64.exe`) | Supported | — |
| Windows `ARM64` / `x86` | Not supported | Supported | — |
| macOS Apple Silicon (`arm64`) | Supported (`brogrammer-macos-arm64`) | Supported | — |
| macOS Intel (`x86_64`) | Not supported | Supported | — |
| Linux `x86_64` (glibc) | Supported (`brogrammer-linux-amd64`) | Supported | — |
| Linux `ARM64` / Alpine (`musl`) | Not supported | Supported | — |
| Android | — | — | Supported (`brogrammer-mobile.apk`) |
| iOS | — | — | Not supported in `v0.4.1` |

---

## 2. Installation & Upgrading

### 2.1 Host CLI

#### Option A — Standalone Installers (No Python Required)
Downloads the binary from [GitHub Releases](https://github.com/JohnLloydCanoy/brogrammer/releases), verifies `SHA256SUMS.txt`, and adds it to your user `PATH`:

**Windows (PowerShell)** — installs to `%LOCALAPPDATA%\brogrammer\bin\brogrammer.exe`:
```powershell
irm https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.ps1 | iex
```

**macOS (Apple Silicon) & Linux (`x86_64`)** — installs to `~/.local/bin/brogrammer`:
```bash
curl -fsSL https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.sh | sh
```

- **Windows Firewall (automatic in `install.ps1`):** `install.ps1` asks once via Windows UAC to add both the `Brogrammer LAN` (TCP `8765`) and `Brogrammer LAN Discovery` (UDP `48765`) inbound rules on `Private` networks by default (pass `-FirewallProfile Private,Public` to include Public networks or `-SkipFirewall` to skip), so afterwards you only need `brogrammer start`.
- **Pin a version:** Include the `v` prefix (`$env:BROGRAMMER_VERSION="v0.1.0"` or `BROGRAMMER_VERSION=v0.1.0`).
- **Upgrade:** Run `brogrammer stop` first so the running executable isn't locked, then re-run the installer.
- **CLI name:** Standalone installs provide `brogrammer` only; PyPI installs provide both `brogrammer` and `brocli`.

#### Option B — PyPI (All Platforms with Python 3.11+)
```bash
pipx install brogrammer          # Upgrade: pipx upgrade brogrammer
uv tool install brogrammer       # Upgrade: uv tool upgrade brogrammer
pip install brogrammer           # Upgrade: pip install --upgrade brogrammer
```
- **Windows Firewall note:** `pip` / `pipx` cannot request UAC during install—click **Allow access** on Windows' first-run prompt or run `brogrammer allow-firewall` once if your phone cannot connect.

#### Option C — Manual Download & Checksum Verification
Download your OS binary and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/JohnLloydCanoy/brogrammer/releases) *(Windows may show a one-time SmartScreen prompt for unsigned binaries — click **More info → Run anyway**; run `brogrammer allow-firewall` once if Windows Firewall blocks LAN pairing)*:
```powershell
# Windows (PowerShell)
Get-FileHash .\brogrammer-windows-amd64.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```
```bash
# macOS / Linux
sha256sum -c SHA256SUMS.txt --ignore-missing   # macOS alt: shasum -a 256 -c SHA256SUMS.txt --ignore-missing
```

### 2.2 Android App
1. Download **`brogrammer-mobile.apk`** from the latest [GitHub Release](https://github.com/JohnLloydCanoy/brogrammer/releases).
2. Open the APK on your Android phone and allow sideloading if prompted.
3. Grant **Camera** (QR pairing) and **Microphone** (offline voice input) permissions.

### 2.3 Development Build (Live-Reload Testing)
Use this workflow when iterating on `bro-mobile/` JS/TS code without rebuilding the APK on every change (unlike Expo Go, the Development Build includes `llama.rn` and `expo-speech-recognition`):
1. **Install the Development APK once:** Run the GitHub **Release** workflow manually with **`apk_profile: development`** (`skip_pypi: true`), uninstall any existing Production APK (signing keys differ), and install the downloaded `brogrammer-mobile.apk`.
2. **Start the live code server (Terminal 1):**
   ```powershell
   cd bro-mobile
   npx expo start --dev-client
   ```
3. **Connect your phone:** On the **Brogrammer Development Build** screen, tap your laptop's server or tap **Scan QR Code** to scan the Metro QR code from Terminal 1. *(If Wi-Fi blocks port `8081`, connect via USB and run `adb reverse tcp:8081 tcp:8081`, then connect to `http://localhost:8081`.)*
4. **Start the host daemon (Terminal 2):** Run `brogrammer start` in your project folder and tap **SCAN** inside Brogrammer to pair. Edits in `bro-mobile/` now reload on your phone in ~1–2 seconds; only native dependency or `app.json` plugin changes require a new Development APK.

---

## 3. Starting the Host & Pairing

### 3.1 Launch in Your Project Folder
```bash
cd /path/to/your-project
brogrammer start            # Foreground with Live Activity Log (Ctrl+C to stop)
brogrammer start --verbose  # Show raw Uvicorn access logs and debug output
brogrammer start -b         # Background (detached; use `brogrammer stop`)
brogrammer start --new-key  # Rotate persistent pairing key (revokes old phones)
```
- **Live Activity Log:** In the foreground, `brogrammer start` prints a clean, color-coded, timestamped event stream (`[HH:MM:SS] [TAG] message` for `HOST`, `PAIR`, `WS`, `SESS`, `IN`, `RUN`, `GUARD`, `OUT`, `QUOTA`, `MOBILE`, `ERR`) with noisy default Uvicorn access logs hidden unless `--verbose` (`-v`) is passed. Phone `warn`/`error` diagnostics stream live under `[MOBILE]` (`--verbose` also prints mobile `info` logs), Agent turns show active `model/effort`, duration, files changed, and post-turn `[QUOTA]` snapshots, and pairing keys, auth headers, and API keys are automatically `[REDACTED]` across logs, `~/.brogrammer/usage-log.jsonl`, and `<project>/.brogrammer/mobile-logs.jsonl`.
- **Windows Firewall:** `brogrammer start` checks Windows Firewall automatically. If no allow rule is found (and you didn't install via `install.ps1`), run `brogrammer allow-firewall` once.
- **LAN IP & multi-IP fallback:** Physical Wi-Fi/Ethernet IPs are prioritized automatically ahead of virtual adapters (`WSL`, `Docker`, `vEthernet`), with fallback IPs embedded in the QR. You can still override explicitly with `brogrammer start --host <WIFI-IP>`.

### 3.2 Pair Your Phone
1. Open **Brogrammer** on Android (same Wi-Fi). You can tap the **Download** icon (next to **Settings** on the Home screen) to pre-download a local AI model, or tap **SCAN** right away for instant typing-first pairing.
2. After scanning, review the **"Pair with this Device and Project"** confirmation modal showing the target project name, host `ip:port`, and saved session count, then tap **Pair**.
3. Once confirmed, Brogrammer saves pairing credentials in encrypted Android storage and opens **Agent Mode** (`~0 MB` LLM RAM until your first Mic tap, or auto-listening if you enable **Auto-Listen after Pairing** in **Settings**). Because `~/.brogrammer/host-key` persists across restarts, your phone reconnects automatically on future `brogrammer start` runs without re-scanning; pass `--new-key` anytime to revoke previously paired phones.

---

## 4. Using the Mobile Workspace

The workspace opens in **Agent Mode** by default with typing-first readiness (`~0 MB` LLM RAM until you tap Mic):
- **Minimalist Header:** Left **`≡`** menu drawer icon, centered **`[Model & Effort ▾]`** dropdown pill (switching models in Agent Mode, or a non-tappable **`Shell Mode`** label in Shell Mode), and right **`+`** (**New Chat**) icon. Centered directly underneath floats the borderless **`<project> ▾`** title—tap it anytime to browse your project's files.
- **Slim Mode Toolbar:** Compact **`Shell` | `Agent`** and **`Safe` | `Full-Auto`** toggles right below the project title.
- **Gemini-Style Conversation Feed:** Shows `Ask away, <DisplayName>!` when empty or after starting a `+ New Chat` / switching chats. Your prompts appear in right-aligned rounded bubbles (with **Reuse** to reload into the composer, and **Retry** if a turn errored). Agent replies render as formatted Markdown prose (`h1`–`h6`, tables, lists, callouts, monospace code blocks, long-press `selectable` text) with `[tool]` activity grouped into a collapsible 10–20 word **`Using tools...`** pill, a pulsing **`Thinking... Ns`** timer while running, smart sticky auto-scroll with a floating **`↓`** jump pill, instant **`Read Aloud ↔ Stop`** toggle, and collapsible **`Change Model`** cards for voice menus.
- **Keyboard-Smart Composer & Balanced Bottom Bar:** Inside the draft box sit a compact **`@` / folder** project file browser button, character counter, and (whenever the draft is non-empty and idle) **`X`** (Clear All) + **`Send`** buttons even when the keyboard is closed. Below sits a 3-slot bottom bar that automatically collapses while the keyboard is open: circular **`Plans`** icon button on the left (in Agent Mode), a calm **center circular Mic / Status button** showing live state colors and captions, and **`Cancel`** on the right while a task is running. If sending fails while offline/disconnected, your draft stays safely intact.

### 4.1 `≡` Menu Drawer & Settings
Tap **`≡`** (from the workspace top-left, or **Settings** on the Home screen) to open `SettingsScreen`:
- **Paired Workspace Controls** *(shown when connected; hidden on the Home screen)*: **Host IP/Port + Connection Status** (`CONNECTED` / `RECONNECTING` / `DISCONNECTED`), **Speaker On / Muted** toggle, live **5h & Weekly Quota** bars + reset timestamps (`Full` at `100%`), **Active Chat & Switcher**, and **End Session**.
- **Resources Download:** Download the on-device `Q4_K_M` GGUF model (stored persistently in `Paths.document`) and prepare English speech recognition in one step:
  - **`LFM2.5 1.2B Instruct`** (`731 MB` · `Default`)
  - **`Qwen2.5 1.5B Instruct`** (`1.12 GB` · `Accuracy`)
  - **`Llama 3.2 1B Instruct`** (`808 MB` · `Fastest`)
  - Shows cellular data confirmation (`Download anyway`), live progress bar with **Cancel** / **Retry**, automatic speech-pack preparation status, and safe atomic **Switch** / **Delete** (the same 3-model picker is also available from the **Download** icon beside **Settings** on the Home screen).
- **Conversation Auto-Delete (hours):** Automatically prunes chats whose last activity (`updated_at`) is older than the configured window (default **`24`** hours; set **`0`** to disable, max `8760` hours). Applies cleanly on both the mobile chat switcher and host `sessions.json` without touching `agy` internals.
- **Display Name / Nickname:** Optional name used for empty feed greetings (*"Ask away, `<Name>`!"*) and pairing greeting (*"Paired and listening, `<Name>`."*).
- **Toggles:** **Auto-Listen after Pairing** (default: **off** to preserve `~0 MB` LLM RAM on connect), **Spoken Reply Readback** (default: **on**), and **Require Offline Speech** (default: **off** so devices without an OS offline English speech pack automatically fall back to standard Android speech recognition).

### 4.2 Hands-Free Natural Voice Control & Tiered Safety
- **Adaptive Native STT + Local LLM:** Continuous listening uses Android's **Native OS Speech Recognizer** paired with the lazy-loaded on-device `llama.rn` model constrained by GBNF JSON grammars. By default (**Require Offline Speech** off), Brogrammer prefers on-device speech recognition and automatically falls back to standard Android speech recognition (with a brief 4s notice) if your phone lacks an offline English speech pack or OS support (common on Realme UI / ColorOS, Xiaomi, Oppo, and Vivo). While listening is active, `expo-keep-awake` keeps the screen awake; pausing, stopping, or backgrounding releases the wake lock and unloads LLM RAM when backgrounded or unpaired.
- **Natural Phrasing & Sequential Action Chaining:** Speak naturally—no rigid keywords required. The local model cleans filler words/stutters inline, matches `contextFiles` paths, prepends `/plan ` when you ask to start a plan, applies spoken revisions directly onto your current `draft`, filters room chatter silently (`"no_op"`), and chains sequential actions (e.g., *"switch to shell, run git status, and send"*):
  - **Immediate Actions (No Confirmation):** `set_draft`, `polish_draft`, `clear_draft`, `switch_mode` (`shell`/`agent`), `switch_agent_mode` (`safe`/`auto`), `open_modal` (`files`, `plans`, `sessions`, `models`, `settings`, `slash`), `close_modal`, `new_chat`, `cancel_task`, `stop_listening`, `toggle_speaker`, `stop_speaking`. *(Destructive host/git actions such as `git_revert` and plan approval remain tap-only.)*
  - **Tiered Confirmation (`send_message` & `end_session`, `12s` TTL):** `send_message` (also guarded against empty drafts, running tasks, and low STT confidence `< 0.70`) and `end_session` pause for explicit approval. Say natural confirmations (*"okay send"*, *"approved"*, *"go ahead"*, *"implement"*), say *"edit"* / *"wait change it"* to drop back to normal listening with your draft intact, say *"cancel"* / *"never mind"* to abort, or wait `12s` for automatic cancellation.

#### Voice Commands Quick Reference

| Category | Example Natural Phrases | Action(s) Triggered | Confirmation |
|---|---|---|---|
| **Draft & Plan** | *"Explain what this repo does"*, *"Make a plan to add dark mode"* | `set_draft` (prepends `/plan ` automatically when planning) | Immediate |
| **Edit / Clean Draft** | *"Polish my draft"*, *"Change that to check tests"*, *"Clear the draft"* | `polish_draft`, `set_draft`, `clear_draft` | Immediate |
| **Send** | *"Send it"*, *"Run that"* → *"Okay send"* / *"Edit"* / *"Cancel"* | `send_message` (`approve` / `edit` / `cancel`) | **12s confirm** |
| **Multi-Action Chain** | *"Switch to shell mode, run git status, and send"* | `switch_mode` → `set_draft` → `send_message` | **12s confirm** on send |
| **Modes** | *"Switch to shell mode"*, *"Switch to agent mode"*, *"Safe mode"*, *"Full auto"* | `switch_mode`, `switch_agent_mode` | Immediate |
| **Modals & Chat** | *"Open files / plans / models / settings / sessions / slash commands"*, *"Close"*, *"New chat"* | `open_modal`, `close_modal`, `new_chat` | Immediate |
| **Tasks & Audio** | *"Cancel the task"*, *"Mute speaker"*, *"Stop talking"*, *"Stop listening"* | `cancel_task`, `toggle_speaker`, `stop_speaking`, `stop_listening` | Immediate |
| **Session** | *"End session"* → *"Yes, end it"* / *"Cancel"* | `end_session` | **12s confirm** |
- **Instant Physical Tap Controls (`0 ms`):** Tapping **Mic**, **Stop**, **Confirm Send**, **Confirm End**, or **Cancel** bypasses the LLM completely.
- **Typing-First Degradation:** Pairing, manual typing, and modals work before any model is downloaded (and in Expo Go). Tapping **Mic** with no model downloaded opens **Settings → Resources Download**; when **Require Offline Speech** is enabled and the Android offline English speech pack is missing, an actionable banner guides you to install it or adjust Settings; Expo Go surfaces an explicit Development Build notice.

- Tap the **centered circular Mic button** (calm emerald while **Listening**, slate when **Paused**, amber while **Confirm Send**, rose while **Confirm End**, sky when **Speaking**) at the bottom during calls or side conversations to pause the microphone and release the screen wake lock without leaving your session.
- **Mode-Aware Limits & Manual Typing:** Drafts allow up to **500 characters** in **Shell Mode** and **4,000 characters** in **Agent Mode**, and **never auto-send**. Typing a word of 2+ characters shows up to 5 tappable file-path chips from `context-map.json`, or tap the **`@` / folder** button to browse the full tree. Non-empty drafts show both **`X`** (Clear All) and **`Send`** even when the keyboard is closed; when the keyboard opens, the bottom Mic/Plans row collapses automatically to keep the chat spacious (while keeping an inline **`Cancel`** button if a task is running).

### 4.3 Local Spoken CLI Reply Readback & Manual Read Aloud
- When a `bro-cli` command or Agent turn completes (`running -> false`) and **Spoken Reply Readback** is enabled:
  - `[tool]` call lines are stripped before summarizing; when the local `llama.rn` model is loaded (`"ready"`), Brogrammer generates a concise **1–2 sentence spoken summary** completely offline.
  - If the local model is unloaded, busy, or fails, Brogrammer falls back deterministically to `buildDirectReadAloudText` (stripping `[tool]` lines, code blocks, and markdown syntax, or speaking *"Task finished. Check screen for details."*).
- **Instant Manual Read Aloud:** Tap **Read Aloud** on any Agent reply to start speaking clean prose immediately via `expo-speech` (zero LLM wait), or tap **Stop** (or the circular **Speaking** button) to stop right away. If **Speaker** is muted in the `≡` drawer, manual Read Aloud stays silent and shows a reminder notice.
- **Echo-Loop Guard:** Native speech recognition is paused during LLM inference and TTS playback, then resumes **600 ms** after playback finishes (**200 ms** if interrupted early).

### 4.4 Shell Mode
- Runs commands in your OS shell (`powershell.exe` on Windows; `/bin/bash` or `/bin/sh` on macOS/Linux) with live output streaming.
- Standalone `cd` persists across commands within the project root (bare `cd` resets to root).
- Each command times out after **30 seconds** and runs non-interactively (interactive prompts, REPLs, and pagers are not supported).

### 4.5 Agent Mode (`agy`), `Plans` Drawer & Project File Browser
- Requires an authenticated `agy` CLI on your host. Each turn has a **5-minute** timeout and accepts prompts up to **4,000 characters**.
- **Safe (default):** Blocks actions requiring extra permissions and prints a notice advising you to switch to **Full-Auto**.
- **Full-Auto:** Runs without interactive permission blocks inside the `agy` sandbox.
- **New vs. Past Chats:** Tap **`+`** in the top-right to start a fresh chat (`Ask away, <DisplayName>!`), or open **`≡` → Active Chat** to switch between saved chats whose last update falls within your configured **Conversation Auto-Delete** window (`24h` default). *(Resuming a past chat continues host memory via `--resume` without replaying older messages onto the phone.)*
- **Model, Effort & Orchestrator Switching:** Tap the centered **`[Model & Effort ▾]`** header pill (or say *"open models"*) to pick **Host Default**, any grouped `agy` model + effort (`Low` → `XHigh`), or **Orchestrator** with separate **Planner** and **Executor** selections. Session-only (`--settings`) overrides keep `~/.gemini/antigravity-cli/settings.json` untouched and reset to **Host Default** on every new session.
- **Circular `Plans` Button, `Plans` Drawer & `PlanCard` (`Preview` ↔ `Raw MD`):** Running `/plan ...` captures the host's generated plan markdown into the feed's **`PlanCard`** and stores it per conversation until the session ends. Tap the circular **`Plans`** button beside the center Mic button in Agent Mode to open **`PlanDrawerModal`**: if empty, tap **`Start a /plan`** to pre-fill `/plan ` and start typing; when plans exist, switch revisions via top tabs, toggle **`Preview` ↔ `Raw MD`** via the header capsule, and tap **Approve** (marks `Approved`, closes modal, and sends implementation), **Change** (send `/plan` revision feedback), or **Disregard** (marks `Disregarded`).
- **Project File Structure Modal:** Tap the floating **`<project> ▾`** title or the **`@` / folder** composer button to browse an expandable, searchable folder tree of indexed project files, refresh `/context-map`, and select one or more files/folders with **`Add to prompt`**, **`Explain`**, or **`Check`** (`@path` in Agent Mode, bare paths in Shell Mode).

### 4.6 Destructive Command Guardrails (Shell Mode)
- **Blocked immediately:** Control characters, paths outside the project root, or `cd` escaping the project root.
- **Requires phone confirmation (60s modal):** Destructive verbs (`rm`, `del`, `rmdir`, `remove-item`, `chmod`, `chown`, `sudo`, `su`), destructive `git` flags (`push --force`/`-f`/`--force-with-lease`, `reset --hard`, `clean -f`), shell chaining/redirection (`>`, `>>`, `&&`, `||`, `;`, `$(`, `` ` ``), and `..` traversal. Tap **Approve** or **Deny** before the countdown expires.

### 4.7 Edit Summary & One-Tap Revert (Agent Mode)
- When an Agent turn modifies files in a Git repo, an **Edit Summary** card lists modified (`M`), added (`A`), and deleted (`D`) files (read-only turns with `0` modified files stay clean with no empty summary card).
- **Revert** runs immediately on tap (no extra confirmation) and rolls back **only** files that were clean before that turn. Files that already had uncommitted edits are flagged with a warning and skipped to protect your prior work.
- Revert history holds the last **50** turns in memory and clears when the daemon restarts.

### 4.8 Ending a Session & Disconnect Locally
- **Normal Shutdown:** Open **`≡` → End Session** and confirm — stops listening, releases the wake lock, unloads the local LLM, flushes session-scoped `Plans`, shuts down the host daemon, clears saved pairing on the phone (preserving **Settings** and downloaded GGUF), and returns to Home while keeping active chat history on the laptop (subject to retention pruning). You can also say *"end session"* and confirm within `12s`.
- **Host Dead / Unreachable (Escape Hatch):** Tap **Disconnect / Unpair Locally** inside the **End Session** modal, or tap **Disconnect Locally** on the orange reconnect banner — immediately tears down local state, unloads the local LLM, clears pairing credentials (preserving **Settings** and downloaded GGUF), and returns to Home without waiting on the laptop.
- **Laptop:** Press `Ctrl+C` (foreground) or run `brogrammer stop` (background).

---

## 5. CLI & Local Files Reference

### CLI Commands

| Command | Flags / Defaults | Purpose |
|---|---|---|
| `brogrammer start` | `-b` / `--background` (`false`)<br>`--host <IP>` (auto-detect)<br>`-p` / `--port <PORT>` (`8765`, probes to `8864`)<br>`-v` / `--verbose` (`false`)<br>`--new-key` (`false`)<br>`--max-tabs <1-6>` (`6`, or `2` with `--eco`)<br>`--eco` (`false`) | Start the host daemon (reusing `~/.brogrammer/host-key` unless `--new-key` is passed) at below-normal priority, rank physical LAN IPs + fallback IPs, check Windows Firewall rules, display the scrolling Live Activity Log, and print the pairing QR code. `--eco` lowers CPU/power usage by capping default tabs at `2` and slowing idle polling and chat updates. |
| `brogrammer stop` | *(none)* | Stop the running daemon for the current directory and clean up runtime files. |
| `brogrammer context-map` | *(none)* | Regenerate `<project>/.brogrammer/context-map.json`. |
| `brogrammer stats` | `-d` / `--days` (`7`)<br>`-n` / `--recent` (`10`) | Show today & multi-day prompt rollups, success rate, average duration, top models/projects, and recent turns with redacted previews. |
| `brogrammer mobile-logs` | `-n` / `--tail` (`50`)<br>`-l` / `--level` (`all` \| `info` \| `warn` \| `error`) | Inspect recent redacted mobile app errors and diagnostics saved in `<project>/.brogrammer/mobile-logs.jsonl`. |
| `brogrammer allow-firewall` | `-p` / `--port` (`8765`)<br>`--profile` (`Private`)<br>`--dry-run` (`false`) | *(Windows)* Request UAC elevation once to add inbound `Brogrammer LAN` (TCP `8765`) and `Brogrammer LAN Discovery` (UDP `48765`) Windows Defender Firewall allow rules for the active Python/Brogrammer executable. |

### Local Files Created

| Location | File | Purpose |
|---|---|---|
| `~/.brogrammer/` *(or `$BROGRAMMER_HOME`)* | `host-key` | Persistent 256-bit Bearer key reused across restarts (rotated with `--new-key`). |
| | `sessions.json` | Saved Agent chat IDs grouped by project path. |
| | `usage-log.jsonl` | Per-turn accounting records (model, effort, duration, files, `<= 100`-char redacted preview) read by `brogrammer stats`. |
| | `config.json` | Default host config (`default_port: 8765`). |
| `<project>/.brogrammer/` | `daemon.pid`, `runtime.json` | Active daemon PID and host/port metadata (removed on clean stop). |
| | `daemon.log` | Combined log file when started with `--background`. |
| | `context-map.json` | Project file index for mobile autocomplete and Agent context. |
| | `mobile-logs.jsonl` | Bounded (`500` entries) redacted mobile error/diagnostic log read by `brogrammer mobile-logs`. |
| `<project>/.git/hooks/` | `pre-commit` | Appends a `brogrammer context-map` hook block to refresh the index on commit. |

---

## 6. Security & Current Limits (`v0.4.1`)

- **Use on Trusted Private Wi-Fi:** LAN traffic uses pinned HTTPS + WSS by default (`--no-tls` plaintext fallback exists only for legacy clients); avoid public or untrusted networks.
- **100% Local Voice & Zero Cloud AI Calls:** Spoken audio and CLI reply summaries never leave your phone; the only external mobile network request is user-initiated downloading of a curated `Q4_K_M` GGUF model from Hugging Face.
- **Single Task & Single Phone:** One command/turn runs at a time, and only one phone should connect per daemon.
- **English-Only STT:** Speech recognition targets `en-US` (preferring on-device STT, or standard Android STT when **Require Offline Speech** is off); review drafts visually before confirming `"Send"`, or use `@`/file-tree mentions for exact paths.
- **Streamed Output & Session-Scoped Plans:** Agent replies render as formatted Markdown prose with collapsible tool pills while active; `/plan` artifacts persist per conversation in the **`Plans`** drawer only for the duration of the connected session and clear on **End Session** / unpair (while older conversations expire automatically after your configured retention window, default `24h`).

*(For internal mechanics and technical bottlenecks, see [ARCHITECTURE.md](./ARCHITECTURE.md).)*

---

## 7. Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| *"Could not reach laptop host"* on QR scan | Firewall blocked port `8765`, Wi-Fi AP isolation is on, or a VPN/Docker/offline `127.0.0.1` IP was selected. | Run `brogrammer allow-firewall` once on Windows; disable AP isolation; restart with `brogrammer start --host <WIFI-IP>`. |
| *"Unauthorized"* or saved session fails on reopen | Host key was rotated with `brogrammer start --new-key` (or `~/.brogrammer/host-key` was deleted). | Scan the new QR code from `brogrammer start`. |
| Stuck on `RECONNECTING` because laptop slept or crashed | Host daemon stopped or changed network without sending `session_ended`. | Tap **Disconnect Locally** on the reconnect banner (or **Disconnect / Unpair Locally** inside **End Session**) to return to the QR scanner without losing **Settings**. |
| Offline English speech pack missing banner | **Require Offline Speech** is enabled in Settings, and Android lacks an offline English pack or on-device STT support. | Tap **Install Offline Speech Pack** (or **Open Settings** to turn off **Require Offline Speech** and use standard Android speech recognition). |
| Tapping Mic in Expo Go shows a Development Build notice | `llama.rn` and `expo-speech-recognition` require native modules not bundled in Expo Go. | Use `brogrammer-mobile.apk` / EAS dev build for voice, or keep using Expo Go in typing-first mode. |
| Model download blocked (cellular / insufficient storage / load error) | Metered cellular data, `< model size + 200 MiB` free storage, or corrupted/incompatible model state. | Confirm **Download anyway** on cellular, free up internal storage, or tap **Resources Settings** / **Retry** in **Settings → Resources Download**. |
| Voice ignores speech or stops after repeated errors | Mic permission denied, busy recognizer, or low-confidence (`< 0.50`) background noise. | Check Android mic permission, speak clearly, or tap **Mic** to restart listening. |
| `brogrammer start -b` times out after 5s | Cold standalone binary unpack or large repo index exceeded 5s. | Inspect `<project>/.brogrammer/daemon.log` or run `brogrammer start` in the foreground. |
| `brogrammer start` reports already running after a crash | Stale `<project>/.brogrammer/daemon.pid`. | Run `brogrammer stop` (or delete `.brogrammer/daemon.pid` and `runtime.json` if nothing is running). |
| `git commit` fails after `brogrammer start` | Project uses a non-shell `pre-commit` hook (e.g., Python `pre-commit`). | Remove the `# >>> brogrammer context-map >>>` block from `.git/hooks/pre-commit` and run `brogrammer context-map` manually. |
| Installer upgrade fails with file-in-use / `ETXTBSY` | A daemon is still running from the old binary. | Run `brogrammer stop` on all active projects, then re-run the installer. |

---

## 8. Maintenance Checklist

- [ ] Bump **Applies to** and **Last Updated** on each release
- [ ] Update platform matrix, workflows, and CLI flags when user-facing behavior changes
- [ ] Remove resolved limits and troubleshooting entries once fixed
