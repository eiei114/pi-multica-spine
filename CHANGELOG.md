# Changelog

All notable changes to this project will be documented in this file.

This project follows semantic versioning.

## [Unreleased]

### Changed

- `check:readme` now fails on a seed ID that is still open in `## Candidate maintenance seeds` and also recorded in `## Completed seeds (reference)`: `validateRoadmapFreshness` reports the overlapping IDs through the new exported `extractDuplicateRoadmapSeedIds`, so a row that shipped cannot stay advertised to the seed planner. A struck-through candidate row is already closed, so it is neither counted as open nor reported as a duplicate, and the check still passes when a seed table is absent. `MIN_OPEN_ROADMAP_SEEDS`, the scope-note message and the version messages are unchanged.
- `npm run ci` now runs `review:guardrails` right after `check:production-gate`, so a contributor's local gate fails on the same guard that `.github/workflows/ci.yml` runs before it. The rest of the chain keeps its order, and the workflow keeps its dedicated step, triggers, `permissions: contents: read` and pinned actions; the README `## Development` description names the new step.
- `tests/ci-workflow-parity.test.mjs` reads `package.json` and `.github/workflows/ci.yml` and fails when a workflow `npm run <script>` step is not reachable from `scripts.ci` (transitively, through nested `npm run` references), so a workflow-only step cannot drift away from the local gate again. Steps that must stay CI-only go on the commented `CI_ONLY_SCRIPT_STEPS` list; `npm ci` needs no entry because it is an install command, not an `npm run <script>` step.

## [0.12.35] - 2026-12-29

### Fixed

- `review:guardrails` accepts the `npm pack --json` shape of npm 12 (a name-to-entry map). The publish workflow installs `npm@latest`, so the array-only check stopped 0.12.34 before it reached npm.
- The publish failure classifier reads the local tarball checksum from the field `npm pack --json` really uses, so a duplicate-publish rejection whose published checksum differs now fails instead of passing as already published.

## [0.12.34] - 2026-12-29

### Changed

