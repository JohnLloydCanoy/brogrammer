# Releasing Brogrammer Guide

This document defines Brogrammer's versioning policy and the step-by-step process for cutting a release.

---

## Versioning Policy (Semantic Versioning)

Brogrammer follows [Semantic Versioning 2.0.0](https://semver.org/) using tags formatted as `vMAJOR.MINOR.PATCH` (e.g., `v0.1.0`).

| Segment | Example | When to Bump |
|---|---|---|
| **MAJOR** | `v1.0.0` → `v2.0.0` | Breaking changes (e.g., incompatible REST/WebSocket schema changes, removed CLI flags, or breaking mobile-to-host protocol changes). |
| **MINOR** | `v0.1.0` → `v0.2.0` | Backwards-compatible new features (e.g., new CLI flags, new UI screens, new safety checks). |
| **PATCH** | `v0.1.0` → `v0.1.1` | Backwards-compatible bug fixes, security patches, dependency fixes, or installer fixes. |

### Pre-`1.0.0` Versions (`v0.x.y`)
- While the major version is `0`, the project is in active early development.
- Breaking changes may occur in **MINOR** bumps (`v0.1.0` → `v0.2.0`); **PATCH** bumps (`v0.1.0` → `v0.1.1`) remain reserved for fixes.
- `v1.0.0` marks the first stable host-to-mobile protocol and CLI surface.

### Pre-releases (Optional)
- Use a suffix for test builds when needed: `v0.2.0-rc.1`, `v0.2.0-beta.1`.
- Keep the matching Python version format ([PEP 440](https://peps.python.org/pep-0440/)) in `bro-cli` if publishing pre-releases to PyPI (e.g., `0.2.0rc1`).

---

## Prerequisites & Required Repository Configuration

Before cutting a release, verify that the following are configured in GitHub:

1. **PyPI Trusted Publishing:** GitHub environment named `pypi` configured to publish `brogrammer` via OIDC (`pypa/gh-action-pypi-publish`).
2. **Expo / EAS Secret:** Repository secret `BROGRAMMER_TOKEN` set to a valid Expo access token for building `brogrammer-mobile.apk`.
3. **Clean `main` branch:** All PRs merged and [CI](.github/workflows/ci.yml) green on `main`.

---

## Release Checklist

Replace `X.Y.Z` with the new version (for example, `0.2.0`).

### 1. Sync `main`
```bash
git checkout main
git pull origin main
git status   # ensure working tree is clean
```

### 2. Bump Version Numbers
Update the version string in **all** of the following files so everything stays aligned:

- [bro-cli/pyproject.toml](bro-cli/pyproject.toml) → `version = "X.Y.Z"` *(enforced by CI)*
- [bro-cli/src/bro_cli/__init__.py](bro-cli/src/bro_cli/__init__.py) → `__version__ = "X.Y.Z"` *(enforced by CI)*
- [bro-mobile/app.json](bro-mobile/app.json) → `"version": "X.Y.Z"` *(controls Expo `runtimeVersion` and APK version)*

### 3. Update `CHANGELOG.md`
1. Move items from `## [Unreleased]` under a new heading:
   ```markdown
   ## [X.Y.Z] - YYYY-MM-DD
   ```
2. Leave an empty `## [Unreleased]` section at the top for future work.
3. Update the comparison links at the bottom of [CHANGELOG.md](CHANGELOG.md).

### 4. Prepare Release Notes
1. Copy [docs/release/TEMPLATE.md](docs/release/TEMPLATE.md) to `docs/release/<YEAR>/vX.Y.Z.md` (for example, `docs/release/2026/v0.2.0.md`).
2. Use the completed update plan in `docs/update/<YEAR>/vX.Y.Z.md` (if present, created from [docs/update/TEMPLATE.md](docs/update/TEMPLATE.md)) to fill in **Highlights**, **What's Changed**, and **Breaking Changes & Upgrade Notes**, replace all version/date placeholders (`vX.Y.Z`, `vPREV`, `YYYY-MM-DD`), and remove unused sections/comments.

### 5. Run Local Verification
Run the same checks CI executes:

```bash
# Host CLI (Python 3.11+)
pip install -e "./bro-cli[dev]"
pytest bro-cli/tests -q

# Mobile Client (Node 20+)
cd bro-mobile
npm ci
npm run typecheck
npm test -- --ci
cd ..
```

### 6. (Recommended) Pre-Release Staging Dry-Run via GitHub Actions
Before merging to `main` or tagging a release, test the exact CI-built Android APK and host binaries privately from your feature/working branch (for example, `working-branch`):

1. **Push your branch** to GitHub (do **not** create or push a `v*` tag yet):
   ```bash
   git push origin <your-working-branch>
   ```
2. **Trigger the Release workflow manually:**
   - Open your repository on GitHub → click the **Actions** tab → select **Release** in the left sidebar.
   - Click **Run workflow** on the right and set:
     - **Use workflow from:** `<your-working-branch>` (e.g., `working-branch`)
     - **Skip PyPI publish (for dry runs):** checked (`true`)
     - **Skip EAS Android APK build:** unchecked (`false`)
   - Click **Run workflow** (~5–10 minutes for EAS + PyInstaller).
3. **What runs during a dry-run:**
   - Runs `verify` (`pytest`, `tsc`, `jest` — tag-version check is skipped automatically because no `v*` tag is present).
   - Builds `brogrammer-mobile.apk` via `eas build --local` directly on GitHub Actions (`--profile production`, using your repository `BROGRAMMER_TOKEN` secret only to fetch remote production signing credentials—zero EAS cloud build quota consumed) and builds the Windows/Linux/macOS standalone binaries.
   - **Skips** PyPI publishing and **skips** creating a public GitHub Release; all outputs stay private inside the workflow run's **Artifacts**.
4. **Download & install on Android:**
   - Open the finished green **Release** run → scroll down to **Artifacts** → download **`brogrammer-mobile.apk`** (GitHub wraps artifacts in a `.zip`; extract it to get the `.apk`).
   - Open `brogrammer-mobile.apk` on your Android phone and tap **Update** (installs cleanly over an earlier EAS production build without wiping app data).
5. **Test live against your local host daemon (or downloaded standalone binary):**
   ```powershell
   cd <path-to-sandbox-project>
   & <path-to-brogrammer>\bro-cli\.venv\Scripts\Activate.ps1
   brogrammer start
   ```
   Verify pairing, voice/STT, new features, and error/fallback paths on the real phone before merging to `main` and continuing to Step 7.
   *(Tip: If you need rapid 1-second JS hot-reload while fixing UI bugs during QA, build a one-time Dev Client with `eas build --platform android --profile development` inside `bro-mobile/` and run `npx expo start --dev-client` alongside `brogrammer start`.)*

### 7. Commit, Tag, and Push
```bash
git add bro-cli/pyproject.toml bro-cli/src/bro_cli/__init__.py bro-mobile/app.json CHANGELOG.md docs/release/<YEAR>/vX.Y.Z.md
git commit -m "chore(release): prepare vX.Y.Z"
git push origin main

git tag -a vX.Y.Z -m "Release vX.Y.Z"
git push origin vX.Y.Z
```

---

## What Happens Automatically

Pushing a `v*` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml), which runs:

1. **Verify:** Confirms the tag matches `bro-cli/pyproject.toml` and `bro-cli/src/bro_cli/__init__.py`, then runs `pytest`, `tsc`, and `jest`.
2. **PyPI Publish:** Builds the wheel/sdist, runs `twine check`, and publishes `brogrammer` to PyPI.
3. **Standalone Binaries:** Builds and smoke-tests PyInstaller executables:
   - `brogrammer-windows-amd64.exe`
   - `brogrammer-linux-amd64`
   - `brogrammer-macos-arm64`
4. **Android APK:** Runs `eas build --platform android --profile production --local` on GitHub Actions (fetching remote signing credentials via `BROGRAMMER_TOKEN`) and validates `brogrammer-mobile.apk`.
5. **GitHub Release:** Computes `SHA256SUMS.txt` and creates the GitHub Release with all binaries, the APK, and the contents of `docs/release/<YEAR>/vX.Y.Z.md` (falling back to auto-generated release notes if no matching file exists).

---

## Post-Release Verification

1. Confirm the new version appears on [PyPI](https://pypi.org/project/brogrammer/).
2. Confirm all assets (`brogrammer-windows-amd64.exe`, `brogrammer-linux-amd64`, `brogrammer-macos-arm64`, `brogrammer-mobile.apk`, `SHA256SUMS.txt`) are attached to the [GitHub Release](https://github.com/JohnLloydCanoy/brogrammer/releases).
3. Verify the rendered GitHub Release description matches `docs/release/<YEAR>/vX.Y.Z.md` (or edit it on GitHub if needed).

---

## Fixing a Failed Release or Hotfixing

- **If the tag failed before publishing to PyPI:** Fix the issue on `main`, delete the bad tag locally and remotely, and re-tag:
  ```bash
  git tag -d vX.Y.Z
  git push origin :refs/tags/vX.Y.Z
  ```
- **If the version was already published to PyPI:** Never reuse the same version number (PyPI rejects re-uploads). Increment the **PATCH** version (`vX.Y.(Z+1)`) and release a new tag instead.
