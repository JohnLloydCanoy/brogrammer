# Brogrammer User Manual

**Applies to:** Brogrammer `v0.1.0`  
**Last Updated:** `2026-12-09`  
**Companion Docs:** [System Architecture](./ARCHITECTURE.md) · [README](../../README.md) · [Changelog](../../CHANGELOG.md) · [Releasing Guide](../../RELEASING.md)

---

## 1. Overview & Supported Platforms

**Brogrammer** links your Android phone to your laptop over **local Wi-Fi** so you can speak or type shell commands and AI coding prompts while keeping your laptop free for foreground work. Speech-to-text runs **100% offline** on your phone.

### Prerequisites
- **Laptop (Host):** `git` on `PATH` *(required)*; authenticated `agy` CLI on `PATH` *(optional — required for Agent Mode)*; Python `>= 3.11` *(only if installing from PyPI)*.
- **Phone:** Android `7.0+` (API 24+) on the **same local Wi-Fi network** as your laptop.

### Platform Support Matrix (`v0.1.0`)

| Platform / Architecture | Standalone Binary | PyPI (`pipx` / `uv` / `pip`) | Mobile App |
|---|---|---|---|
| Windows `x86_64` (`AMD64`) | Supported (`brogrammer-windows-amd64.exe`) | Supported | — |
| Windows `ARM64` / `x86` | Not supported | Supported | — |
| macOS Apple Silicon (`arm64`) | Supported (`brogrammer-macos-arm64`) | Supported | — |
| macOS Intel (`x86_64`) | Not supported | Supported | — |
| Linux `x86_64` (glibc) | Supported (`brogrammer-linux-amd64`) | Supported | — |
| Linux `ARM64` / Alpine (`musl`) | Not supported | Supported | — |
| Android | — | — | Supported (`brogrammer-mobile.apk`) |
| iOS | — | — | Not supported in `v0.1.0` |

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
brogrammer start            # Foreground (Ctrl+C to stop)
brogrammer start -b         # Background (detached; use `brogrammer stop`)
```
- **Windows Firewall:** On first launch, allow `brogrammer` / Python on **Private** networks for TCP port `8765`.
- **Wrong IP detected (VPN / Docker / WSL):** Pass your laptop's Wi-Fi IP explicitly with `brogrammer start --host <WIFI-IP>`.

### 3.2 Pair Your Phone
1. Open **Brogrammer** on Android (same Wi-Fi) and scan the terminal QR code — or tap **Enter Host Manually** for IP, port, and API key.
2. Pairing credentials are saved in encrypted Android storage and auto-restore on reopen while the same daemon is running. *(Restarting the host generates a new API key, so re-scan the new QR code.)*

---

## 4. Using the Mobile Workspace

The workspace header shows your **project name**, connection status (`CONNECTED` / `RECONNECTING`), host `ip:port`, and **End Session**.

### 4.1 Voice Input & Command Composer
- Tap **Record Voice** (max **15s** per clip; **Stop** to transcribe, **Discard** to cancel).
  - The offline Whisper model loads lazily on the first mic tap (`Loading Whisper...`), then stays cached for the session.
  - Pause ~0.3s after tapping **Record Voice** so the opening syllable isn't clipped.
- Transcripts append into the editable text box (max **500 characters**) and **never auto-send**. You can edit or type directly at any time.
- Typing a word of 2+ characters shows up to 5 tappable file-path chips from `context-map.json`.
- Tap **Send** to run, or **Cancel** while running to stop the active command.

### 4.2 Shell Mode
- Runs commands in your OS shell (`powershell.exe` on Windows; `/bin/bash` or `/bin/sh` on macOS/Linux) with live output streaming.
- Standalone `cd` persists across commands within the project root (bare `cd` resets to root).
- Each command times out after **30 seconds** and runs non-interactively (interactive prompts, REPLs, and pagers are not supported).

### 4.3 Agent Mode (`agy`)
- Requires an authenticated `agy` CLI on your host. Each turn has a **5-minute** timeout.
- **Safe (default):** Blocks actions requiring extra permissions and prints a notice advising you to switch to **Full-Auto**.
- **Full-Auto:** Runs without interactive permission blocks inside the `agy` sandbox.
- **New vs. Past Chats:** Tap **Chat: ... | Switch** to start **+ New Chat** (automatically includes project file context on turn 1) or select a saved chat to resume its conversation on the host. *(Resuming a past chat does not replay earlier messages into the phone screen.)*

### 4.4 Destructive Command Guardrails (Shell Mode)
- **Blocked immediately:** Control characters, paths outside the project root, or `cd` escaping the project root.
- **Requires phone confirmation (60s modal):** Destructive verbs (`rm`, `del`, `rmdir`, `remove-item`, `chmod`, `chown`, `sudo`, `su`), destructive `git` flags (`push --force`/`-f`/`--force-with-lease`, `reset --hard`, `clean -f`), shell chaining/redirection (`>`, `>>`, `&&`, `||`, `;`, `$(`, `` ` ``), and `..` traversal. Tap **Approve** or **Deny** before the countdown expires.