- Pin the Pi SDK dev/test dependencies to 1.10.0 (Dependabot `pi-sdk` group, PR #174) and realign `scripts/pi-sdk-smoke-contract.mjs`, `tests/pi-sdk-smoke-contract.test.mjs` and `docs/verification/pi-sdk-smoke.json` with the installed 1.10.0 SDK so `smoke:pi` passes against the actual Pi host.
- `check:template` now requires the Pi dev-dependency baseline `1.10.x` instead of `1.7.x`, so a 1.10.0 pin no longer fails the guardrail. Pi 1.10.0's breaking change is in the `codemode` tool's `reachesTools`, which now returns no tools in favor of pending namespaces; this extension references neither `codemode` nor pending namespaces, so `build`, `typecheck` and the unit suite pass against 1.10.0 without a source change.

## [0.12.33] - 2026-12-13

### Changed

- The ROADMAP candidate-seed table no longer lists work that already shipped. `R-MNT-48`, `R-MNT-49` and `R-MNT-50` move to `## Completed seeds (reference)` with the script or document that proves each one (`scripts/check-changelog.mjs` `validateChangelog`, `docs/release.md`, `scripts/check-pack-contents.mjs` `packDryRunDocument`), so the daily seed planner stops handing out shipped rows.
- Three replacement candidates point at gaps that are still open: `check:readme` guards for a seed row that is both open and completed, for a `Refreshed for <year-week> on <date>` marker older than the newest dated CHANGELOG release, and for `Vault entry` / `Entry skills` status rows that no longer resolve in the tree.
- The ROADMAP `Published version` row records `0.12.30`, the version actually published on npm (`npm view pi-multica-spine version`), instead of the stale `0.12.25`; the README install pin follows it.
- The ROADMAP freshness header and status row are refreshed to 2026-12-13 (2026-W50), and the `Working-tree version` row stays equal to `package.json`.

## [0.12.32] - 2026-12-10

### Fixed

- Route `handoff issue identifier` and `handoff PR URL` misses, including stale PR URLs and omitted issue identifiers, to `multica_spine_handoff` when higher-priority blockers are clear instead of recommending verification again.

## [0.12.31] - 2026-12-10

### Fixed

- `jsonl-digest` no longer counts whitespace-only physical lines as `unknown` records. `parseJsonlLines` and `digestJsonlFileContent` now drop empty, CRLF-blank, space-only and tab-only lines while preserving nonblank malformed records. `computeJsonlDigest(parseJsonlLines(...))` matches `digestJsonlFileContent`, including `counts`, `lineCount` and `digest`; JSON, human-readable and CLI output contracts are unchanged.

## [0.12.30] - 2026-12-07

### Changed

- Pin the Pi SDK dev/test dependencies to 1.7.0 (Dependabot `pi-sdk` group, PR #171) and realign `scripts/pi-sdk-smoke-contract.mjs`, `tests/pi-sdk-smoke-contract.test.mjs` and `docs/verification/pi-sdk-smoke.json` with the installed 1.7.0 SDK so `smoke:pi` passes against the actual Pi host.
- `check:template` now requires the Pi dev-dependency baseline `1.7.x` instead of `1.6.x`, so a 1.7.0 pin no longer fails the guardrail. Pi 1.7.0's only breaking change removes install telemetry (`SettingsManager.getEnableInstallTelemetry()` / `setEnableInstallTelemetry()`, `PI_TELEMETRY` and `/api/report-install`), none of which this extension references; `build`, `typecheck` and the unit suite pass against 1.7.0 without a source change.

## [0.12.29] - 2026-12-07

### Fixed

- The retention dry-run no longer reports a pruned human final review artifact as `Evidence path blocked`. `classifyRetentionCandidate` now separates three evidence-path outcomes: contained, escaped (a path outside the session root, or a symlink, which stays `blocked` with the previous wording), and missing. A missing artifact reports `Review artifact missing: <relative path>` and points `next` at `/skill:idea-status --rebuild`, so an operator can tell "do not touch this session" from "re-derive the evidence". Missing artifacts are classified as `blocked`, so `buildRetentionDryRunReport` keeps its exit-code precedence (`unknown` 2 > `blocked` 1 > clean 0) and a genuine escape block is not hidden behind an undetermined record. An absent artifact is only reported as missing when its nearest existing ancestor resolves inside the session root: a directory link that points outside stays `blocked` with the escape reason even when nothing exists at the link target.

## [0.12.28] - 2026-12-06

### Fixed

- `IdeaSessionManifestStore.writeOnce` and `patch` now take the manifest file lock and re-read the manifest inside the lock, so two concurrent `writeOnce` calls for different sessions cannot both win and a concurrent `patch` cannot overwrite a racing write. A conflicting second session still fails with the existing immutability error.

## [0.12.27] - 2026-12-03

### Added

- `check:pack-contents` (`scripts/check-pack-contents.mjs`) compares the `npm pack --dry-run --json` file list with the exported `SHIPPED_PATH_ALLOWLIST` and with the README `## Package contents` table, reporting both error classes by path: `documented shipped path missing from npm pack output` and `packed path is not documented in SHIPPED_PATH_ALLOWLIST`. The manifest `files` entries are directory prefixes and `prepack` runs `npm run build`, so the real tarball holds paths (`dist/lib/*.js`, `CONTEXT.md`, `SECURITY.md`, `skills/`) that `files` alone never enumerates; this is the part the README-versus-`files` guard could not see. `package.json` itself is an explicit implicit-path allowance because npm ships the manifest without listing it.
- `check:pack-contents` is wired into `npm run ci` right after `check:readme`, and the README Development section names it in the `npm run ci` description alongside the offline, no-publish note.
- `tests/check-pack-contents.test.mjs` covers the clean case, both error classes (by path, including directory prefixes), the fail-closed paths, the pack-JSON shapes, the CLI exit codes and the allowlist-to-README sync in both directions.

## [0.12.26] - 2026-12-03

### Changed

- The README install pin now names `0.12.25`, the version actually published on npm (`npm view pi-multica-spine version`), instead of the stale `0.12.21`.
- The README `Workflow operations` heading drops its `(v0.5.0+)` version marker; the workflow scripts are no longer version-scoped in the README, so the heading no longer advertises a nine-minor-old feature line.
- `check:readme` now rejects a README version-scope marker such as `(v0.5.0+)` that is older than the current `package.json` minor line, so a stale marker cannot reappear silently.
- The ROADMAP `Published version` row records `0.12.25` so the README pin and the release-state guard agree with npm, and the freshness row is refreshed to 2026-12-03 (2026-W49).

## [0.12.25] - 2026-12-02

### Changed

- Pin the Pi SDK dev/test dependencies to 1.6.0 (Dependabot `pi-sdk` group, PR #158's update) and realign `scripts/pi-sdk-smoke-contract.mjs`, `tests/pi-sdk-smoke-contract.test.mjs` and `docs/verification/pi-sdk-smoke.json` with the installed 1.6.0 SDK so `smoke:pi` passes against the actual Pi host.
- `check:template` now requires the Pi dev-dependency baseline `1.6.x` instead of `1.5.x`, so a 1.6.0 pin no longer fails the guardrail. Pi 1.6.0 changed the extension component contract (`render()` returns `readonly string[]`); the extension registers tools and skills only and neither subclasses nor mutates `pi-tui` components, so no source change was needed.
- `jsonl-digest` reports unreadable inputs, unknown option typos and extra input paths as ordinary CLI errors with a non-zero exit instead of a Node stack trace (PR #150, #154, #156).
- `check:changelog` validates that the ROADMAP `Published version` has a dated CHANGELOG entry (PR #149), so a published version can no longer be missing its release notes.
- The coverage gate reports input errors instead of failing silently (PR #153), and idea-status reports a malformed cursor as a cursor error (PR #152).

### Tests

- `tests/spine-lib-import.test.mjs` now proves both `scripts/spine-lib-import.mjs` resolution branches with disposable temporary fixture trees instead of only loading the active checkout's real modules: `dist/lib/*.js` wins when both a compiled and a source module exist, the `lib/*.ts` source loads when the compiled file is absent (or `dist/lib/` is empty), `lib/` and `../lib/` prefixes normalize to the same module, and a missing module rejects with `ERR_MODULE_NOT_FOUND`. The fixtures never read or write the developer checkout's own `dist/`, `lib/` or packaging (PR #161).
- `examples/minimal-walkthrough/README.md` no longer implies the offline example covers everything `multica_spine_verify` checks. It now names the two live-repository checks (`git completion`, `local import closure`) the example skips, and states that its `VERIFIED` result does not predict a live verify pass because the fixture stores the placeholder `prHeadSha` `abc123`.
- `tests/minimal-walkthrough.test.mjs` skips its stale `prHeadSha` assertion when the fixture is not inside a git checkout, or is inside one whose `HEAD` cannot resolve yet (`git init` with no commit). `checkGitCompletion()` returns `{ checked: false, blockers: [] }` outside a checkout and cannot compare `prHeadSha` against an unborn `HEAD`, so the blocker cannot exist there; the assertion still runs inside a checkout with a commit.
- Cover the offline maintenance plan's live-adapter skip (PR #148), the offline maintenance docs checker on fixture trees (PR #155), coverage parsing across mixed Windows report sections (PR #157), the JSON file store atomic write/lock/stale-lock paths (PR #162) and the workflow catalog store quarantine and traversal guards (PR #163).

## [0.12.24] - 2026-11-18

### Changed

- Pin the Pi SDK dev/test dependencies to 1.5.2 (Dependabot `pi-sdk` group, PR #147) and realign `scripts/pi-sdk-smoke-contract.mjs`, `tests/pi-sdk-smoke-contract.test.mjs` and `docs/verification/pi-sdk-smoke.json` with the installed 1.5.2 SDK so `smoke:pi` passes against the actual Pi host.

## [0.12.23] - 2026-11-16

### Changed

- The README install pin now names `0.12.21`, the version actually published on npm (`npm view pi-multica-spine version`), instead of the stale `0.12.17`.
- The ROADMAP `Published version` row drops the `publication pending` wording and records `0.12.21`, so the README pin and `review:guardrails` release-state check agree with npm, and the freshness row is refreshed to 2026-11-16 (2026-W47).

## [0.12.22] - 2026-11-15

### Changed

- `check:readme` now validates the README `## Package contents` table against the `package.json` `files` list (`validateReadmePackageContents`), so a shipped path that loses its row, or a documented path the package no longer ships, fails CI with the drifting path named.
- The README `## Package contents` table lists the previously missing `skills/`, `CONTEXT.md` and `SECURITY.md` entries.
- `extractReadmePackageContentsPaths` now skips a GFM separator row with alignment colons (`|:---|`, `|---:|`, `|:---:|`), so a colon-aligned table no longer reports the separator cell as a drifting documented path.

## [0.12.21] - 2026-11-08

### Changed

- Bump `actions/setup-node` from v6 to v7 in `ci.yml` and `publish.yml` (Dependabot `github-actions-dependencies` group).
- `check:template` and `tests/smoke.test.mjs` now guard the `setup-node@v7` major for both workflows instead of pinning the stale `@v6` string, so the dependency bump no longer fails the test job.

## [0.12.20] - 2026-11-07

### Changed

- Pin Pi SDK dev/test dependencies to 1.5.0 and verify the extension against the actual Pi host.
- `check:template` validates the whole Pi dev-dependency range against the baseline minor instead of matching a substring, so `1.50.0` or `1.5.0 || 1.4.0` no longer pass.

## [0.12.19] - 2026-11-02

### Performance

- Reduce temporary memory use when digesting large JSONL task files.

## [0.12.18] - 2026-10-16

### Changed

- Pin the Pi SDK dev/test dependencies to 1.2.0 and verify the extension against the actual Pi host.
- Keep the README install example pinned to the published npm version while 0.12.18 awaits publication.

## [0.12.17] - 2026-10-15

### Fixed

- Index multi-artifact input validation to avoid repeated ledger scans.

## [0.12.16] - 2026-10-12

### Changed

- Pin Pi SDK dev/test dependencies to 1.1.0 and verify the extension against the actual Pi host.

## [0.12.15] - 2026-09-30

### Changed

- Update `@earendil-works/pi-*` dependencies to `0.99.1`.

## [0.12.14] - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish





All notable changes to this project will be documented in this file.

This project follows semantic versioning.
## [0.12.13] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish
## [0.12.12] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish
## [0.12.11] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish
## [0.12.10] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish
## [0.12.9] - 2026-08-22

### Fixed

- README Development section: list every `check:*` script from `npm run ci`, including idea-entry, idea-status, live sandbox smoke, maintenance live smoke, and maintenance-entry gates.
- `check:readme` now rejects README `npm run ci` descriptions that omit any `check:*` script wired into `package.json` `scripts.ci`.
- `check:readme` scopes the `npm run ci` description lookup to the README `## Development` section so stray matches elsewhere cannot satisfy validation.
- CodeRabbit review findings: preserve visual targets across resumed lanes/artifacts, reject malformed visual stages and non-finite asset scores, verify visual manifest hashes, propagate `--visual-target` continuation commands, and release leases after blocked routing.
- README Install section: close the version-pin code fence, remove a stray fence closer after the maintenance-build skill, fix malformed ``npm run ci`` backticks in Development, and advance the pin example to `@0.12.7`.
- `check:readme` validates README fence balance, install pin version alignment, and the known Install/Development markdown regressions.
- `check:idea-entry` now runs `scripts/ci-offline-idea-entry-check.mjs` with a fixed invocation token, matching session suffix, and stale `.ci-tmp` scratch repair so repeated local `npm run ci` runs do not fail on an existing idea session manifest.
- README workflow tools table documents `multica_workflow_telemetry_record`, `multica_workflow_route_preflight`, and the adapter migration dry-run/apply/rollback tools that were already registered in `extensions/index.ts`.
- `check:readme` now rejects README tool tables that omit any `multica_spine_*` or `multica_workflow_*` tool registered in `extensions/index.ts`.
- `check:readme` fails closed when `extensions/index.ts` cannot be read instead of skipping registered-tool validation.

### Added

- Idea session retention policy (R-MNT-42): `lib/idea-session-retention-policy.ts`, parent-receipt external-evidence classification in `retention-classifier`, operator doc `docs/idea-session-retention-policy.md`, and `check:idea-retention` CI gate.

- `check:maintenance-live-smoke` exercises the `/skill:maintenance-build` `--execute` branch with mocked Multica adapters while verifying `productionAllowed=false`.
- Explicit `--visual-target` Idea-to-Build activation for `visual`, `game`, and `ios_game`; visual sessions now require `ui_design_brief` before implementation specification and document the Tiny Loop Factory iOS UI/build/evidence loop.
- Automatic Idea Portfolio Admission issues 04–11: hash-addressed local artifact lane, Portfolio Queue global-1 admission with dry-run/apply, Promotion Receipt recovery and route-gap skip, approved Build Template Catalog entries for SwiftUI iOS / Astro Web / Tauri Windows, resumable Scaffold Resolution, delivery lifecycle reconciliation, and fleet enablement preflight gate.
- Portfolio fleet activation command, hash-verified evidence bundle, and fail-closed local-lane activation seam.
- Explicit operator-configured Multica promotion factory and `workflow-portfolio-promote` command; no ambient route or client discovery.
- Explicit one-time supervised Portfolio pilot command, required before fleet enablement and capable of emitting hash-addressed pilot evidence.
- Resume blocked promotions from their durable receipt, retaining the existing parent and workflow ledger after an interrupted artifact import.
- Use Multica CLI's positional project-status argument when activating a promoted Project.
- Activate promoted Projects with Multica's valid `in_progress` status.
- Require a hash-verified review-input package before seeding a live spec review.

### Changed

- `autoPromoteIdeaSession` now orchestrates queue fencing, receipt-based resume, project activation after all initial identities exist, and fail-closed route/template handling.
- Hermes workflow manifest includes `scaffold_resolution` between accepted `spec_review` and `implementation_plan`.
## [0.12.0] - 2026-07-24
## [0.11.0] - 2026-07-25

### Added

- Automatic Idea-to-Build promotion seam: validates a `promotion_ready` build handoff, persists a final-only Binding, imports immutable handoff lineage, creates a parent/run, and seeds independent `spec_review` idempotently.

### Changed

- Local idea stages can advance to `promotion_ready` without per-stage human approval; autonomous bindings retain only final/protected human gates.
## [0.10.1] - 2026-07-24

### Changed

- `/skill:idea-to-build --execute` now creates only a local `capture` session. It no longer creates a Multica Project, parent issue, Controller Autopilot, resource, or Work Agent Spine binding before `build_handoff`.
- Documented `build_handoff` as the boundary that reuses an exact-title planned Project or creates an implementation Project before Spine-governed implementation begins.
## [0.10.0] - 2026-07-24

### Changed

- `/skill:idea-to-build` and `workflow-idea-entry.mjs --execute` now stop after sandbox bootstrap and the initial `capture` stage.
- Full campaign execution requires explicit `--run-full-campaign`; normal stage advancement uses a human-approved, one-stage `--campaign --max-stage-cycles 1` tick.
- Idea-entry runbook documents the staged Autopilot contract and side-effect boundary.
## [0.8.0] - 2026-07-24

### Added

- Fresh sandbox session path per idea entry by default (`buildFreshCanaryPath`, R-MNT-38).
- `docs/workflow-idea-entry-live-execute-runbook.md` + pack smoke for idea-entry dry-run (R-MNT-39).
- `/skill:maintenance-build` Pi skill + `scripts/workflow-maintenance-entry.mjs` (R-MNT-40).
- `--rough-idea` / `--maintenance-brief` on `workflow-production-run.mjs` for custom parent issues.

### Changed

- `workflow-idea-entry.mjs` allocates under `pi-multica-spine-idea-sessions/` unless `--reuse-default-canary`.
- CI runs `check:maintenance-entry`; `pack:smoke` exercises installed idea-entry CLI.
- `package.json` registers `pi.skills` for maintenance-build.
## [0.7.9] - 2026-07-24

### Added

- `/skill:idea-to-build` Pi skill (`skills/idea-to-build/`) — human-initiated Idea-to-Build workflow entry (R-MNT-37).
- `scripts/workflow-idea-entry.mjs` bootstraps sandbox apply+campaign from a rough idea.
- `--rough-idea` / `--rough-idea-file` on `workflow-sandbox-canary.mjs`.

### Changed

- CI runs `check:idea-entry`.
- `package.json` ships `skills/` and registers `pi.skills`.
## [0.7.8] - 2026-07-24

### Added

- `docs/workflow-production-live-execute-runbook.md` — Maintenance live `--execute` path + failure matrix (R-MNT-31).
- Extension entry line coverage floors in `coverage-gate.mjs` (R-MNT-32).
- Committed closeout evidence reference fixture validated in CI (R-MNT-33).

### Changed

- `check:sandbox-evidence` validates `tests/fixtures/sandbox-closeout-evidence.reference.json`.
- ROADMAP: R-MNT-31..33 absorbed.
## [0.7.7] - 2026-07-24

### Added

- Live closeout evidence persists JSON + investigation markdown on `--capture` (R-MNT-28).
- `docs/workflow-sandbox-live-execute-runbook.md` with failure matrix (R-MNT-29).
- Extension entry function coverage floors in `coverage-gate.mjs` (R-MNT-30).

### Changed

- ROADMAP: R-MNT-28..30 absorbed.
## [0.7.6] - 2026-07-24

### Added

- `scripts/workflow-sandbox-closeout-evidence.mjs` — sandbox full closeout evidence schema + live capture (R-MNT-25).
- `scripts/production-gate-checklist.mjs` — production gate open rehearsal checklist; gate stays CLOSED (R-MNT-26).
- Sandbox module function coverage floors in `coverage-gate.mjs` (R-MNT-27).

### Changed

- CI runs `check:sandbox-evidence` and `check:production-gate`.
- Live `--full-closeout --execute` rehearsal captures closeout evidence when successful.
- ROADMAP: R-MNT-25..27 absorbed.
## [0.7.5] - 2026-07-24

### Added

- Sandbox full closeout rehearsal through `final_package` + human review (R-MNT-22).
- `scripts/workflow-production-rehearsal.mjs` for Maintenance lane automation (R-MNT-23).
- Sandbox module line coverage floors in `coverage-gate.mjs` (R-MNT-24).

### Changed

- `check:sandbox-rehearsal` uses `--full-closeout`; CI adds `check:production-rehearsal`.
- `workflow-production-run.mjs` accepts `--max-stage-cycles`.
- ROADMAP: R-MNT-22..24 absorbed.
## [0.7.4] - 2026-07-24

### Added

- `scripts/workflow-sandbox-rehearsal.mjs` — offline/live sandbox apply+campaign automation (R-MNT-19).
- Sandbox module branch coverage floors in `coverage-gate.mjs` (R-MNT-20).
- Pi peer version drift check in `template-resync-check.mjs` (R-MNT-21).
- `--max-stage-cycles` flag on `workflow-sandbox-canary.mjs`.

### Changed

- CI runs `check:sandbox-rehearsal`.
- ROADMAP: R-MNT-19..21 absorbed.
## [0.7.3] - 2026-07-24

### Added

- Full offline campaign walkthrough through `final_package` without ledger seeding (R-MNT-16).
- `scripts/workflow-sandbox-checklist.mjs` for automated sandbox ops preflight (R-MNT-17).
- `scripts/template-resync-check.mjs` for periodic pi-extension-template hygiene (R-MNT-18).

### Changed

- Campaign walkthrough human review runs only after natural `final_package` completion.
- CI runs `check:template` and `check:sandbox-checklist`.
- ROADMAP: R-MNT-16..18 absorbed.
## [0.7.2] - 2026-07-24

### Added

- Coverage hotspot floors + denylist in `scripts/coverage-gate.mjs` (R-MNT-13).
- Campaign walkthrough human-review rehearsal step (R-MNT-15).

### Changed

- **R-MNT-14:** `publish.yml` uses registry HTTP `curl` pre-check before `setup-node` OIDC.
- Walkthrough bootstraps a minimal repo for implementation-stage artifacts.
- ROADMAP: R-MNT-12..15 absorbed.
## [0.7.1] - 2026-07-24

### Added

- `examples/workflow-campaign-walkthrough/` — offline Hermes Campaign demo (catalog → binding → ledger → `runCanaryCampaign` with fixture live CLI).
- `npm run walkthrough` runs spine + campaign examples.

### Changed

- **R-MNT-12:** CI includes campaign walkthrough smoke.
- README and workflow ops checklist link to the new example.
## [0.7.0] - 2026-07-24

### Added

- `importSpineLibs` batch helper on `scripts/spine-lib-import.mjs`.
- `tests/spine-lib-import.test.mjs`.
- `docs/investigations/2026-07-24-template-resync-dot-823.md` (DOT-823 periodic re-sync).

### Changed

- **R-MNT-9:** workflow/jsonl CLIs load `lib/` via `importSpineLib` (dist preferred, TypeScript dev fallback).
- **R-MNT-10:** coverage gate floors raised to lines ≥ 75%, branches ≥ 68%, functions ≥ 75%.
- **R-MNT-11:** CI actions bumped to `checkout@v7` / `setup-node@v6` per pi-extension-template hygiene.
- ROADMAP: R-MNT-7..11 absorbed; next lane is onboarding expansion.
## [0.6.1] - 2026-07-24

### Added

- `scripts/pack-smoke.mjs` / `npm run pack:smoke` — install packed tarball and exercise `jsonl-digest` CLI via `dist/` (parses both array and object `npm pack --json` shapes).
- `docs/workflow-ops-checklist.md` — short sandbox + Maintenance production-run path and failure recovery.
- `docs/production-gate-decision.md` — Human Gate framework; `productionAllowed` stays `false`.

### Changed

- ROADMAP refreshed for post-0.6.0 reality (R-MNT-1..6 absorbed; new R-MNT-7..11 candidates).
- `npm run ci` includes `pack:smoke`.
## [0.6.0] - 2026-07-24

### Added

- `npm run build` emits `dist/lib/*.js` so published workflow/jsonl CLIs run from npm installs.
- `scripts/check-changelog.mjs` and `scripts/coverage-gate.mjs` wired into CI.
- `scripts/classify-npm-publish-failure.mjs` for benign npm `E403` already-published skips (R-MNT-2).
- `examples/minimal-walkthrough/` offline spine demo.
- `CONTEXT.md` and `docs/adr/0001-maintenance-bundle-v0-6-0.md`.

### Changed

- Maintenance Bundle: R-MNT-1..6 absorbed into one release (publish single-trigger already documented; coverage gate; changelog lint; README tarball notes).
- Workflow/jsonl scripts import compiled `dist/lib`.
- `CONTRIBUTING.md` documents enforced coverage floors.
## [0.5.2] - 2026-07-24

### Added

- `clearStaleDaemonTaskContext()` in `lib/multica-cli.ts` for workflow CLI hygiene.
- Production workflow run runbook (`docs/workflow-production-run-runbook.md`).

### Changed

- Sandbox canary and production run scripts auto-clear stale `.multica/daemon_task_context.json` before live Multica calls.
- ROADMAP refreshed for v0.5.1 workflow ops and live lane evidence.
- README install pin example advances to `@0.5.1`.
## [0.5.1] - 2026-07-24

### Added

- Production workflow run CLI (`scripts/workflow-production-run.mjs`, `lib/workflow-production-run.ts`) with `--start`, `--campaign`, `--human-review`, and `--report`.
- Campaign/human-review hooks for production-themed Hermes artifacts.
- README workflow operations section for v0.5.0+ scripts and color policy.

### Changed

- Install pin example advances to `@0.5.0`.
## [0.5.0] - 2026-07-23

### Added

- JSONL digest library and CLI (`lib/jsonl-digest.ts`, `scripts/jsonl-digest.mjs`) with stable sorted digests.
- Human-readable summary mode (`--human`) and opt-in color (`--color` / `--no-color`).
- Production workflow binding plan/apply (`lib/workflow-production-binding.ts`, `scripts/workflow-production-binding.mjs`).
- Human final review CLI (`--human-review`, `lib/workflow-sandbox-human-review.ts`).
- Full sandbox campaign driver (`lib/workflow-sandbox-campaign.ts`) and F1–F8 fixtures.

### Changed

- Color output preference resolved: JSON default; color opt-in on TTY.
- Sandbox canary `--apply`, `--campaign`, and `--human-review` modes documented in runbook.
- Package version advances to `0.5.0`.

### Added

- Provider telemetry snapshots with deterministic refresh jitter, allowlisted header observation, and preflight decisions (`lib/provider-telemetry.ts`).
- Fixed capability pool routing with route decision ledger records (`lib/workflow-routing.ts`).
- Controller-owned Agent Factory with lease revalidation and idempotent provisioning (`lib/workflow-agent-factory.ts`).
- Audited adapter migration dry-run, apply, and rollback helpers (`lib/workflow-adapter-migration.ts`).
- Controller tick actions for migration recovery, telemetry refresh, route recording, and agent provisioning.
- Typed Multica CLI clients for `runtime list/usage` and `agent list/get/create/skills`.
- Experimental tools: `multica_workflow_telemetry_record`, `multica_workflow_route_preflight`, `multica_workflow_adapter_migration_dry_run`, `multica_workflow_adapter_migration_apply`, `multica_workflow_adapter_migration_rollback`.
- Sandbox canary harness (`scripts/workflow-sandbox-canary.mjs`) and runbook (`docs/workflow-sandbox-canary-runbook.md`).
- Workflow stage activation model (`always`, `binding_optional`, `controller_conditional`).

### Changed

- Hermes `spec_fix` is controller-conditional; `ui_design_brief` remains binding-optional.
- Catalog `compatibleFrom` accepts canonical adapter identity strings.
- Package version advances to `0.4.0`.
## [0.3.0] - 2026-07-23

### Added

- Run-only Controller Autopilot tick loop (`lib/workflow-controller-autopilot.ts`) with lease/fencing, bounded event reconcile, orphan adoption, and generic reconciler guard for `workflow_controller`-owned stages.
- `multica_workflow_controller_tick` experimental tool to execute exactly one bounded controller action per tick with optional live parent summary writeback.
- Tests for duplicate/stale event rejection, double-acquire reject path, orphan adoption, produced-stage validation, and summary persistence (`tests/workflow-controller-autopilot.test.mjs`).
- Dedicated Hermes Idea-to-Build composite Adapter (`lib/hermes-adapter.ts`) with both external bundles pinned by full commit and canonical content digest. Runtime loading uses audited digests, never live GitHub workflow content.
- Serial Hermes Question Task resolution with provenance-bearing Answer Artifacts, unresolved-preference preservation, and deterministic answer hashes.
- Immutable Artifact relay checks with canonical stage paths, input lineage validation, explicit supersession, and recursive downstream invalidation.
- Spec-review policy for PASS / PASS WITH CHANGES / FAIL, including at most two fix cycles and terminal human-review packages.
- `multica_workflow_hermes_manifest`, `multica_workflow_hermes_question_answer`, and `multica_workflow_hermes_review_decide` tools.

### Changed

- Project Workflow Bindings may explicitly enable optional Adapter stages; optional stages are skipped by default.
- Workflow Catalog manifests may record multiple audited source bundles for dedicated composite Adapters.
- Package version advances to `0.3.0` for the Controller + Hermes workflow lane.
## [0.2.1] - 2026-07-23

### Added

- Live Multica CLI bridge (`lib/workflow-live-cli.ts`) and expanded `lib/multica-cli.ts` issue/project/autopilot clients for workflow stage issue create/assign/status, parent summary metadata writeback, artifact lineage writeback, run metadata reads, and autopilot trigger invocation.
- Workflow tools accept `live` / `writeback` flags to mirror repo-local ledger mutations onto Multica (`multica_workflow_run_create`, `multica_workflow_run_context`, `multica_workflow_stage_seed`, `multica_workflow_stage_transition`, `multica_workflow_artifact_record`, `multica_workflow_parent_summary`).
- `multica_workflow_autopilot_trigger` experimental tool for controller execution paths.
- Fixture-backed tests for the injectable CLI executor (`tests/workflow-live-cli.test.mjs`, `tests/workflow-multica-cli.test.mjs`).

### Changed

- `ProjectWorkflowBindingStore.save` validates the bound Multica project via `multica project get` when the live CLI bridge is enabled.
- Every workflow-stage metadata writeback sets `completion_authority=workflow_controller`.
## [0.2.0] - 2026-07-23

### Changed

- Remove the `push` trigger from `.github/workflows/publish.yml` so version bumps publish through the `auto-release.yml` → `workflow_dispatch` handoff only, preventing the duplicate-publish TOCTOU race (DOT-881).

### Added

- Experimental Multica workflow-adapter foundation modules under `lib/`: workflow catalog manifest validation/lifecycle, project workflow binding + compact parent issue summary, and repo-local workflow run state-ledger storage for the latest adapter-contract design.
- Experimental workflow-adapter tools: catalog put/get/list/transition, binding put/get/list, parent summary generation, workflow run create/context, stage seed/transition, artifact/question record, and effective-permission check.
## [0.1.5] - 2026-07-20

### Changed

- Align package metadata and extension patterns with pi-extension-template 0.80.x baseline (DOT-823).
- Bump package version to `0.1.5` for the patch release.

### Added

- `multica_spine_metadata_list`, `multica_spine_metadata_set`, and `multica_spine_metadata_delete` tools: CLI wrappers around `multica issue metadata list|set|delete` that force `--output json` and return the parsed key/value map. Each tool defaults to the bound issue when `issueIdentifier` is omitted, and `set` preserves the JS value type by default (overridable via `type`). These tools are independent of the `multica_spine_verify` completion gate.
- `multica_spine_add_evidence` now dedups evidence: repeated calls with the same `kind`, `command`, and `exitCode` refresh the existing record instead of appending a duplicate, keeping at most one entry per verification step.
## [0.1.4] - 2026-07-07

### Added

- `multica_spine_verify` now checks linked local issue markdown for `ready_for_multica: false` before completion.
- Optional `localIssuePath` on `multica_spine_bind` and auto-discovery under `Issues/` / vault import folders.
- Work-agent contract prompt now reminds agents to close local import issues before reporting done.
## [0.1.3] - 2026-07-04

### Added

- Add Buy Me a Coffee sponsor button to README and native GitHub funding link via `.github/FUNDING.yml`.

### Added

- `npm run test:coverage` using Node's built-in `--experimental-test-coverage` reporter; CI runs coverage in report-only mode (no enforced thresholds yet).
- Fail fast on silent hung git network commands (`git push`, `git fetch`, `git pull`, `git ls-remote`) in work-agent bash calls with a 3-minute idle transport watchdog, distinct failure output, and actionable next-step hints for auth, remote, network, credential prompt, or shell issues.
- Regression tests for git network command detection, failure classification, and silent subprocess idle abort.
## [0.1.2] - 2026-06-28

### Added

- Added git completion checks to `multica_spine_verify` so Multica work agents cannot report done while a rebase/merge is still in progress, conflict markers remain, the worktree is dirty, local commits are unpushed, or PR head SHA metadata is stale.
- Added git next-action guidance that tells agents to run `git push --force-with-lease` after successful rebase verification instead of stopping for confirmation.
## [0.1.1] - 2026-06-27

### Changed

- Align README with the current Pi extension template: add `Features`, `Install`, `Quick start`, `Package contents`, `Release`, and `Links` sections while preserving Multica spine contract, state file, and example-flow content.
## [0.1.0] - 2026-06-18

### Added

- Initial Multica Work Agent Contract extension.
- `multica_spine_bind`, `multica_spine_context`, `multica_spine_next`, `multica_spine_link_pr`, `multica_spine_add_evidence`, `multica_spine_handoff`, and `multica_spine_verify` tools.
- Repo-local `.multica-spine/` state store with opaque issue identifiers and ASCII-safe task filenames.
- State machine for `UNBOUND`, `BOUND`, `PR_LINKED`, `EVIDENCE_READY`, `HANDOFF_READY`, and `VERIFIED`.
- PR binding checker and recommended `Multica Issue: <issue-identifier>` PR body line.
- Tests for state storage, PR binding, next action, verification failure, extension registration, and short context injection.
