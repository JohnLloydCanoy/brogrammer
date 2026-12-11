# Brogrammer User Manual

**Applies to:** Brogrammer `v0.2.0`  
**Last Updated:** `2026-12-11`  
**Companion Docs:** [System Architecture](./ARCHITECTURE.md) · [README](../../README.md) · [Changelog](../../CHANGELOG.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Overview & Supported Platforms

**Brogrammer** links your Android phone to your laptop over **local Wi-Fi** so you can control shell commands and AI coding sessions hands-free while keeping your laptop free for foreground work. Continuous speech-to-text (Hybrid VAD + Silero VAD + Whisper) runs **100% offline** on your phone; optional Gemini Flash-Lite Auto-Revise prompt polishing, `"Edit"` draft revisions, and spoken CLI reply readback use a user-supplied Gemini API key over HTTPS.

### Prerequisites
- **Laptop (Host):** `git` on `PATH` *(required)*; authenticated `agy` CLI on `PATH` *(optional — required for Agent Mode)*; Python `>= 3.11` *(only if installing from PyPI)*.
- **Phone:** Android `7.0+` (API 24+) on the **same local Wi-Fi network** as your laptop; optional Gemini API key in **Settings** for Auto-Revise prompt polishing, `"Edit"` draft rewriting, and AI reply summaries.

### Platform Support Matrix (`v0.2.0`)

| Platform / Architecture | Standalone Binary | PyPI (`pipx` / `uv` / `pip`) | Mobile App |
|---|---|---|---|
| Windows `x86_64` (`AMD64`) | Supported (`brogrammer-windows-amd64.exe`) | Supported | — |
| Windows `ARM64` / `x86` | Not supported | Supported | — |
| macOS Apple Silicon (`arm64`) | Supported (`brogrammer-macos-arm64`) | Supported | — |
| macOS Intel (`x86_64`) | Not supported | Supported | — |
| Linux `x86_64` (glibc) | Supported (`brogrammer-linux-amd64`) | Supported | — |
| Linux `ARM64` / Alpine (`musl`) | Not supported | Supported | — |
| Android | — | — | Supported (`brogrammer-mobile.apk`) |
| iOS | — | — | Not supported in `v0.2.0` |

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

The workspace header shows your single-line truncated **project name**, connection status (`CONNECTED` / `RECONNECTING` / `DISCONNECTED`), host `ip:port`, **Settings**, and **End Session**. Paired sessions start in **Agent Mode** by default while keeping continuous listening active in both Agent Mode and Shell Mode. Directly below the header sits the voice control bar with a color-coded status pill (**Listening**, **Polishing...**, **Edit Mode**, **Confirm Send**, **Confirm Stop**, **Pick Model**, **Speaking**, **Paused**, **Mic Off**) on the left, a tappable quota pill (**`5h XX% · Wk XX%`** in Agent Mode) + **Speaker On** / **Muted** on the right, and a dedicated **`Model: Host Default ▾`** row under **`Chat: ...`** in Agent Mode. At the bottom sits the draft composer (showing neutral notices separately from red error banners) and a single **centered circular Mic button** (with **Cancel Task** when a task is running, and a compact **Send** button shown only while the Android soft keyboard is open). Both the composer and QR manual entry shift cleanly above the Android soft keyboard.

### 4.1 Settings Modal (Persistent Across Sessions)
Tap **Settings** from either the QR scanner screen or the workspace header to configure:
- **Display Name / Nickname:** Optional name used for a local spoken greeting after pairing (*"Paired and listening, `<Name>`."*).
- **Gemini Flash-Lite Model ID:** Model ID used for Auto-Revise, `"Edit"` rewrites, and CLI reply summaries (default: `gemini-3.5-flash-lite`).
- **Fallback Gemini Model ID:** Secondary model automatically tried on `429`/`503` rate limits before switching keys (default: `gemini-2.5-flash-lite`).
- **Gemini API Key:** Enter your personal Gemini API key (`Show`/`Hide`), tap **Test Key** to verify connectivity against the selected model, or **Clear Key** to remove it. Stored separately from pairing credentials in `expo-secure-store`, so **End Session** and **Disconnect Locally** never wipe your settings.
- **Backup Gemini API Key (Optional):** Optional secondary key (with **Show/Hide**, **Test Backup**, **Clear Backup**) used automatically if the primary key is rate-limited (`429`/`503`, `60s` cooldown) or rejected (`401`/`403`), showing only a quiet visual notice.
- **Auto-Listen after Pairing:** Automatically starts continuous hands-free listening when you confirm QR pairing (default: on).
- **Spoken Reply Readback:** Speaks a 1–2 sentence summary when `bro-cli` finishes a task (default: on).
- **Auto-Revise Voice Prompts:** Automatically polishes rough Agent dictation (fixing grammar and `/context-map` filenames while preserving `/plan`) and filters unwanted background chatter in Shell Mode via Gemini Flash-Lite (default: on).

### 4.2 Hands-Free Voice, Auto-Revise & Signal Words
- Continuous listening uses a **Hybrid VAD pipeline**: a `0.5s` rolling pre-speech buffer (preventing clipped opening syllables), `120 ms` minimum speech threshold, `1.2s` trailing-silence end-of-utterance detection (`15s` max per utterance), `whisper.rn`'s bundled Silero VAD filter, and state-aware Whisper `prompt` biasing (protected against prompt-echo hallucinations). While listening is active, `expo-keep-awake` keeps the screen awake; pausing or stopping releases the wake lock.
- **2-Second Quiet Auto-Revise (when Gemini API key & Auto-Revise are enabled):**
  - **Agent Mode:** After ~2 seconds of quiet pause following voice dictation, Gemini Flash-Lite silently polishes the draft (`Polishing...`), removing filler words/typos, matching real project filenames from `/context-map`, and preserving `/plan` without auto-sending or overwriting newer speech/typing.
  - **Shell Mode:** Continuous listening stays **on**; after ~2 seconds of quiet pause, Gemini Flash-Lite strips background chatter/filler into a clean single-line shell command (never rewriting to prose or inventing destructive flags), and clears pure non-command room chatter automatically (`No shell command detected.`).
  - If you say `"Send"` / `"Send it"` before the 2-second pause finishes, Brogrammer polishes first and then asks for confirmation (skipping cleanly to raw-draft confirmation if offline, unconfigured, or rate-limited).
- Speak natural commands or any of the **Voice Signal Words** *(optional prefixes like `"Okay"`, `"Please"`, or `"Switch to"` are accepted)*:

| Signal Word / Aliases | Behavior | Spoken Cue (when unmuted) | Confirmation Required |
|---|---|---|---|
| `"Send"` / `"Send it"` / `"Send command"` / `"Sent"` / `"Sen"` | Polishes draft if needed, then prompts to confirm dispatching (blocked cleanly if a task is already running). | *"Are we confirming send?"* or *"Prompt polished. Are we confirming send?"* | Say `"Yes, send it"` / `"Yes, I want to send"` / `"Confirm send"` within `10s`, or tap the yellow **Confirm Send** pill |
| `"Change model"` / `"Switch model"` | Fetches live `agy` models (`0` Gemini quota) and posts a numbered list in chat (`1. Host Default`, `2. ...`). Speak a number (accent-tolerant matching); picks model → effort (`10s` default: current/Medium), or 4-step **Orchestrator** (`Planner` → `Effort` → `Executor` → `Effort`; `10s` defaults: `Neon` / `Medium` / `Hydrogen` / `Medium`). Say `"Cancel"` anytime to abort. | *"Pick a model number, or say Cancel."* | Spoken number selection (`10s` per step) |
| `"Effort <level>"` (`low`/`medium`/`high`/`extra high`) | Changes the active standard model's effort hands-free (clamping to that model's max, e.g., `High` on Claude Opus). | *"Switched to `<Model>`."* | No |
| `"Edit"` / `"Edit draft"` | Also works inside **Confirm Send**. Enters **Edit Mode** to capture a follow-up edit instruction, rewrites the draft via Gemini Flash-Lite (`never` auto-sends), or preserves the original draft with a non-blocking notice if offline/unconfigured/`429`. | *"Got it, what should I change?"* | No (review updated draft, then confirm via `"Send it"`) |
| `"Plan mode"` (or `"Plain mode"`) | Formats the current or next spoken prompt as `/plan <prompt>` without auto-sending. | *"Plan mode ready."* | No |
| `"Shell mode"` | Switches to **Shell Mode** (`500`-char limit) without pausing listening or sending. | *"Switched to Shell mode."* | No |
| `"Agent mode"` | Switches to **Agent Mode** (`4,000`-char limit, default on pair) without sending. | *"Switched to Agent mode."* | No |
| `"Clear"` / `"Clear draft"` / `"Start over"` | Clears the composer draft (also works during **Confirm Send** or **Polishing...**). | *"Draft cleared, go ahead."* | No |
| `"Cancel"` / `"No"` / `"Never mind"` | Aborts an active confirmation (`Send`/`Stop`/`Stop this session now`), **Polishing...**, or **Edit Mode** without losing your draft. | *"Cancelled, back to listening."* | No |
| `"Stop"` | Prompts to pause active listening or cancel a running task (stays paired). | *"Are you sure you want to stop?"* | Say `"YES, I want to stop"` / `"Yes, stop"` within `10s` |
| `"Stop this session now"` | Prompts to end the session (stops host if connected, or unpairs locally, preserves Settings, returns to QR scanner). | *"Are you sure you want to stop this session now?"* | Say `"Yes, stop this session now"` within `10s` |

