# AGENTS.md - Brogrammer

Read this file before planning, editing, or running commands in this repository.

## Source of Truth
Follow these files in order of priority:
1. docs/manual/ARCHITECTURE.md
2. .agent/rules/ and .agent/SKILLS/
3. docs/update/2026/ (active update plans)

If a request conflicts with ARCHITECTURE.md or .agent/rules/, stop and ask before editing.

## Tech Stack
- bro-cli/: Python (FastAPI) host daemon and BroCLI managing headless agy sessions over local Wi-Fi. Use a Python virtual environment (venv).
- bro-mobile/: React Native (Expo Dev Build) mobile client with offline speech-to-text (whisper.cpp / whisper.rn).
- shared/: Shared schemas and protocol contracts. Keep bro-cli and bro-mobile in sync when changing this folder.
- scripts/: Build and automation scripts.
- docs/: Manuals, release notes, and update plans.

## The Gardener Plugin
Always use the gardener plugin for every task in this repository.
- Never disable or bypass gardener or its automatic Stop hook.
- Fix every flagged issue before finishing, including silent errors, safety bypasses, and code bloat.
- Resolve the root cause in code instead of suppressing warnings.

## Coding Standards
- Only edit files needed for the active goal. Avoid unrequested refactors or dependency changes.
- Handle errors explicitly. Never swallow exceptions or add silent fallbacks.
- Keep code concise with no dead code or unnecessary abstractions.
- Add or update automated tests for every fix or feature, and verify they pass.

## Workflow
1. Implement only one goal at a time from an update plan.
2. Outline the files you will change before editing.
3. Do not generate brand logos or visual assets; only wire up paths after the files exist.
4. Run tests, let gardener validate the diff, and stop for review and commit.