### 4.5 Edit Summary & One-Tap Revert (Agent Mode)
- After a successful Agent turn in a Git repo, an **Edit Summary** card lists modified (`M`), added (`A`), and deleted (`D`) files.
- **Revert** runs immediately on tap (no extra confirmation) and rolls back **only** files that were clean before that turn. Files that already had uncommitted edits are flagged with a warning and skipped to protect your prior work.
- Revert history holds the last **50** turns in memory and clears when the daemon restarts.

### 4.6 Ending a Session
- **Mobile:** Tap **End Session** and confirm — shuts down the host daemon, clears saved pairing on the phone, and returns to the QR scanner while keeping saved chat history on the laptop.
- **Laptop:** Press `Ctrl+C` (foreground) or run `brogrammer stop` (background).

---

## 5. CLI & Local Files Reference

### CLI Commands

| Command | Flags / Defaults | Purpose |
|---|---|---|
| `brogrammer start` | `-b` / `--background` (`false`)<br>`--host <IP>` (auto-detect)<br>`-p` / `--port <PORT>` (`8765`, probes to `8864`) | Start the host daemon for the current directory and print the pairing QR code. |
| `brogrammer stop` | *(none)* | Stop the running daemon for the current directory and clean up runtime files. |
| `brogrammer context-map` | *(none)* | Regenerate `<project>/.brogrammer/context-map.json`. |

### Local Files Created

| Location | File | Purpose |
|---|---|---|
| `~/.brogrammer/` *(or `$BROGRAMMER_HOME`)* | `sessions.json` | Saved Agent chat IDs grouped by project path. |
| | `config.json` | Default host config (`default_port: 8765`). |
| `<project>/.brogrammer/` | `daemon.pid`, `runtime.json` | Active daemon PID and host/port metadata (removed on clean stop). |
| | `daemon.log` | Combined log file when started with `--background`. |
| | `context-map.json` | Project file index for mobile autocomplete and Agent context. |
| `<project>/.git/hooks/` | `pre-commit` | Appends a `brogrammer context-map` hook block to refresh the index on commit. |

---

## 6. Security & Current Limits (`v0.1.0`)

- **Use on Trusted Private Wi-Fi Only:** LAN traffic is unencrypted `http://` / `ws://` in `v0.1.0`; avoid public or untrusted networks.
- **Single Task & Single Phone:** One command/turn runs at a time, and only one phone should connect per daemon.
- **English-Only Offline STT:** The bundled `tiny.en` model may mishear flags or code symbols; use the editable preview and file autocomplete chips before sending.
- **Plain Output View:** Mobile output does not render ANSI colors or Markdown, auto-scrolls on new chunks, is not selectable, and clears on unpair/restart.

*(For internal mechanics and technical bottlenecks, see [ARCHITECTURE.md](./ARCHITECTURE.md).)*

---

## 7. Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| *"Could not reach laptop host"* on QR scan | Firewall blocked port `8765`, Wi-Fi AP isolation is on, or a VPN/Docker/offline `127.0.0.1` IP was selected. | Allow `brogrammer` on **Private** networks; disable AP isolation; restart with `brogrammer start --host <WIFI-IP>`. |
| *"Unauthorized"* or saved session fails on reopen | Host restarted and rotated its API key. | Scan the new QR code from `brogrammer start`. |
| Stuck on `RECONNECTING` and **End Session** won't exit | Host died or was stopped on the laptop, so it can't acknowledge shutdown. | Force-close and reopen the Android app to return to the QR scanner. |
| Agent Mode unavailable, or Safe Mode blocks actions | `agy` missing/unauthenticated, or action needs more permissions than Safe Mode allows. | Confirm `agy` works in your terminal; switch the mobile toolbar from **Safe** to **Full-Auto**. |
| Voice returns empty or clips the first word | Mic permission denied, mic busy in another app, or spoke during the ~0.25s capture warm-up. | Check Android mic permission, close other audio apps, pause ~0.3s after tapping **Record Voice**, or type instead. |
| `brogrammer start -b` times out after 5s | Cold standalone binary unpack or large repo index exceeded 5s. | Inspect `<project>/.brogrammer/daemon.log` or run `brogrammer start` in the foreground. |
| `brogrammer start` reports already running after a crash | Stale `<project>/.brogrammer/daemon.pid`. | Run `brogrammer stop` (or delete `.brogrammer/daemon.pid` and `runtime.json` if nothing is running). |
| `git commit` fails after `brogrammer start` | Project uses a non-shell `pre-commit` hook (e.g., Python `pre-commit`). | Remove the `# >>> brogrammer context-map >>>` block from `.git/hooks/pre-commit` and run `brogrammer context-map` manually. |
| Installer upgrade fails with file-in-use / `ETXTBSY` | A daemon is still running from the old binary. | Run `brogrammer stop` on all active projects, then re-run the installer. |

---

## 8. Maintenance Checklist

- [ ] Bump **Applies to** and **Last Updated** on each release
- [ ] Update platform matrix, workflows, and CLI flags when user-facing behavior changes
- [ ] Remove resolved limits and troubleshooting entries once fixed