> **Safety Rule:** No voice-transcribed command is ever sent without explicit confirmation (`"Send it"` → `"Yes, send it"` / `"Yes, I want to send"` or tapping the yellow **Confirm Send** pill; **Confirm Stop** remains voice-only). The `10s` countdown starts *after* Brogrammer finishes asking and pauses while Whisper is decoding, showing a neutral `Heard: "..."` hint if an answer isn't recognized.

- Tap the **centered circular Mic button** (`Pause` / `Resume` / `Mic`) at the bottom during calls or room chatter to mute the microphone and release the screen wake lock without leaving your session.
- **Mode-Aware Limits & Manual Typing:** Drafts allow up to **500 characters** in **Shell Mode** and **4,000 characters** in **Agent Mode**, and **never auto-send**. Typing a word of 2+ characters shows up to 5 tappable file-path chips from `context-map.json`. Opening the keyboard reveals a compact **Send** button inside the input box for manual submission, or tap **Cancel Task** while running to stop the active command.

### 4.3 Spoken CLI Reply Readback
- When a `bro-cli` command or Agent turn completes (`running -> false`) and **Spoken Reply Readback** is enabled:
  - If a Gemini API key is configured, `bro-mobile` calls your configured Flash-Lite model to summarize the result into **1–2 short spoken sentences** without code blocks or raw file paths, and speaks it via Android TTS (`expo-speech`).
  - If offline, unconfigured, or rate-limited (`429`), Brogrammer strips code blocks, markdown syntax, and raw file paths to speak a brief status line (or *"Task finished. Check screen for details."*).
