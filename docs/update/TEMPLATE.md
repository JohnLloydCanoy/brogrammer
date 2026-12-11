# Brogrammer vX.Y.Z — Update Plan

**Target Version:** `vX.Y.Z`  
**Previous Version:** `vPREV`  
**Status:** `Draft` <!-- Draft | In Progress | Ready for Release | Released -->  
**Target / Effective Date:** `YYYY-MM-DD`  
**Official Release Notes:** [`docs/release/YYYY/vX.Y.Z.md`](../../release/YYYY/vX.Y.Z.md)

---

## Goal & Theme

**Theme:** *<!-- Short release theme phrase -->*

<!-- Describe the core objective of this update and the problem(s) it solves. -->

### Goals
1. **<!-- Goal 1 Title -->:** <!-- Brief outcome -->
2. **<!-- Goal 2 Title -->:** <!-- Brief outcome -->

---

## Planned Scope

### Host CLI (`bro-cli`)
- [ ] <!-- Planned host CLI feature, fix, or refactor -->

### Mobile App (`bro-mobile`)
- [ ] <!-- Planned Android / Whisper STT / UI work -->

### Protocol & Shared Schemas (`shared/`)
- [ ] <!-- Planned REST/WebSocket schema changes (note if breaking) -->

### Docs, Installers & CI
- [ ] <!-- Planned documentation, script, or workflow updates -->

---

## Implementation Sequence

<!-- Order phases by dependency (`shared/` -> `bro-cli` -> `bro-mobile` foundations -> core features -> polish/docs) with a test gate after each phase to avoid conflicts. -->

1. **Phase 1 — Shared Protocol Contracts (`shared/`)**
   - <!-- Schema / contract updates first -->
   - *Gate:* `pytest bro-cli/tests/test_schemas.py -q`
2. **Phase 2 — Host CLI (`bro-cli`)**
   - <!-- Backend / CLI implementation -->
   - *Gate:* `pytest bro-cli/tests -q`
3. **Phase 3 — Mobile App (`bro-mobile`)**
   - <!-- Foundations / UI / core features (split into sub-phases if large) -->
   - *Gate:* `npm run typecheck` and `npm test -- --ci` in `bro-mobile/`
4. **Phase 4 — Docs Sync & Release Verification**
   - Update [`docs/manual/ARCHITECTURE.md`](../../manual/ARCHITECTURE.md), [`docs/manual/MANUAL.md`](../../manual/MANUAL.md), and [`docs/release/YYYY/vX.Y.Z.md`](../../release/YYYY/vX.Y.Z.md).
   - Run the complete `Verification & Test Plan` checklist on host + Android device.

---

## Technical & Design Notes

<!-- Capture key architecture decisions, edge cases, dependencies, or breaking-change notes. -->
- **Host ↔ Mobile Compatibility:** <!-- Compatible with vPREV / Requires coordinated upgrade -->
- **Key Decisions:** <!-- Why a specific approach was chosen -->

---

## Verification & Test Plan

- [ ] `pytest bro-cli/tests -q`
- [ ] `npm run typecheck` and `npm test -- --ci` in `bro-mobile/`
- [ ] <!-- Any manual LAN / Android device / E2E checks for this update -->

---

## Out of Scope / Deferred

<!-- Items intentionally pushed to a future release to keep vX.Y.Z focused. -->
- <!-- Deferred item (target: vNEXT) -->
