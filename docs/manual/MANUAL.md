# Brogrammer User Manual

**Applies to:** Brogrammer `v0.3.0`  
**Last Updated:** `2026-12-11`  
**Companion Docs:** [System Architecture](./ARCHITECTURE.md) · [README](../../README.md) · [Changelog](../../CHANGELOG.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Overview & Supported Platforms

**Brogrammer** links your Android phone to your laptop over **local Wi-Fi** so you can control shell commands and AI coding sessions hands-free while keeping your laptop free for foreground work. Continuous speech-to-text (Hybrid VAD + Silero VAD + Whisper) runs **100% offline** on your phone; optional Gemini Flash-Lite Auto-Revise prompt polishing, `"Edit"` draft revisions, and spoken CLI reply readback use a user-supplied Gemini API key over HTTPS.

### Prerequisites
- **Laptop (Host):** `git` on `PATH` *(required)*; authenticated `agy` CLI on `PATH` *(optional — required for Agent Mode)*; Python `>= 3.11` *(only if installing from PyPI)*.
- **Phone:** Android `7.0+` (API 24+) on the **same local Wi-Fi network** as your laptop; optional Gemini API key in **Settings** for Auto-Revise prompt polishing, `"Edit"` draft rewriting, and AI reply summaries.

### Platform Support Matrix (`v0.3.0`)

| Platform / Architecture | Standalone Binary | PyPI (`pipx` / `uv` / `pip`) | Mobile App |
|---|---|---|---|
| Windows `x86_64` (`AMD64`) | Supported (`brogrammer-windows-amd64.exe`) | Supported | — |
| Windows `ARM64` / `x86` | Not supported | Supported | — |
| macOS Apple Silicon (`arm64`) | Supported (`brogrammer-macos-arm64`) | Supported | — |
| macOS Intel (`x86_64`) | Not supported | Supported | — |
| Linux `x86_64` (glibc) | Supported (`brogrammer-linux-amd64`) | Supported | — |
| Linux `ARM64` / Alpine (`musl`) | Not supported | Supported | — |
| Android | — | — | Supported (`brogrammer-mobile.apk`) |
| iOS | — | — | Not supported in `v0.3.0` |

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

- **Pin a version:** Include the `v` prefix (`$env:BROGRAMMER_VERSION="v0.1.0"` or `BROGRAMMER_VERSION=v0.1.0`).
- **Upgrade:** Run `brogrammer stop` first so the running executable isn't locked, then re-run the installer.
- **CLI name:** Standalone installs provide `brogrammer` only; PyPI installs provide both `brogrammer` and `brocli`.

#### Option B — PyPI (All Platforms with Python 3.11+)
```bash
pipx install brogrammer          # Upgrade: pipx upgrade brogrammer
uv tool install brogrammer       # Upgrade: uv tool upgrade brogrammer
pip install brogrammer           # Upgrade: pip install --upgrade brogrammer
```

#### Option C — Manual Download & Checksum Verification
Download your OS binary and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/JohnLloydCanoy/brogrammer/releases):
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

---

## 3. Starting the Host & Pairing

### 3.1 Launch in Your Project Folder
```bash
cd /path/to/your-project
brogrammer start            # Foreground with Live Activity Log (Ctrl+C to stop)
brogrammer start --verbose  # Show raw Uvicorn access logs and debug output
brogrammer start -b         # Background (detached; use `brogrammer stop`)
```
- **Live Activity Log:** In the foreground, `brogrammer start` prints a clean, color-coded, timestamped event stream (`[HH:MM:SS] [TAG] message` for `HOST`, `PAIR`, `WS`, `SESS`, `IN`, `RUN`, `GUARD`, `OUT`, `QUOTA`, `ERR`) with noisy default Uvicorn access logs hidden unless `--verbose` (`-v`) is passed. Agent turns show active `model/effort`, duration, files changed, and post-turn `[QUOTA]` snapshots, while pairing keys, auth headers, and API keys are automatically `[REDACTED]` across logs and `~/.brogrammer/usage-log.jsonl`.
- **Windows Firewall:** On first launch, allow `brogrammer` / Python on **Private** networks for TCP port `8765`.
- **Wrong IP detected (VPN / Docker / WSL):** Pass your laptop's Wi-Fi IP explicitly with `brogrammer start --host <WIFI-IP>`.

