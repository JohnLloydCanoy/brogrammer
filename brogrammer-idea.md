# Brogrammer Setup & Implementation Guide
hi
## Overview
Brogrammer is a voice-controlled development bridge that allows hands-free coding and terminal execution from a mobile device while keeping your laptop free for foreground tasks.

## Architecture & Tech Stack
* **Mobile Client:** React Native (Expo Dev Build) with bundled `whisper.cpp` for 100% free, offline, on-device speech-to-text transcription.
* **Local Execution Server:** Python FastAPI running asynchronously as a background daemon on the host machine.
* **Execution Bridge:**
  * **Shell Mode:** Direct host terminal commands via Python `subprocess`.
  * **Agent Mode:** Persistent headless Antigravity CLI (`agy -p --input-format stream-json --output-format stream-json`) using the local authenticated `agy` account, persisting `conversation_id` to auto-resume (`--resume`) across restarts.
* **Authentication:** Local IP + API key handshake via terminal-rendered QR code.
* **Codebase Context:** Lightweight JSON directory map maintained via startup script and Git pre-commit hooks.

## Security Guardrails
### Mobile App Guardrails
* **Payload Limits:** Enforce character/token length caps on transcribed commands.
* **Syntax Validation:** Pre-validate command formatting prior to transmission.

### Server Guardrails
* **Auth & Scope:** Verify API key on every request and confine execution to the target project directory.
* **Destructive Action Confirmation:** Require explicit mobile confirmation before running destructive shell commands or unapproved file/tool changes.