# Contributing to Brogrammer

Thank you for considering contributing to **Brogrammer**! This guide covers how to set up your environment, run tests, and submit changes.

---

## Ways to Contribute

- **Report bugs:** Open an issue with your OS, Python/Node versions, steps to reproduce, and relevant logs.
- **Suggest features:** Open an issue describing the use case and expected behavior before starting large changes.
- **Submit pull requests:** Fix bugs, improve documentation, add tests, or implement approved features.

---

## Repository Structure

```text
brogrammer/
├── bro-cli/            # Python FastAPI host daemon, CLI, PyInstaller spec, pytest suite
├── bro-mobile/         # React Native (Expo) Android client, Whisper STT, Jest suite
├── shared/schemas/     # Shared REST & WebSocket JSON schemas
├── scripts/            # Installer scripts and LAN E2E verification
└── .github/workflows/  # CI (ci.yml) and Release CD (release.yml)
```

---

## Development Setup

### Prerequisites
- `git`
- Python **3.11+** (for `bro-cli`)
- Node.js **20+** and `npm` (for `bro-mobile`)
- Optional: authenticated `agy` CLI on `PATH` for testing Agent Mode

### 1. Fork & Clone
```bash
git clone https://github.com/<your-username>/brogrammer.git
cd brogrammer
```

### 2. Host CLI (`bro-cli/`)
```powershell
cd bro-cli
python -m venv .venv
.\.venv\Scripts\Activate.ps1        # macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
pytest tests -q
```

### 3. Mobile Client (`bro-mobile/`)
```bash
cd bro-mobile
npm ci
npm run setup:whisper   # downloads local ggml-tiny.en-q5_1.bin model
npm run typecheck
npm test
```

---

## Making Changes

### Branch Naming
Create a focused branch off `main`:
- `feat/<short-description>` — new feature
- `fix/<short-description>` — bug fix
- `docs/<short-description>` — documentation updates
- `chore/<short-description>` — tooling, CI, or maintenance

### Commit Messages
Follow [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <concise summary>
```

Examples:
- `feat(cli): add custom port range flag`
- `fix(mobile): reconnect websocket after background wake`
- `docs(readme): clarify Windows firewall setup`
- `test(cli): add destructive command guardrail cases`

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`.

### Shared Protocol & Schema Changes
If you modify any REST endpoint or WebSocket message payload:
1. Update the corresponding JSON schema in [`shared/schemas/`](shared/schemas/).
2. Update both `bro-cli` and `bro-mobile` handlers/types in the same PR.
3. Add or update contract tests covering the change.

---

## Running Checks Before Opening a PR

All pull requests targeting `main` must pass [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
# Python tests (Ubuntu & Windows in CI)
pytest bro-cli/tests -q

# Mobile TypeScript check & Jest suite
cd bro-mobile
npm run typecheck
npm test -- --ci
```

---

## Pull Request Checklist

- [ ] Scope is focused on a single bug fix, feature, or improvement.
- [ ] New behavior is covered by unit/integration tests.
- [ ] All `bro-cli` (`pytest`) and `bro-mobile` (`typecheck`, `jest`) checks pass locally.
- [ ] Documentation (`README.md`, schemas, or `CHANGELOG.md` under `## [Unreleased]`) is updated when user-facing behavior changes.
- [ ] No secrets, tokens, or local `.brogrammer/` state files are committed.

---

## Security Issues

Please **do not** open a public GitHub issue for security vulnerabilities (such as auth bypasses, command-injection bugs, or path-isolation flaws). Report them privately via GitHub Security Advisories or contact the maintainer directly.

---

## License

By contributing to Brogrammer, you agree that your contributions will be licensed under the [MIT License](LICENSE).