### 3.2 Pair Your Phone
1. Open **Brogrammer** on Android (same Wi-Fi) and tap **Settings** if you want to set your display name or Gemini API key before pairing, or scan the terminal QR code (or tap **Enter Host Manually** for IP, port, and API key).
2. After scanning, review the **"Pair with this Device and Project"** confirmation modal showing the target project name, host `ip:port`, and saved session count, then tap **Pair**.
3. Once confirmed, Brogrammer saves pairing credentials in encrypted Android storage and automatically starts hands-free continuous listening (when **Auto-Listen after Pairing** is enabled in **Settings**). *(Restarting the host generates a new API key, so re-scan the new QR code.)*

---

## 4. Using the Mobile Workspace

The workspace opens in **Agent Mode** by default with continuous voice listening active:
- **Minimalist Header:** Left **`≡`** menu drawer icon, centered **`[Model & Effort ▾]`** dropdown pill (switching models in Agent Mode, or a non-tappable **`Shell Mode`** label in Shell Mode), and right **`+`** (**New Chat**) icon. Centered directly underneath floats the borderless **`<project> ▾`** title—tap it anytime to browse your project's files.
- **Slim Mode Toolbar:** Compact **`Shell` | `Agent`** and **`Safe` | `Full-Auto`** toggles right below the project title.
- **Gemini-Style Conversation Feed:** Shows `Ask away, <DisplayName>!` when empty or after starting a `+ New Chat` / switching chats. Your prompts appear in right-aligned rounded bubbles (with **Reuse** to reload into the composer, and **Retry** if a turn errored). Agent replies render as formatted Markdown prose (`h1`–`h6`, tables, lists, callouts, monospace code blocks, long-press `selectable` text) with `[tool]` activity grouped into a collapsible 10–20 word **`Using tools...`** pill, a pulsing **`Thinking... Ns`** timer while running, smart sticky auto-scroll with a floating **`↓`** jump pill, instant **`Read Aloud ↔ Stop`** toggle, and collapsible **`Change Model`** cards for voice menus.
- **Keyboard-Smart Composer & Balanced Bottom Bar:** Inside the draft box sit a compact **`@` / folder** project file browser button, character counter, and (whenever the draft is non-empty and idle) **`X`** (Clear All) + **`Send`** buttons even when the keyboard is closed. Below sits a 3-slot bottom bar that automatically collapses while the keyboard is open: circular **`Plans`** icon button on the left (in Agent Mode), a calm **center circular Mic / Status button** showing live state colors and captions, and **`Cancel`** on the right while a task is running. If sending fails while offline/disconnected, your draft stays safely intact.

### 4.1 `≡` Menu Drawer & Settings
Tap **`≡`** (from the workspace top-left, or **Settings** on the QR scanner) to open `SettingsModal`:
- **Paired Workspace Controls** *(shown when connected; hidden on the QR scanner)*: **Host IP/Port + Connection Status** (`CONNECTED` / `RECONNECTING` / `DISCONNECTED`), **Speaker On / Muted** toggle, live **5h & Weekly Quota** bars + reset timestamps (`Full` at `100%`), **Active Chat & Switcher**, and **End Session**.
- **Conversation Auto-Delete (hours):** Automatically prunes chats whose last activity (`updated_at`) is older than the configured window (default **`24`** hours; set **`0`** to disable, max `8760` hours). Applies cleanly on both the mobile chat switcher and host `sessions.json` without touching `agy` internals.
- **Display Name / Nickname:** Optional name used for empty feed greetings (*"Ask away, `<Name>`!"*) and pairing greeting (*"Paired and listening, `<Name>`."*).
- **Gemini Flash-Lite Model ID & Fallback Model ID:** Primary model (`gemini-3.5-flash-lite`) and fallback model (`gemini-2.5-flash-lite`) tried on `429`/`503` rate limits before switching keys.
- **Gemini API Key & Optional Backup Key:** Saved in Android Keystore (`expo-secure-store`) separate from pairing credentials (**Show/Hide**, **Test**, **Clear**), so **End Session** and **Disconnect Locally** never wipe your settings.
- **Toggles:** **Auto-Listen after Pairing** (default: on), **Spoken Reply Readback** (default: on), and **Auto-Revise Voice Prompts** (default: on).