- **Echo-Loop Guard, Mute & Interrupt:** Continuous microphone input is gated internally during TTS playback (keeping the mic hardware warm without flipping your **Mic** button to `Resume`) and unmutes **600 ms** after playback finishes (**200 ms** if interrupted early) so Whisper never transcribes Brogrammer's own voice. Toggle **Speaker On** / **Muted** to silence speech, or tap the blue **Speaking** status pill while Brogrammer is talking to stop playback immediately.

### 4.4 Shell Mode
- Runs commands in your OS shell (`powershell.exe` on Windows; `/bin/bash` or `/bin/sh` on macOS/Linux) with live output streaming.
- Standalone `cd` persists across commands within the project root (bare `cd` resets to root).
- Each command times out after **30 seconds** and runs non-interactively (interactive prompts, REPLs, and pagers are not supported).

### 4.5 Agent Mode (`agy`) & Docs-Style `PlanCard`
- Requires an authenticated `agy` CLI on your host. Each turn has a **5-minute** timeout and accepts prompts up to **4,000 characters**.
- **Safe (default):** Blocks actions requiring extra permissions and prints a notice advising you to switch to **Full-Auto**.
- **Full-Auto:** Runs without interactive permission blocks inside the `agy` sandbox.
- **New vs. Past Chats:** Tap **Chat: ... | Switch** to start **+ New Chat** (automatically includes project file context on turn 1) or select a saved chat to resume its conversation on the host. *(Resuming a past chat does not replay earlier messages into the phone screen.)*
- **Model, Effort & Orchestrator Switching:** Tap **Model: Host Default | Change** (or say **`"Change Model"`**) to pick **Host Default**, any grouped `agy` model + effort (`Low` → `XHigh`), or **Orchestrator** with separate **Planner** + **Planner Effort** and **Executor** + **Executor Effort** selections. Session-only (`--settings`) overrides keep your laptop's `~/.gemini/antigravity-cli/settings.json` untouched, preserve `--resume` chat memory, and automatically reset to **Host Default** on every new session.
- **Live Quota Telemetry:** In Agent Mode, the top-bar **`5h XX% · Wk XX%`** pill tracks the quota bucket for your active model (`Gemini Models` vs `Claude and GPT models`, color-coded green / yellow `< 25%` / red `< 10%`) and refreshes automatically after every Agent turn. Tap it to inspect reset times (`Full` at `100%`) across both buckets.
- **Docs-Style `PlanCard` Reader (`/plan`):** Running a `/plan ...` prompt captures the host's generated plan markdown (`implementation_plan.md` artifact or inline reply) into the message feed as a compact **`PlanCard`**. Tap **Open Plan** / the card to read the full plan in a formatted full-screen document view with styled headings, bullet and numbered lists, inline file/code chips, fenced code blocks, and callouts.

