# Brogrammer Setup & Implementation Guide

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

## Functional Requirements (FR)
* **FR-1 (Voice-to-Text Command Input):** The mobile app shall transcribe spoken developer commands offline on-device using `whisper.cpp` before sending them to the host server.
* **FR-2 (CLI-to-Mobile Pairing):** The host CLI shall generate a terminal-rendered QR code containing the local IP and API key so the mobile app can pair and authenticate with the local server.
* **FR-3 (Shell Mode Execution):** The FastAPI server shall execute direct host terminal commands via Python `subprocess` within the target project directory and return stdout/stderr to the mobile client.
* **FR-4 (Agent Mode Execution & Resume):** The server shall run headless Antigravity CLI (`agy -p --input-format stream-json --output-format stream-json`) sessions using the local authenticated account and persist `conversation_id` to auto-resume (`--resume`) across restarts.
* **FR-5 (Edit Summary & Code Review):** The system shall surface `agy` edit summaries and code change feedback to the mobile client so the user can review changes and continue communicating with the agent from their phone.
* **FR-6 (Codebase Context Map):** The host shall maintain a lightweight JSON directory map via a startup script and Git pre-commit hooks for fast context lookup.
* **FR-7 (Pre-Transmission & Destructive Guardrails):** The mobile app shall enforce payload length limits and syntax validation before sending commands, and the server shall require explicit mobile confirmation before executing destructive shell commands or unapproved file/tool changes.

## Non-Functional Requirements (NFR)
* **NFR-1 (Offline Speech Processing):** Speech-to-text transcription shall run 100% locally on the mobile device via `whisper.cpp` with zero external cloud STT dependencies or API costs.
* **NFR-2 (Security & Isolation):** Every server request shall require a valid API key, and all file/command operations shall be strictly confined to the configured target project directory.
* **NFR-3 (Responsiveness & Non-Blocking Execution):** The FastAPI server shall run asynchronously as a background daemon, streaming output without blocking foreground tasks on the host laptop.
* **NFR-4 (Reliability & Session Persistence):** Agent conversations shall survive server or CLI restarts by persisting `conversation_id` and automatically resuming the session.
* **NFR-5 (Portability & Local Network Operation):** The system shall operate over the local network (LAN) between the React Native (Expo Dev Build) mobile app and the Python host daemon without requiring public internet exposure.