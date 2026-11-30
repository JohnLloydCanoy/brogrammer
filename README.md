<div align="center">
  <h1>BROGRAMMER</h1>
  <p>A brief description of what this project does and who it is for.</p>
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

**Remote Antigravity Control:**
Send commands to Antigravity directly from your phone, letting you trigger tasks and execute development workflows hands-free without sitting at your laptop.

**Mobile Code Review & Agent Chat:**
Review code changes, get a summary from `agy` of what it edited, and communicate with it in real time from your phone using on-device `whisper.cpp`, making it easy to inspect updates and guide the agent on the go.

**CLI-to-Mobile Pairing:**
Pair the mobile app with your laptop directly through the CLI using a local network handshake, creating a fast and secure bridge between your phone and host machine.

## Getting Started

Follow these instructions to set up the project locally.

### Prerequisites

Make sure you have the required tools installed:

```bash
# Example prerequisites
git --version
```

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/<your-username>/brogrammer.git
   cd brogrammer
   ```

2. Install dependencies:

   ```bash
   # Add your dependency installation command here
   ```

3. Configure environment variables (if applicable):

   ```bash
   cp .env.example .env
   ```

## Usage

Provide examples of how to run or use the project:

```bash
# Add your start / run command here
```

## Project Structure

```text
brogrammer/
├── bro-cli/       # CLI / host component
├── bro-mobile/    # Mobile client component
├── shared/        # Shared utilities / schemas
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

Distributed under the `[MIT]` License. See `LICENSE` for more information.