### 4.6 Destructive Command Guardrails (Shell Mode)
- **Blocked immediately:** Control characters, paths outside the project root, or `cd` escaping the project root.
- **Requires phone confirmation (60s modal):** Destructive verbs (`rm`, `del`, `rmdir`, `remove-item`, `chmod`, `chown`, `sudo`, `su`), destructive `git` flags (`push --force`/`-f`/`--force-with-lease`, `reset --hard`, `clean -f`), shell chaining/redirection (`>`, `>>`, `&&`, `||`, `;`, `$(`, `` ` ``), and `..` traversal. Tap **Approve** or **Deny** before the countdown expires.

### 4.7 Edit Summary & One-Tap Revert (Agent Mode)
- After a successful Agent turn in a Git repo, an **Edit Summary** card lists modified (`M`), added (`A`), and deleted (`D`) files.
- **Revert** runs immediately on tap (no extra confirmation) and rolls back **only** files that were clean before that turn. Files that already had uncommitted edits are flagged with a warning and skipped to protect your prior work.
- Revert history holds the last **50** turns in memory and clears when the daemon restarts.

### 4.8 Ending a Session & Disconnect Locally
- **Normal Shutdown:** Tap **End Session** and confirm — stops listening, releases the wake lock, shuts down the host daemon, clears saved pairing on the phone (preserving **Settings**), and returns to the QR scanner while keeping saved chat history on the laptop. You can also confirm `"Stop this session now"` by voice.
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

## 6. Security & Current Limits (`v0.2.0`)

- **Use on Trusted Private Wi-Fi Only:** LAN traffic is unencrypted `http://` / `ws://` in `v0.2.0`; avoid public or untrusted networks.
- **Optional Cloud Text Calls:** Spoken audio never leaves the phone. Only Auto-Revise prompt polishing, `"Edit"` draft rewrites, and CLI reply summaries contact Google's Gemini API over HTTPS (`x-goog-api-key`) when you configure an API key in **Settings**.
- **Single Task & Single Phone:** One command/turn runs at a time, and only one phone should connect per daemon.
- **English-Only Offline STT:** The bundled `tiny.en` model may mishear flags or code symbols; review drafts visually, use `"Edit"` or file autocomplete chips, and complete `"Send"` → `"Yes, I want to send"`.
- **Stream vs. Plan Output View:** Regular command output displays as plain stream segments (auto-scrolling on new chunks, clearing on unpair/restart), while `/plan` turns render a formatted **`PlanCard`** document reader.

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
