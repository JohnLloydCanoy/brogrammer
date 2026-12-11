# Changelog

All notable changes to **Brogrammer** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
See [RELEASING.md](RELEASING.md) for how versions are assigned and released.

## [Unreleased]

### Added
<!-- New features -->

### Changed
<!-- Changes in existing functionality -->

### Deprecated
<!-- Soon-to-be removed features -->

### Removed
<!-- Now removed features -->

### Fixed
<!-- Any bug fixes -->

### Security
<!-- Vulnerability fixes or security improvements -->

## [0.1.0] - 2026-12-07

### Added
- Host daemon CLI (`brogrammer` / `brocli`) with FastAPI REST & WebSocket server, Bearer token auth, and terminal QR pairing.
- Shell Mode (PowerShell on Windows, `bash`/`sh` on macOS/Linux) with live streaming, 30s timeout, process-tree cancel, and destructive command confirmation guardrails.
- Agent Mode wrapping headless `agy` with Safe/Full-Auto modes, persistent `conversation_id` resume, and scoped `git` revert snapshots.
- Android mobile app (`bro-mobile`) with offline Whisper STT (`ggml-tiny.en-q5_1.bin`), QR scanner, reconnect replay buffer, and remote session shutdown.
- Automated release pipeline for PyPI, standalone Windows/Linux/macOS binaries, Android APK (EAS), and `SHA256SUMS.txt`.

[Unreleased]: https://github.com/JohnLloydCanoy/brogrammer/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/JohnLloydCanoy/brogrammer/releases/tag/v0.1.0
