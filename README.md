![Brogrammer Banner](docs/brogrammer/banner.svg)

# Brogrammer

Voice-controlled mobile-to-laptop development bridge over local Wi-Fi. Speak shell commands or AI coding prompts on your Android phone with offline Whisper speech-to-text while keeping your laptop free for foreground work.

## Key Features

- **Offline Voice-to-Text (`bro-mobile/`):** Bundles `ggml-tiny.en-q5_1.bin` via `whisper.rn` + `@fugood/react-native-audio-pcm-stream` (zero cloud STT calls), with an editable 500-char preview and keyboard fallback.
- **Two Execution Modes (`bro-cli/`):**
  - **Shell Mode:** Runs commands in your OS shell (`powershell.exe` on Windows, `/bin/bash` or `/bin/sh` on macOS/Linux) scoped to the project root, with live output streaming, 30s timeout, and full process-tree cancel.
  - **Agent Mode:** Runs headless `agy` (`--input-format stream-json --output-format stream-json`) with **Safe** (default) or **Full-Auto** modes and persistent `conversation_id` history (`--resume`) across sessions.
- **QR Pairing & Resilient Streaming:** One-scan QR pairing over local Wi-Fi, 256-bit Bearer token auth, and a 500-event WebSocket replay buffer (`resume_stream`) for seamless reconnects.
- **Built-In Safety Guardrails:** Project-root path isolation, 60-second mobile confirmation prompts for destructive shell commands, pre-turn `git status` snapshots with one-tap scoped **Revert**, and remote **End Session** daemon shutdown.

```mermaid
flowchart LR
    Phone["Android App (bro-mobile)\nOffline Whisper STT + QR Scanner"] -- "Local Wi-Fi\nREST + /ws (Bearer Auth)" --> Host["Host Daemon (bro-cli)\nFastAPI + Guardrails"]
    Host --> Shell["Shell Mode\n(PowerShell / bash / sh)"]
    Host --> Agent["Agent Mode\n(headless agy + git revert)"]
```

---

## Prerequisites

- **Laptop (Host):**
  - `git` on `PATH` (required)
  - Authenticated `agy` CLI on `PATH` (optional — required for Agent Mode)
  - Python `>= 3.11` *(only needed if installing from PyPI or developing locally; not needed for standalone binaries)*
- **Phone:** Android device on the **same local Wi-Fi network** as your laptop.

---

## Installation

### 1. Host CLI (`brogrammer` / `brocli`)

#### Option A — One-Line Standalone Installers (No Python Required)