### 4.2 Hands-Free Voice, Auto-Revise & Signal Words
- Continuous listening uses a **Hybrid VAD pipeline**: a `0.5s` rolling pre-speech buffer (preventing clipped opening syllables), `120 ms` minimum speech threshold, `1.2s` trailing-silence end-of-utterance detection (`15s` max per utterance), `whisper.rn`'s bundled Silero VAD filter, and state-aware Whisper `prompt` biasing (protected against prompt-echo hallucinations). While listening is active, `expo-keep-awake` keeps the screen awake; pausing or stopping releases the wake lock.
- **2-Second Quiet Auto-Revise (when Gemini API key & Auto-Revise are enabled):**
  - **Agent Mode:** After ~2 seconds of quiet pause following voice dictation, Gemini Flash-Lite silently polishes the draft (`Polishing...`), removing filler words/typos, matching real project filenames from `/context-map`, and preserving `/plan` without auto-sending or overwriting newer speech/typing.
  - **Shell Mode:** Continuous listening stays **on**; after ~2 seconds of quiet pause, Gemini Flash-Lite strips background chatter/filler into a clean single-line shell command (never rewriting to prose or inventing destructive flags), and clears pure non-command room chatter automatically (`No shell command detected.`).
  - If you say `"Send"` / `"Send it"` before the 2-second pause finishes, Brogrammer polishes first and then asks for confirmation (skipping cleanly to raw-draft confirmation if offline, unconfigured, or rate-limited).
- Speak natural commands or any of the **Voice Signal Words** *(optional prefixes like `"Okay"`, `"Please"`, or `"Switch to"` are accepted)*:

| Signal Word / Aliases | Behavior | Spoken Cue (when unmuted) | Confirmation Required |
|---|---|---|---|
| `"Send"` / `"Send it"` / `"Send command"` / `"Sent"` / `"Sen"` | Polishes draft if needed, then prompts to confirm dispatching (blocked cleanly if a task is already running). | *"Are we confirming send?"* or *"Prompt polished. Are we confirming send?"* | Say `"Yes, send it"` / `"Yes, send that"` / `"Yes, I want to send"` / `"Yes, I want to send that"` / `"Confirm send"` within `10s`, or tap the center **Confirm Send** button |
| `"Change model"` / `"Switch model"` | Fetches live `agy` models (`0` Gemini quota) and posts a collapsible numbered card in chat (`1. Host Default`, `2. ...`). Speak a number (accent-tolerant matching); picks model → effort (`10s` default: current/Medium), or 4-step **Orchestrator** (`Planner` → `Effort` → `Executor` → `Effort`; `10s` defaults: `Neon` / `Medium` / `Hydrogen` / `Medium`). Say `"Cancel"` anytime to abort. | *"Pick a model number, or say Cancel."* | Spoken number selection (`10s` per step) |
| `"Effort <level>"` (`low`/`medium`/`high`/`extra high`) | Changes the active standard model's effort hands-free (clamping to that model's max, e.g., `High` on Claude Opus). | *"Switched to `<Model>`."* | No |
| `"Edit"` / `"Edit draft"` | Also works inside **Confirm Send**. Enters **Edit Mode** to capture a follow-up edit instruction, rewrites the draft via Gemini Flash-Lite (`never` auto-sends), or preserves the original draft with a non-blocking notice if offline/unconfigured/`429`. | *"Got it, what should I change?"* | No (review updated draft, then confirm via `"Send it"`) |
| `"Start a plan"` (aliases: `"Start plan"`, `"Plan mode"`) | Formats the current or next spoken prompt as `/plan <prompt>` without auto-sending. | *"Ready to start a plan."* | No |
| `"Shell mode"` | Switches to **Shell Mode** (`500`-char limit) without pausing listening or sending. | *"Switched to Shell mode."* | No |
| `"Agent mode"` | Switches to **Agent Mode** (`4,000`-char limit, default on pair) without sending. | *"Switched to Agent mode."* | No |
| `"Clear"` / `"Clear draft"` / `"Start over"` | Clears the composer draft (also works during **Confirm Send** or **Polishing...**). | *"Draft cleared, go ahead."* | No |
| `"Cancel"` / `"No"` / `"Never mind"` | Aborts an active confirmation (`Send`/`Stop`/`Stop this session now`), **Polishing...**, or **Edit Mode** without losing your draft. | *"Cancelled, back to listening."* | No |
| `"Stop"` | Prompts to pause active listening or cancel a running task (stays paired). | *"Are you sure you want to stop?"* | Say `"YES, I want to stop"` / `"Yes, stop"` within `10s` |
| `"Stop this session now"` | Prompts to end the session (stops host if connected, or unpairs locally, preserves Settings, returns to QR scanner). | *"Are you sure you want to stop this session now?"* | Say `"Yes, stop this session now"` within `10s` |

