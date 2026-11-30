<div align="center">
  <h1>BROGRAMMER</h1>
  <p>A voice-controlled development bridge for hands-free coding and terminal execution from your phone.</p>
</div>

---

## Table of Contents

- [About](#about)
- [Features](#features)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
- [Usage](#usage)
- [Project Structure](#project-structure)
- [Contributing](#contributing)
- [License](#license)

## About

**BROGRAMMER** is a voice-controlled development bridge that lets you code and run terminal commands hands-free from your phone while keeping your laptop free for foreground work. It pairs a React Native (Expo) mobile client using offline on-device `whisper.cpp` speech-to-text with a local Python FastAPI background server via a QR-code IP and API key handshake, supporting both direct shell execution and persistent headless Antigravity (`agy`) agent sessions with directory scoping and mobile confirmation guardrails for destructive actions.

## Features

🎙️ **Remote Antigravity Control:**
Send commands to Antigravity directly from your phone, letting you trigger tasks and execute development workflows hands-free without sitting at your laptop.

💬 **Mobile Code Review & Agent Chat:**
Review code changes, get a summary from `agy` of what it edited, and communicate with it in real time from your phone using on-device `whisper.cpp`, making it easy to inspect updates and guide the agent on the go.

🔗 **CLI-to-Mobile Pairing:**
Pair the mobile app with your laptop directly through the CLI using a local network handshake, creating a fast and secure bridge between your phone and host machine.

## Getting Started

Follow these instructions to install the mobile client and set up the `brocli` host daemon on your machine.

### Prerequisites

Make sure you have the required tools installed on your host machine:

```bash
# Required for codebase context hooks
git --version

# Required for Agent Mode (must be installed and authenticated)
agy --version
```

* Both your laptop and mobile device must be connected to the **same local Wi-Fi network**.

### Installation

#### 1. Mobile Client (`bro-mobile`)
1. Download the latest `brogrammer-mobile.apk` (Android) from the [Releases](https://github.com/JohnLloydCanoy/brogrammer/releases) page.
2. Install the APK on your device and grant **Microphone** and **Camera** permissions (for offline voice transcription and QR pairing).

#### 2. Host CLI (`bro-cli`) — Quick Install (Recommended)
Install the standalone `brocli` executable directly without needing Python installed on your machine *(placeholder — installer scripts and GitHub Releases coming soon)*:

* **Windows (PowerShell):**
  ```powershell
  irm https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.ps1 | iex
  ```

* **macOS / Linux:**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.sh | sh
  ```

> **Note for Windows Users:** Because the standalone executable is packaged with PyInstaller, Windows SmartScreen may show a warning on first run. Click **More info → Run anyway** to proceed.

#### 3. Build from Source (Developers)
If you want to run or modify the source code locally:

1. Clone the repository:
   ```bash
   git clone https://github.com/JohnLloydCanoy/brogrammer.git
   cd brogrammer
   ```

2. Set up the host CLI (`bro-cli`):
   ```bash
   cd bro-cli
   python -m venv .venv
   # Windows: .venv\Scripts\activate | macOS/Linux: source .venv/bin/activate
   pip install -r requirements.txt
   ```

3. Set up the mobile client (`bro-mobile`):
   ```bash
   cd ../bro-mobile
   npm install
   npx expo run:android
   ```

## Usage

1. Navigate to your target project directory in your terminal and start the local bridge:
   ```bash
   cd /path/to/your/project
   brocli start
   ```
   *(Optional)* Run silently in the background as a daemon:
   ```bash
   brocli start --background
   ```

2. Open the **Brogrammer** mobile app and scan the QR code rendered in your terminal to pair over your local network.

3. Speak your command in **Shell Mode** (direct terminal execution) or **Agent Mode** (persistent `agy` session). Destructive commands will pause and prompt for explicit confirmation on your phone before executing.

4. Stop the background daemon when finished:
   ```bash
   brocli stop
   ```

### Network & Platform Notes

- **Firewall & LAN Access:** Allow local/private network access if your OS firewall prompts when `brocli` binds to `0.0.0.0`.
- **Wi-Fi Client Isolation:** Public, campus, or corporate Wi-Fi networks with client isolation enabled will block phone-to-laptop LAN connections.
- **Android Cleartext HTTP:** Because local communication runs over `http://` on your LAN, `bro-mobile` requires `usesCleartextTraffic: true` in its Expo Android configuration (or local TLS).
- **Daemon Process Cleanup:** `brocli stop` terminates the background server and its tracked child processes via its PID file.

## Project Structure

```text
brogrammer/
├── bro-cli/       # Python FastAPI host daemon & PyInstaller build config
├── bro-mobile/    # React Native (Expo Dev Build + whisper.cpp) mobile client
├── scripts/       # Cross-platform one-line installer scripts (install.ps1 / install.sh)
├── shared/        # Shared JSON schemas for QR auth & command payloads
└── README.md
```

## Contributing

Contributions are welcome!

1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/your-feature`).
3. Commit your changes (`git commit -m "Add your feature"`).
4. Push to the branch (`git push origin feature/your-feature`).
5. Open a Pull Request.

## License

Distributed under the MIT License. See `LICENSE` for more information.