Downloads the prebuilt executable from [GitHub Releases](https://github.com/JohnLloydCanoy/brogrammer/releases), verifies its `SHA256SUMS.txt` checksum, and adds it to your user `PATH`:

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.ps1 | iex
```
Installs to `%LOCALAPPDATA%\brogrammer\bin\brogrammer.exe`.

**macOS (Apple Silicon) & Linux (`x86_64`):**
```bash
curl -fsSL https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.sh | sh
```
Installs to `~/.local/bin/brogrammer`.

> Pin a specific release tag with `$env:BROGRAMMER_VERSION="v0.1.0"` (PowerShell) or `BROGRAMMER_VERSION=v0.1.0` (macOS/Linux).

#### Option B — PyPI (All Platforms with Python 3.11+)

```bash
pipx install brogrammer
# or
uv tool install brogrammer
# or
pip install brogrammer
```

#### Option C — Manual Download

Download the binary for your OS and `SHA256SUMS.txt` directly from [GitHub Releases](https://github.com/JohnLloydCanoy/brogrammer/releases).

---

### 2. Android Mobile App

1. Download **`brogrammer-mobile.apk`** from the latest [GitHub Release](https://github.com/JohnLloydCanoy/brogrammer/releases).
2. Open the APK on your Android phone and allow installation from your browser/file manager if prompted.
3. Grant **Camera** (for QR pairing) and **Microphone** (for offline Whisper voice input) permissions when prompted.

---

## Quick Start

1. **Start the host daemon inside your project folder:**
   ```bash
   cd /path/to/your-project
   brogrammer start
   ```
   Brogrammer initializes `<project>/.brogrammer/`, generates `context-map.json`, chains a non-destructive Git `pre-commit` hook, binds to port `8765` (auto-incrementing if busy), and prints a pairing QR code.

   > **Windows Firewall note:** On first launch, allow `brogrammer` / Python on **Private** networks for TCP port `8765` so your phone can reach your laptop over Wi-Fi.

2. **Pair your phone:**
   Open **Brogrammer** on Android (connected to the same Wi-Fi) and scan the terminal QR code.

3. **Run commands:**
   - Tap the mic (or type directly), review/edit the transcript, and send.
   - Switch between **Shell** and **Agent** (`Safe` / `Full-Auto`), pick **New** or **Past Chats**, **Cancel** running tasks, **Approve/Deny** destructive command prompts within 60s, or tap **Revert** on an Agent edit summary card.
   - Tap **End Session** on your phone (or run `brogrammer stop` on your laptop) to cleanly shut down the daemon while preserving saved chat sessions.

---

## CLI Reference

Both `brogrammer` and `brocli` invoke the same CLI:

| Command | Description |
|---|---|
| `brogrammer start` | Start the host daemon in the foreground for the current directory and display the pairing QR code. |
| `brogrammer start --background` (`-b`) | Start the host daemon detached in the background and print the pairing QR code. |
| `brogrammer start --host <LAN-IP>` | Override the auto-detected LAN IP address. |
| `brogrammer start --port <PORT>` (`-p`) | Set starting port (default: `8765`). |
| `brogrammer stop` | Stop the running background daemon for the current project directory. |
| `brogrammer context-map` | Regenerate `<project>/.brogrammer/context-map.json`. |

---

## Safety & Protocol

- **Local Wi-Fi Only:** No public ports or cloud relay; all REST (`/health`, `/pair/verify`, `/sessions`, `/context-map`) and WebSocket (`/ws`) traffic requires `Authorization: Bearer <256-bit-key>`.
- **Destructive Command Guardrail:** Shell commands containing `rm`, `del`, `rmdir`, `git push --force`, `git reset --hard`, `chmod`, `sudo`, `..`, or unsafe redirects/chains pause and push a 60-second confirmation modal to your phone before executing.
- **Scoped Git Revert:** Before each Agent turn, Brogrammer snapshots `git status --porcelain` so **Revert** only rolls back files modified during that turn.
- **Message Schemas:** Full REST and WebSocket JSON schemas live in [`shared/schemas/`](shared/schemas/).

---

## Repository Structure

```text
brogrammer/
├── bro-cli/            # Python FastAPI host daemon, CLI, PyInstaller spec, pytest suite
├── bro-mobile/         # React Native (Expo) Android client, Whisper STT, Jest suite
├── shared/schemas/     # Shared REST & WebSocket JSON schemas
├── scripts/            # install.ps1, install.sh, and live LAN E2E verification script
└── .github/workflows/  # CI (ci.yml) and Release CD (release.yml)
```

---

## Local Development & Testing

### Host CLI (`bro-cli/`)

```powershell
cd bro-cli
python -m venv .venv
.\.venv\Scripts\Activate.ps1        # macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
pytest tests -q
```

Run against another project folder during development:
```powershell
brogrammer start
```

### Mobile Client (`bro-mobile/`)

```bash
cd bro-mobile
npm ci
npm run setup:whisper   # downloads bundled ggml-tiny.en-q5_1.bin
npm run typecheck
npm test
npm start               # Expo dev client (Metro)
```

### Live LAN E2E & Latency Check

With `brogrammer start` running on your host:
```powershell
.\bro-cli\.venv\Scripts\python.exe scripts\e2e_lan_verify.py --ip <LAN-IP> --port 8765 --key <API-KEY> --test-shutdown
```

---

## Releasing

Pushing a version tag matching `bro-cli/pyproject.toml` and `bro-cli/src/bro_cli/__init__.py` triggers [`.github/workflows/release.yml`](.github/workflows/release.yml):

```bash
git tag v0.1.0
git push origin v0.1.0
```

The release pipeline automatically:
1. Verifies version alignment and runs `bro-cli` (`pytest`) + `bro-mobile` (`tsc`, `jest`).
2. Publishes `brogrammer` to **PyPI** via Trusted Publishing (`pypi` environment).
3. Builds and smoke-tests standalone **PyInstaller** binaries for Windows, Linux, and macOS.
4. Builds **`brogrammer-mobile.apk`** via EAS Build (`production` profile).
5. Publishes a **GitHub Release** with all binaries, the Android APK, and `SHA256SUMS.txt`.

## License

MIT