> **Safety Rule:** No voice-transcribed command is ever sent without explicit confirmation (`"Send it"` → `"Yes, send it"` / `"Yes, send that"` / `"Yes, I want to send"` / `"Yes, I want to send that"` or tapping the center **Confirm Send** button; **Confirm Stop** remains voice-only with urgent red signaling). The `10s` countdown starts *after* Brogrammer finishes asking and pauses while Whisper is decoding, showing a neutral `Heard: "..."` hint if an answer isn't recognized.

- Tap the **centered circular Mic button** (calm emerald while **Listening**, slate when **Paused**, violet while **Polishing**, sky when **Speaking**) at the bottom during calls or side conversations to pause the microphone and release the screen wake lock without leaving your session.
- **Mode-Aware Limits & Manual Typing:** Drafts allow up to **500 characters** in **Shell Mode** and **4,000 characters** in **Agent Mode**, and **never auto-send**. Typing a word of 2+ characters shows up to 5 tappable file-path chips from `context-map.json`, or tap the **`@` / folder** button to browse the full tree. Non-empty drafts show both **`X`** (Clear All) and **`Send`** even when the keyboard is closed; when the keyboard opens, the bottom Mic/Plans row collapses automatically to keep the chat spacious (while keeping an inline **`Cancel`** button if a task is running).

### 4.3 Spoken CLI Reply Readback & Manual Read Aloud
- When a `bro-cli` command or Agent turn completes (`running -> false`) and **Spoken Reply Readback** is enabled:
  - `[tool]` call lines are stripped before summarizing; if a Gemini API key is configured, `bro-mobile` calls your configured Flash-Lite model for **1–2 short spoken sentences** without code blocks or raw paths.
  - If offline, unconfigured, or rate-limited (`429`), Brogrammer strips `[tool]` lines, code blocks, and markdown syntax to speak the first 1–2 meaningful sentences (or *"Task finished. Check screen for details."*).
- **Instant Manual Read Aloud:** Tap **Read Aloud** on any Agent reply to start speaking clean prose immediately via `expo-speech` (zero network wait), or tap **Stop** (or the circular **Speaking** button) to stop right away. If **Speaker** is muted in the `≡` drawer, manual Read Aloud stays silent and shows a reminder notice.
- **Echo-Loop Guard:** Continuous microphone input is gated internally during TTS playback (keeping the mic hardware warm without flipping your **Mic** button to `Paused`) and unmutes **600 ms** after playback finishes (**200 ms** if interrupted early).

### 4.4 Shell Mode
- Runs commands in your OS shell (`powershell.exe` on Windows; `/bin/bash` or `/bin/sh` on macOS/Linux) with live output streaming.
- Standalone `cd` persists across commands within the project root (bare `cd` resets to root).
- Each command times out after **30 seconds** and runs non-interactively (interactive prompts, REPLs, and pagers are not supported).

