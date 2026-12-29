![Brogrammer Banner](docs/brogrammer/banner.svg)

<p align="center">
  <img src="https://api.visitorbadge.io/api/VisitorHit?user=JohnLloydCanoy&repo=brogrammer&label=views&countColor=%233d3d3d&labelColor=%23111111" alt="Views" height="28" />
  <a href="https://github.com/JohnLloydCanoy/brogrammer/stargazers"><img src="docs/brogrammer/stats/stars.svg" alt="Stars" height="28" /></a>
  <a href="https://github.com/JohnLloydCanoy/brogrammer/commits/main"><img src="docs/brogrammer/stats/commits.svg" alt="Commits" height="28" /></a>
</p>

# Brogrammer

Control your laptop's terminal and AI coding agents from your Android phone over local Wi-Fi—by typing or speaking naturally. Brogrammer pairs via QR code or local Wi-Fi discovery, runs an on-device voice controller with native speech recognition (no API keys or cloud relays), and streams live shell or agent sessions while keeping your laptop free for other work.


![Brogrammer Data Flow and Measured Speed Stats](docs/brogrammer/stats/data-flow.svg)

## Key Features

- **On-Device AI Voice Controller (`bro-mobile/`):** Uses adaptive native OS speech recognition (`expo-speech-recognition`, preferring offline English packs with standard fallback) paired with a lazy-loaded local `Q4_K_M` instruct model (`llama.rn` + GBNF JSON grammars)—no API keys or cloud relays. Pick between **LFM2.5 1.2B Instruct** (default, `731 MB`), **Qwen2.5 1.5B Instruct** (`1.12 GB`), or **Llama 3.2 1B Instruct** (`808 MB`), or stay typing-first at `~0 MB` LLM RAM before downloading a model.
- **Multi-Tab Terminal & AI Agents (`bro-cli/`):** Run up to `6` concurrent PTY tabs (`2` default in `--eco` mode) across **`shell`**, **`agy`**, **`claude`**, and **`codex`**—switching between a structured **Chat View** and raw **`xterm.js` Terminal View** on your phone.
- **QR & LAN Wi-Fi Pairing with TLS Pinning:** One-scan QR pairing or private-LAN UDP discovery with 6-digit PIN verification, self-signed TLS pinning (`--no-tls` opt-out), 256-bit Bearer token auth, and a 500-event WebSocket replay buffer (`resume_stream`).
- **Two Official Themes (`Ink Grid` & `Kong Grid`):** Switch between inverted monochrome **Ink Grid** (default) and acid-lime carbon **Kong Grid** with the animated **Pixel Gorilla** hero and stepped pixel horizon.
- **Safety Guardrails & Remote Diagnostics:** Project-root path isolation, 60-second mobile confirmation prompts for destructive shell commands, pre-turn `git status` snapshots with one-tap scoped **Revert**, redacted mobile error streaming (`brogrammer mobile-logs`), and remote **End Session** daemon shutdown.

```mermaid
flowchart LR
    Phone["Android App (bro-mobile)\nNative STT + llama.rn + xterm.js"] -- "Local Wi-Fi\nTLS REST + /ws (Bearer Auth)" --> Host["Host Daemon (bro-cli)\nFastAPI + PTY + Guardrails"]
    Host --> Shell["Shell Tabs\n(PowerShell / bash / sh)"]
    Host --> Agents["AI Agent CLIs\n(agy / claude / codex)"]
```

---

## Prerequisites

- **Laptop (Host):**
  - `git` on `PATH` (required)
  - Optional AI CLIs on `PATH`: `agy`, `claude`, and/or `codex`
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

> Pin a specific release tag with `$env:BROGRAMMER_VERSION="v0.4.1"` (PowerShell) or `BROGRAMMER_VERSION=v0.4.1` (macOS/Linux).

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
3. Grant **Camera** (for QR pairing) and **Microphone** (for voice input) permissions when prompted.
4. *(Optional, for voice mode)* Tap the **Download** icon on Home (or **Settings → Resources Download**) to download a local `Q4_K_M` voice model and prepare the Android English speech pack. Typing works immediately without downloading a model.

---

## Quick Start

1. **Start the host daemon inside your project folder:**
   ```bash
   cd /path/to/your-project
   brogrammer start
   ```
   Brogrammer initializes `<project>/.brogrammer/`, generates `context-map.json`, sets up a local self-signed TLS certificate, binds to port `8765` (auto-incrementing if busy), broadcasts on your private LAN for discovery, and prints a pairing QR code.

   > **Windows Firewall note:** On first launch, run `brogrammer allow-firewall` (or allow `brogrammer` / Python on **Private** networks for TCP port `8765`) so your phone can reach your laptop over Wi-Fi.

2. **Pair your phone:**
   Open **Brogrammer** on Android (connected to the same Wi-Fi) and either scan the terminal QR code (**SCAN PAIRING QR**) or tap **WI-FI** to pick your laptop and confirm the 6-digit PIN.

3. **Run commands:**
   - Type directly or tap the mic to speak naturally (with `12s` natural-language or instant-tap confirmation before sending).
   - Open up to `6` concurrent tabs across **`shell`**, **`agy`**, **`claude`**, and **`codex`**, toggle between **Chat** and **Terminal** views, **Approve/Deny** destructive shell prompts within `60s`, or tap **Revert** on an edit summary card.
   - Open **`≡` → End Session** on your phone (or run `brogrammer stop` on your laptop) to cleanly shut down the daemon while preserving saved chat sessions.

