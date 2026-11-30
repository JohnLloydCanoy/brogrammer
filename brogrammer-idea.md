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
* **FR-1 (Voice-to-Text Command Input):** The mobile app shall transcribe spoken commands (up to 15 seconds) offline via `whisper.cpp` within **3 seconds** of recording stop, enforcing a **<= 500-character** payload cap before transmission.
* **FR-2 (CLI-to-Mobile Pairing):** The host CLI shall render a QR code containing the local IP and a **256-bit API key** so the mobile app can pair and authenticate over LAN within **2 seconds** of scanning.
* **FR-3 (Shell Mode Execution):** The FastAPI server shall execute scoped host commands via Python `subprocess`, begin streaming `stdout`/`stderr` within **500 ms**, return the final exit code, and enforce a default **30-second** command timeout.
* **FR-4 (Agent Mode Execution & Resume):** The server shall run headless `agy -p --input-format stream-json --output-format stream-json` sessions, persist **100%** of active `conversation_id` values locally upon creation, and auto-resume (`--resume`) within **3 seconds** after a daemon restart.
* **FR-5 (Edit Summary & Code Review):** Within **1 second** of each `agy` turn completing, the server shall deliver a structured edit summary (modified file paths and change overview) to the mobile client for review and follow-up voice/text replies.
* **FR-6 (Codebase Context Map):** The startup script and Git pre-commit hook shall generate a lightweight JSON directory map covering **100%** of tracked project files (excluding ignored paths) within **2 seconds**.
* **FR-7 (Guardrails & Destructive Action Confirmation):** The mobile app shall validate command syntax and payload limits before sending, and the server shall block **100%** of flagged destructive commands or unapproved file/tool changes, pushing a mobile confirmation prompt within **1 second** that auto-expires after **60 seconds** if unapproved.

## Non-Functional Requirements (NFR)
* **NFR-1 (Offline Speech Processing):** Speech-to-text shall run **100% locally** via `whisper.cpp` with **0 external cloud STT calls** and complete transcription within **3 seconds** for standard voice commands.
* **NFR-2 (Security & Isolation):** **100%** of server requests shall be authenticated via API key and **100%** of file/command paths validated within the target project directory in **<= 10 ms** per request.
* **NFR-3 (Responsiveness & Non-Blocking Execution):** The asynchronous FastAPI daemon shall acknowledge incoming mobile requests within **200 ms** while keeping host laptop foreground tasks unblocked.
* **NFR-4 (Reliability & Session Persistence):** **100%** of `agy` `conversation_id` records shall survive server/CLI restarts and restore active context within **3 seconds** of reconnection.
* **NFR-5 (Portability & Local Network Operation):** The React Native (Expo Dev Build) client and Python FastAPI daemon shall communicate over LAN with **<= 100 ms** local round-trip overhead and **0 public internet ports** exposed.