### 4.5 Agent Mode (`agy`), `Plans` Drawer & Project File Browser
- Requires an authenticated `agy` CLI on your host. Each turn has a **5-minute** timeout and accepts prompts up to **4,000 characters**.
- **Safe (default):** Blocks actions requiring extra permissions and prints a notice advising you to switch to **Full-Auto**.
- **Full-Auto:** Runs without interactive permission blocks inside the `agy` sandbox.
- **New vs. Past Chats:** Tap **`+`** in the top-right to start a fresh chat (`Ask away, <DisplayName>!`), or open **`≡` → Active Chat** to switch between saved chats whose last update falls within your configured **Conversation Auto-Delete** window (`24h` default). *(Resuming a past chat continues host memory via `--resume` without replaying older messages onto the phone.)*
- **Model, Effort & Orchestrator Switching:** Tap the centered **`[Model & Effort ▾]`** header pill (or say **`"Change Model"`**) to pick **Host Default**, any grouped `agy` model + effort (`Low` → `XHigh`), or **Orchestrator** with separate **Planner** and **Executor** selections. Session-only (`--settings`) overrides keep `~/.gemini/antigravity-cli/settings.json` untouched and reset to **Host Default** on every new session.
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
- **Normal Shutdown:** Open **`≡` → End Session** and confirm — stops listening, releases the wake lock, flushes session-scoped `Plans`, shuts down the host daemon, clears saved pairing on the phone (preserving **Settings**), and returns to the QR scanner while keeping active chat history on the laptop (subject to retention pruning). You can also confirm `"Stop this session now"` by voice.
- **Host Dead / Unreachable (Escape Hatch):** Tap **Disconnect / Unpair Locally** inside the **End Session** modal, or tap **Disconnect Locally** on the orange reconnect banner — immediately tears down local state, clears pairing credentials (preserving **Settings** and your Gemini API key), and returns to the QR scanner without waiting on the laptop.
- **Laptop:** Press `Ctrl+C` (foreground) or run `brogrammer stop` (background).

---

## 5. CLI & Local Files Reference

### CLI Commands

| Command | Flags / Defaults | Purpose |
|---|---|---|
| `brogrammer start` | `-b` / `--background` (`false`)<br>`--host <IP>` (auto-detect)<br>`-p` / `--port <PORT>` (`8765`, probes to `8864`)<br>`-v` / `--verbose` (`false`) | Start the host daemon, display the scrolling Live Activity Log (`--verbose` reveals Uvicorn/debug output), and print the pairing QR code. |
| `brogrammer stop` | *(none)* | Stop the running daemon for the current directory and clean up runtime files. |
| `brogrammer context-map` | *(none)* | Regenerate `<project>/.brogrammer/context-map.json`. |
| `brogrammer stats` | `-d` / `--days` (`7`)<br>`-n` / `--recent` (`10`) | Show today & multi-day prompt rollups, success rate, average duration, top models/projects, and recent turns with redacted previews. |

### Local Files Created

| Location | File | Purpose |
|---|---|---|
| `~/.brogrammer/` *(or `$BROGRAMMER_HOME`)* | `sessions.json` | Saved Agent chat IDs grouped by project path. |
| | `usage-log.jsonl` | Per-turn accounting records (model, effort, duration, files, `<= 100`-char redacted preview) read by `brogrammer stats`. |
| | `config.json` | Default host config (`default_port: 8765`). |
| `<project>/.brogrammer/` | `daemon.pid`, `runtime.json` | Active daemon PID and host/port metadata (removed on clean stop). |
| | `daemon.log` | Combined log file when started with `--background`. |
| | `context-map.json` | Project file index for mobile autocomplete and Agent context. |
| `<project>/.git/hooks/` | `pre-commit` | Appends a `brogrammer context-map` hook block to refresh the index on commit. |

---

## 6. Security & Current Limits (`v0.3.0`)

