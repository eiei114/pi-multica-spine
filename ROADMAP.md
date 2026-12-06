# Roadmap

> Maintenance context for `pi-multica-spine`. Repo-level only — **not** shipped in the npm tarball.
>
> Refreshed for 2026-W49 on 2026-12-03. `ROADMAP.md` is the authoritative roadmap source; no separate roadmap file is required.

## Current release status

| Item | Value |
| --- | --- |
| Published version | **0.12.25** (npm) |
| Working-tree version | `0.12.28` |
| Roadmap freshness | Refreshed 2026-12-03 (2026-W49) |
| Entry skills | `/skill:idea-to-build` · `/skill:maintenance-build` |
| Vault entry | `scripts/workflow-vault-idea-entry.mjs` (offline check covered by `npm run ci`) |
| Production gate | **CLOSED** (`productionAllowed=false`) |
| Absorbed seeds | ~~R-MNT-1..42~~ through v0.12.9 |

## Short-term maintenance priorities (next 1–2 releases)

| Priority | Lane | Goal |
| --- | --- | --- |
| P0 | **Docs hygiene** | Keep README and ROADMAP aligned with registered tools, CI gates, and entry skills |
| P1 | **Entry coverage** | Wire remaining offline entry checks into `npm run ci` |
| P2 | **Live ops rehearsal** | First human-owned live `--execute` on sandbox/maintenance with gate closed |
| P3 | **Production gate** | Human opens per `docs/production-gate-decision.md` only |

## Candidate maintenance seeds

Each item is scoped to ~30–90 minutes for weekly seed planner conversion.

| ID | Task | Est. | Why needed |
| --- | --- | --- | --- |
| ~~R-MNT-43~~ | Add README "Pi skills" discovery section listing `/skill:idea-to-build` and `/skill:maintenance-build` with install + invoke paths | ~30 min | Completed and retained as the operator-facing entry-point index |
| ~~R-MNT-44~~ | Add `check:vault-idea-entry` to `npm run ci` and document vault-native flow in README | ~45 min | Completed; the offline vault check is now part of the CI gate |
| ~~R-MNT-45~~ | Add ROADMAP freshness guard to `check:readme` (version alignment + ≥3 open seeds with scope notes) | ~60 min | Completed; this refresh keeps the source current for the seed planner |
| ~~R-MNT-46~~ | Add a package manifest and pack-content freshness guard for documented shipped paths | ~45 min | Completed as `check:pack-contents`; the offline allowlist now fails the build when the tarball and the documented shipped paths drift |
| R-MNT-47 | Add deterministic offline coverage for walkthrough and maintenance smoke inputs | ~60 min | Operator-facing workflows can drift from their fixtures; a local check should catch contract changes before live runs |
| R-MNT-48 | Add a release-status consistency guard for CHANGELOG and ROADMAP version markers | ~45 min | Version metadata is duplicated across release docs; a local check prevents stale status from misleading maintainers |
| R-MNT-49 | Point the `docs/release.md` release checklist at `npm run check:pack-contents` instead of a bare `npm pack --dry-run` inspection | ~30 min | Release operators follow `docs/release.md`, which still asks for a manual tarball eyeball; the offline guard now answers that question by path |
| R-MNT-50 | Add one assertion against real `npm pack --dry-run --json` output for `check-pack-contents` | ~45 min | The unit tests pin the pack JSON shape they construct; only a real npm run proves `extractPackedPaths` still reads the npm CLI's own output |

## Completed seeds (reference)

| ID | Done in |
| --- | --- |
| ~~R-MNT-1..33~~ | v0.6.0–v0.7.8 |
| ~~R-MNT-37~~ | v0.7.9 — Idea-to-build slash entry skill |
| ~~R-MNT-38..40~~ | v0.8.0 — Fresh idea sessions, idea-entry live docs/smoke, maintenance-build skill |
| ~~R-MNT-41~~ | v0.12.9 — Maintenance entry live execute smoke (`check:maintenance-live-smoke`) |
| ~~R-MNT-42~~ | v0.12.9 — Idea session retention policy (dry-run classification + docs) |
| ~~R-MNT-43~~ | Next release — README Pi skill entry-point table for Idea-to-Build and Maintenance-build |
| ~~R-MNT-44~~ | Current release — vault-native idea entry docs and offline CI coverage |
| ~~R-MNT-45~~ | Current release — ROADMAP freshness guard in `check:readme` |
| ~~R-MNT-46~~ | Current release — `check:pack-contents` pack-content freshness guard in `npm run ci` |
