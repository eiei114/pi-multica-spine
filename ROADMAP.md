# Roadmap

> Maintenance context for `pi-multica-spine`. Repo-level only — **not** shipped in the npm tarball.
>
> Refreshed for 2026-W50 on 2026-12-13. `ROADMAP.md` is the authoritative roadmap source; no separate roadmap file is required.

## Current release status

| Item | Value |
| --- | --- |
| Published version | **0.12.30** (npm) |
| Working-tree version | `0.12.33` |
| Roadmap freshness | Refreshed 2026-12-13 (2026-W50) |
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
| ~~R-MNT-48~~ | Add a release-status consistency guard for CHANGELOG and ROADMAP version markers | ~45 min | Completed; `scripts/check-changelog.mjs` fails when the ROADMAP `Published version` has no dated CHANGELOG entry, and `validateRoadmapFreshness` keeps the version rows aligned |
| ~~R-MNT-49~~ | Point the `docs/release.md` release checklist at `npm run check:pack-contents` instead of a bare `npm pack --dry-run` inspection | ~30 min | Completed; the checklist line ships in `docs/release.md` |
| ~~R-MNT-50~~ | Add one assertion against real `npm pack --dry-run --json` output for `check-pack-contents` | ~45 min | Completed; `packDryRunDocument` in `scripts/check-pack-contents.mjs` runs the real npm pack output |
| R-MNT-51 | Fail `check:readme` when an un-struck seed row is also listed in `## Completed seeds (reference)`, expanding `R-MNT-a..b` ranges | ~45 min | This refresh had to move `R-MNT-48`..50 by hand; nothing stops a shipped row from staying open while it is also recorded as completed, so the daily seed planner keeps handing it out |
| R-MNT-52 | Fail `check:readme` when the `Refreshed for <year-week> on <date>` marker predates the newest dated CHANGELOG release | ~45 min | `validateRoadmapFreshness` validates the version rows and the open-seed count only; this marker read 2026-12-03 while `CHANGELOG.md` already carried `0.12.31`/`0.12.32` entries dated 2026-12-10, so a stale freshness claim passes every local gate |
| R-MNT-53 | Assert the `Vault entry` script path and the two `Entry skills` names in the status table resolve under `scripts/` and `skills/` | ~30 min | The status table points at `scripts/workflow-vault-idea-entry.mjs`, `/skill:idea-to-build` and `/skill:maintenance-build`, and no check reads those rows, so a rename leaves the table naming a path that does not exist |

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
| ~~R-MNT-48~~ | `scripts/check-changelog.mjs` (`validateChangelog`) fails when the ROADMAP `Published version` has no dated CHANGELOG entry (DOT-4043), and `scripts/check-readme.mjs` `validateRoadmapFreshness` compares the `Published`/`Working-tree` rows with `package.json` |
| ~~R-MNT-49~~ | `docs/release.md` release checklist asks for `npm run check:pack-contents` and explains what it compares (DOT-4817) |
| ~~R-MNT-50~~ | `scripts/check-pack-contents.mjs` `packDryRunDocument` runs the real `npm pack --dry-run --json` and parses its output (DOT-4667) |