---

## CLI Reference

Both `brogrammer` and `brocli` invoke the same CLI:

| Command | Description |
|---|---|
| `brogrammer start` | Start the host daemon in the foreground for the current directory and display the pairing QR code. |
| `brogrammer start --background` (`-b`) | Start the host daemon detached in the background and print the pairing QR code. |
| `brogrammer start --host <LAN-IP>` | Override the auto-detected LAN IP address. |
| `brogrammer start --port <PORT>` (`-p`) | Set starting port (default: `8765`). |
| `brogrammer start --max-tabs <1-6>` | Cap concurrent terminal tabs (default: `6`, or `2` with `--eco`). |
| `brogrammer start --eco` | Lower CPU/power usage (caps default tabs at `2`, slower idle polling). |
| `brogrammer start --no-tls` | Disable self-signed LAN TLS (plaintext HTTP/WS fallback). |
| `brogrammer start --no-broadcast` | Disable private-LAN UDP discovery and PIN pairing. |
| `brogrammer start --new-key` | Rotate the persistent host pairing key (invalidates previously paired phones). |
| `brogrammer start --verbose` (`-v`) | Show raw Uvicorn access logs and debug output. |
| `brogrammer stop` | Stop the running background daemon for the current project directory. |
| `brogrammer context-map` | Regenerate `<project>/.brogrammer/context-map.json`. |
| `brogrammer stats [--days N] [--recent N]` | Show usage statistics from `~/.brogrammer/usage-log.jsonl`. |
| `brogrammer mobile-logs [--tail N] [--level L]` | Inspect recent redacted mobile logs (`all`, `info`, `warn`, `error`) from `.brogrammer/mobile-logs.jsonl`. |
| `brogrammer allow-firewall [--port P]` | Add a Windows Firewall rule allowing inbound TCP traffic on the daemon port. |
| `brogrammer self-check` | Verify bundled runtime dependencies (`pyte`, `cryptography`, and PTY backend). |

---

## Safety & Protocol

- **Local Wi-Fi Only:** No public ports or cloud relay; all REST (`/health`, `/pair/verify`, `/sessions`, `/context-map`) and WebSocket (`/ws`) traffic requires `Authorization: Bearer <256-bit-key>`, secured by pinned self-signed TLS by default.
- **Destructive Command Guardrail:** Shell commands containing `rm`, `del`, `rmdir`, `git push --force`, `git reset --hard`, `chmod`, `sudo`, `..`, or unsafe redirects/chains pause and push a 60-second confirmation modal to your phone before executing.
- **Scoped Git Revert:** Before each Agent turn, Brogrammer snapshots `git status --porcelain` so **Revert** only rolls back files modified during that turn.
- **Message Schemas:** Full REST and WebSocket JSON schemas live in [`shared/schemas/`](shared/schemas/).

---

## Repository Structure

```text
brogrammer/
├── bro-cli/            # Python FastAPI host daemon, PTY manager, CLI, PyInstaller spec, pytest suite
├── bro-mobile/         # React Native (Expo) Android client, llama.rn voice controller, xterm.js, Jest suite
├── shared/schemas/     # Shared REST & WebSocket JSON schemas
├── scripts/            # install.ps1, install.sh, and live LAN E2E verification script
├── docs/               # Manuals, release notes, banner & stats SVG generators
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
ruff check src tests
mypy src
```

Run against another project folder during development:
```powershell
brogrammer start
```

### Mobile Client (`bro-mobile/`)

```bash
cd bro-mobile
npm ci
npm run typecheck
npm test
npm start               # Expo dev client (Metro; required for llama.rn & speech recognition)
```

*(You can also run `npm run start:go` for typing-first UI testing in Expo Go without native voice modules.)*

### Live LAN E2E & Latency Check

With `brogrammer start --no-tls` running on your host:
```powershell
.\bro-cli\.venv\Scripts\python.exe scripts\e2e_lan_verify.py --ip <LAN-IP> --port 8765 --key <API-KEY> --test-shutdown
```

---

## Releasing

Pushing a version tag matching `bro-cli/pyproject.toml` and `bro-cli/src/bro_cli/__init__.py` triggers [`.github/workflows/release.yml`](.github/workflows/release.yml):

```bash
git tag v0.4.1
git push origin v0.4.1
```

The release pipeline automatically:
1. Verifies version alignment and runs `bro-cli` (`pytest`) + `bro-mobile` (`tsc`, `jest`).
2. Publishes `brogrammer` to **PyPI** via Trusted Publishing (`pypi` environment).
3. Builds and smoke-tests standalone **PyInstaller** binaries for Windows, Linux, and macOS.
4. Builds **`brogrammer-mobile.apk`** via EAS Build (`production` profile).
5. Publishes a **GitHub Release** with all binaries, the Android APK, and `SHA256SUMS.txt`.

## Documentation

- [User Manual](docs/manual/MANUAL.md) — full setup, pairing, voice control, and troubleshooting guide
- [Architecture](docs/manual/ARCHITECTURE.md) — system design, transport, safety guardrails, and mobile architecture
- [Design System](DESIGN.md) — **Ink Grid** and **Kong Grid** tokens, typography, and layout rules
- [Contributing](CONTRIBUTING.md) — local setup, testing, and PR guidelines
- [Changelog](CHANGELOG.md) — release history

## License

MIT
