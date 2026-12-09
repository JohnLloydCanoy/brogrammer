# Brogrammer vX.Y.Z

**Release Date:** `YYYY-MM-DD`  
**Effective Date:** `YYYY-MM-DD`  
**Previous Version:** [`vPREV`](https://github.com/JohnLloydCanoy/brogrammer/releases/tag/vPREV)

> <!-- Replace with a 1–3 sentence summary of what vX.Y.Z introduces and why users should upgrade. -->
> Short overview of the `vX.Y.Z` release.

---

## Release Plan

<!--
  Use this section while building vX.Y.Z to track scope, goals, and deliverables.
  Before tagging, either remove this section or trim it to a concise summary of what shipped.
-->

- **Goal / Theme:** <!-- What is the main objective of this update? -->
- **Planned Scope:**
  - [ ] **`bro-cli`:** <!-- Planned host CLI work -->
  - [ ] **`bro-mobile`:** <!-- Planned mobile app work -->
  - [ ] **`shared` / `docs`:** <!-- Planned schema, docs, or CI work -->
- **Out of Scope / Deferred:** <!-- Anything intentionally pushed to a later release -->

---

## Highlights

<!-- List 3–5 headline improvements users will notice immediately. -->
- **[Feature / Area]:** Brief description of the headline change.
- **[Feature / Area]:** Brief description of the headline change.
- **[Feature / Area]:** Brief description of the headline change.

---

## What's Changed

<!--
  Use component prefixes so items map cleanly to CHANGELOG.md:
  - `bro-cli` (Host daemon / CLI)
  - `bro-mobile` (Android app / Whisper STT)
  - `shared` (REST / WebSocket schemas)
  - `docs` / `ci` (Documentation, installers, workflows)
-->

### Added
- **`bro-cli`:** <!-- Describe new host CLI capability -->
- **`bro-mobile`:** <!-- Describe new mobile app capability -->

### Changed
- **`bro-cli`:** <!-- Describe changed behavior -->
- **`bro-mobile`:** <!-- Describe changed behavior -->

### Fixed
- **`bro-cli`:** <!-- Describe bug fix -->
- **`bro-mobile`:** <!-- Describe bug fix -->

### Security
<!-- Delete this section if there are no security changes. -->
- <!-- Describe security fix or hardening -->

### Deprecated & Removed
<!-- Delete this section if nothing was deprecated or removed. -->
- <!-- Describe deprecated or removed items -->

---

## Breaking Changes & Upgrade Notes

<!--
  Per RELEASING.md, pre-1.0.0 MINOR releases may include breaking changes.
  State clearly whether bro-cli and bro-mobile must be upgraded together.
  Replace with "None." if there are no breaking changes.
-->

- **Host ↔ Mobile Compatibility:** <!-- e.g., Requires updating both `bro-cli` and `brogrammer-mobile.apk` to `vX.Y.Z` / Fully compatible with `vPREV`. -->
- **Migration Steps:** <!-- e.g., Re-scan the QR code on first launch, or remove if none. -->

---

## Installation & Upgrading

### Host CLI (`brogrammer` / `brocli`)

**Windows (PowerShell — Standalone Installer):**
```powershell
$env:BROGRAMMER_VERSION="vX.Y.Z"
irm https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.ps1 | iex
```

**macOS (Apple Silicon) & Linux (`x86_64` — Standalone Installer):**
```bash
BROGRAMMER_VERSION=vX.Y.Z curl -fsSL https://raw.githubusercontent.com/JohnLloydCanoy/brogrammer/main/scripts/install.sh | sh
```

**PyPI (Python 3.11+):**
```bash
pipx upgrade brogrammer
# or
uv tool upgrade brogrammer
# or
pip install --upgrade brogrammer==X.Y.Z
```

### Android Mobile App (`bro-mobile`)

1. Download **`brogrammer-mobile.apk`** from the Assets section below.
2. Open the APK on your Android device to install or update over `vPREV`.
3. Launch **Brogrammer** on the same local Wi-Fi network as your host and scan the QR code from `brogrammer start`.

---

## Release Assets & Checksums

| Asset | Platform / Target |
|---|---|
| `brogrammer-windows-amd64.exe` | Windows (`x86_64`) standalone CLI binary |
| `brogrammer-linux-amd64` | Linux (`x86_64`) standalone CLI binary |
| `brogrammer-macos-arm64` | macOS (Apple Silicon `arm64`) standalone CLI binary |
| `brogrammer-mobile.apk` | Android production APK |
| `SHA256SUMS.txt` | SHA-256 checksums for all release assets |

Verify downloads against `SHA256SUMS.txt`:

```powershell
# Windows (PowerShell)
Get-FileHash .\brogrammer-windows-amd64.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

```bash
# macOS / Linux
sha256sum -c SHA256SUMS.txt --ignore-missing
# macOS alternative:
shasum -a 256 -c SHA256SUMS.txt --ignore-missing
```

---

## Known Issues

<!-- Document known limitations or workarounds. Delete this section if none. -->
- <!-- None currently reported. -->

---

## Links & Full Changelog

- **Full Changelog:** https://github.com/JohnLloydCanoy/brogrammer/compare/vPREV...vX.Y.Z
- **Changelog File:** [`CHANGELOG.md`](https://github.com/JohnLloydCanoy/brogrammer/blob/vX.Y.Z/CHANGELOG.md)
- **PyPI Package:** https://pypi.org/project/brogrammer/X.Y.Z/

<!--
Pre-Publish Checklist (invisible when rendered on GitHub — remove before tagging if preferred):
- [ ] Replace all `X.Y.Z`, `vPREV`, and `YYYY-MM-DD` placeholders
- [ ] Finalize or remove the Release Plan section before publishing
- [ ] Fill in Highlights, What's Changed, and Breaking Changes & Upgrade Notes
- [ ] Remove unused sections and HTML placeholder comments
- [ ] Sync changes with CHANGELOG.md
- [ ] Bump versions in bro-cli/pyproject.toml, bro-cli/src/bro_cli/__init__.py, and bro-mobile/app.json
-->