- **Use on Trusted Private Wi-Fi Only:** LAN traffic is unencrypted `http://` / `ws://` in `v0.3.0`; avoid public or untrusted networks.
- **Optional Cloud Text Calls:** Spoken audio never leaves the phone. Only Auto-Revise prompt polishing, `"Edit"` draft rewrites, and CLI reply summaries contact Google's Gemini API over HTTPS (`x-goog-api-key`) when you configure an API key in **Settings**.
- **Single Task & Single Phone:** One command/turn runs at a time, and only one phone should connect per daemon.
- **English-Only Offline STT:** The bundled `tiny.en` model may mishear flags or code symbols; review drafts visually, use `"Edit"` or `@`/file-tree mentions, and complete `"Send"` → `"Yes, I want to send that"`.
- **Streamed Output & Session-Scoped Plans:** Agent replies render as formatted Markdown prose with collapsible tool pills while active; `/plan` artifacts persist per conversation in the **`Plans`** drawer only for the duration of the connected session and clear on **End Session** / unpair (while older conversations expire automatically after your configured retention window, default `24h`).

*(For internal mechanics and technical bottlenecks, see [ARCHITECTURE.md](./ARCHITECTURE.md).)*

---

## 7. Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| *"Could not reach laptop host"* on QR scan | Firewall blocked port `8765`, Wi-Fi AP isolation is on, or a VPN/Docker/offline `127.0.0.1` IP was selected. | Allow `brogrammer` on **Private** networks; disable AP isolation; restart with `brogrammer start --host <WIFI-IP>`. |
| *"Unauthorized"* or saved session fails on reopen | Host restarted and rotated its API key. | Scan the new QR code from `brogrammer start`. |
| Stuck on `RECONNECTING` because laptop slept or crashed | Host daemon stopped or changed network without sending `session_ended`. | Tap **Disconnect Locally** on the reconnect banner (or **Disconnect / Unpair Locally** inside **End Session**) to return to the QR scanner without losing **Settings**. |
| Voice `"Edit"`, Auto-Revise, or Spoken Readback shows a fallback / rate-limit notice | No Gemini API key saved, phone lacks internet access, key rejected (`401`/`403`), or all configured Gemini endpoints hit HTTP `429`/`503`. | Configure a **Backup Gemini API Key** and fallback model (`gemini-2.5-flash-lite`) in **Settings** for automatic failover, or run **Test Key** / **Test Backup**. Raw drafts and local readback always remain safe fallbacks. |
| Agent Mode unavailable, or Safe Mode blocks actions | `agy` missing/unauthenticated, or action needs more permissions than Safe Mode allows. | Confirm `agy` works in your terminal; switch the mobile toolbar from **Safe** to **Full-Auto**. |
| Voice ignores background noise or clips a whisper | Silero VAD dropped low-energy noise, mic permission was denied, or mic is busy in another app. | Check Android mic permission, tap **Pause Mic** during side conversations, speak clearly into the mic, or edit the draft directly. |
| `brogrammer start -b` times out after 5s | Cold standalone binary unpack or large repo index exceeded 5s. | Inspect `<project>/.brogrammer/daemon.log` or run `brogrammer start` in the foreground. |
| `brogrammer start` reports already running after a crash | Stale `<project>/.brogrammer/daemon.pid`. | Run `brogrammer stop` (or delete `.brogrammer/daemon.pid` and `runtime.json` if nothing is running). |
| `git commit` fails after `brogrammer start` | Project uses a non-shell `pre-commit` hook (e.g., Python `pre-commit`). | Remove the `# >>> brogrammer context-map >>>` block from `.git/hooks/pre-commit` and run `brogrammer context-map` manually. |
| Installer upgrade fails with file-in-use / `ETXTBSY` | A daemon is still running from the old binary. | Run `brogrammer stop` on all active projects, then re-run the installer. |

---

## 8. Maintenance Checklist

- [ ] Bump **Applies to** and **Last Updated** on each release
- [ ] Update platform matrix, workflows, and CLI flags when user-facing behavior changes
- [ ] Remove resolved limits and troubleshooting entries once fixed
