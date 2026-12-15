import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateChangelog } from "../scripts/check-changelog.mjs";
import {
  buildReadmeDocsSectionLine,
  extractCiCheckScripts,
  extractDevelopmentSection,
  extractDuplicateRoadmapSeedIds,
  extractOpenRoadmapSeeds,
  extractReadmePackageContentsPaths,
  extractRegisteredToolNames,
  extractRoadmapDocumentedVersions,
  normalizePackageContentsPath,
  README_DOCS_SECTION_ENTRIES,
  validateCiReadmeAlignment,
  validateReadme,
  validateReadmeDocsSectionAlignment,
  validateReadmePackageContents,
  validateReadmeToolAlignment,
  validateReadmeVersionScopeMarkers,
  validateRoadmapFreshness,
  runCheckReadme,
} from "../scripts/check-readme.mjs";
import {
  evaluateCoverage,
  evaluateCoverageExtensionFunctions,
  evaluateCoverageExtensionLines,
  evaluateCoverageHotspots,
  evaluateCoverageSandboxBranches,
  evaluateCoverageSandboxFunctions,
  evaluateCoverageSandboxLines,
  parseCoverageFileRows,
  parseCoverageSummary,
} from "../scripts/coverage-gate.mjs";

test("validateChangelog accepts current changelog shape", () => {
  const content = `## [Unreleased]\n\n## [0.6.0] - 2026-07-24\n\n### Added\n- item\n`;
  const result = validateChangelog(content);
  assert.equal(result.ok, true);
});

test("validateChangelog rejects missing Unreleased", () => {
  const result = validateChangelog("## [0.6.0] - 2026-07-24\n");
  assert.equal(result.ok, false);
});

test("validateChangelog requires a dated section for ROADMAP Published version", () => {
  const matching = validateChangelog(
    "## [Unreleased]\n\n## [0.12.21] - 2026-11-08\n",
    { publishedVersion: "0.12.21" },
  );
  assert.equal(matching.ok, true);

  const missing = validateChangelog(
    "## [Unreleased]\n\n## [0.12.24] - 2026-11-18\n",
    { publishedVersion: "0.12.21" },
  );
  assert.equal(missing.ok, false);
  assert.match(missing.errors.join("\n"), /ROADMAP Published version 0\.12\.21 has no dated CHANGELOG entry/);
});

const sampleCiScript = [
  "npm run build",
  "npm run check:coverage",
  "npm run check:readme",
  "npm run check:idea-entry",
].join(" && ");

const sampleCiDescription = [
  "`npm run ci` runs build, typecheck, `check:coverage`, `check:readme`, `check:idea-entry`.",
].join("\n");

const sampleReadme = [
  "Pin a specific version when you want reproducible installs:",
  "",
  "```bash",
  "pi install npm:pi-multica-spine@0.12.7",
  "```",
  "",
  "## Development",
  "",
  sampleCiDescription,
].join("\n");

const sampleRoadmap = [
  "# Roadmap",
  "",
  "## Current release status",
  "",
  "| Item | Value |",
  "| --- | --- |",
  "| Published version | **0.12.7** (npm) |",
  "| Working-tree version | `0.12.7` |",
  "",
  "## Candidate maintenance seeds",
  "",
  "| ID | Task | Est. | Why needed |",
  "| --- | --- | --- | --- |",
  "| R-MNT-45 | First scoped task | ~30 min | Keeps the first lane healthy |",
  "| R-MNT-46 | Second scoped task | ~45 min | Keeps the second lane healthy |",
  "| R-MNT-47 | Third scoped task | ~60 min | Keeps the third lane healthy |",
  "",
  "## Completed seeds (reference)",
].join("\n");

const samplePreparedRoadmap = sampleRoadmap
  .replace("| Published version | **0.12.7** (npm) |", "| Published version | **0.12.17** (npm; 0.12.18 prepared, publication pending) |")
  .replace("| Working-tree version | `0.12.7` |", "| Working-tree version | `0.12.18` |");

// Three open seeds plus one struck-through candidate that is also recorded in the
// completed table: the closed row must not count as open and must not be reported
// as a duplicate.
const sampleRoadmapWithCompletedSeeds = [
  "# Roadmap",
  "",
  "## Current release status",
  "",
  "| Item | Value |",
  "| --- | --- |",
  "| Published version | **0.12.7** (npm) |",
  "| Working-tree version | `0.12.7` |",
  "",
  "## Candidate maintenance seeds",
  "",
  "| ID | Task | Est. | Why needed |",
  "| --- | --- | --- | --- |",
  "| R-MNT-45 | First scoped task | ~30 min | Keeps the first lane healthy |",
  "| R-MNT-46 | Second scoped task | ~45 min | Keeps the second lane healthy |",
  "| R-MNT-47 | Third scoped task | ~60 min | Keeps the third lane healthy |",
  "| ~~R-MNT-44~~ | Retired task | ~30 min | Kept only as the closed-row example |",
  "",
  "## Completed seeds (reference)",
  "",
  "| ID | Done in |",
  "| --- | --- |",
  "| ~~R-MNT-38..40~~ | v0.8.0 |",
  "| ~~R-MNT-44~~ | Current release |",
].join("\n");

test("extractCiCheckScripts returns check:* scripts from package ci", () => {
  assert.deepEqual(extractCiCheckScripts(sampleCiScript), [
    "check:coverage",
    "check:readme",
    "check:idea-entry",
  ]);
});

test("validateCiReadmeAlignment accepts aligned ci description", () => {
  const result = validateCiReadmeAlignment(sampleReadme, sampleCiScript);
  assert.equal(result.ok, true);
});

test("validateCiReadmeAlignment rejects missing check scripts", () => {
  const result = validateCiReadmeAlignment(
    sampleReadme.replace("`check:idea-entry`", ""),
    sampleCiScript,
  );
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /check:idea-entry/);
});

test("extractDevelopmentSection returns content until the next heading", () => {
  const section = extractDevelopmentSection(sampleReadme + "\n\n## License\n\nMIT");
  assert.match(section, /^## Development/);
  assert.match(section, /check:idea-entry/);
  assert.doesNotMatch(section, /## License/);
});

test("validateCiReadmeAlignment rejects ci description outside Development section", () => {
  const readmeWithMisplacedLine = [
    sampleCiDescription,
    "",
    "## Development",
    "",
    "Other development notes.",
  ].join("\n");
  const result = validateCiReadmeAlignment(readmeWithMisplacedLine, sampleCiScript);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /Development section missing npm run ci description line/);
});

test("extractRegisteredToolNames returns multica tool names from extension source", () => {
  const source = [
    'name: "multica_spine_bind",',
    'name: "multica_workflow_route_preflight",',
  ].join("\n");
  assert.deepEqual(extractRegisteredToolNames(source), [
    "multica_spine_bind",
    "multica_workflow_route_preflight",
  ]);
});

test("validateReadmeDocsSectionAlignment accepts aligned workflow runbook entries", () => {
  const content = [
    "## Docs",
    ...README_DOCS_SECTION_ENTRIES.map((entry) => buildReadmeDocsSectionLine(entry)),
  ].join("\n");
  const result = validateReadmeDocsSectionAlignment(content);
  assert.equal(result.ok, true);
});

test("validateReadmeDocsSectionAlignment accepts CRLF README line endings", () => {
  const content = [
    "## Docs",
    ...README_DOCS_SECTION_ENTRIES.map((entry) => buildReadmeDocsSectionLine(entry)),
  ].join("\r\n");
  const result = validateReadmeDocsSectionAlignment(content);
  assert.equal(result.ok, true);
});

test("validateReadmeDocsSectionAlignment rejects concatenated runbook descriptions", () => {
  const content = [
    "## Docs",
    buildReadmeDocsSectionLine(README_DOCS_SECTION_ENTRIES[0]),
    buildReadmeDocsSectionLine(README_DOCS_SECTION_ENTRIES[1]),
    `${buildReadmeDocsSectionLine(README_DOCS_SECTION_ENTRIES[2])} — live sandbox \`--execute\` path — daily sandbox / Maintenance rehearsal path`,
  ].join("\n");
  const result = validateReadmeDocsSectionAlignment(content);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /workflow-production-live-execute-runbook\.md/);
});

test("validateReadmeDocsSectionAlignment ignores matching entries outside Docs section", () => {
  const content = [
    "## Docs",
    buildReadmeDocsSectionLine(README_DOCS_SECTION_ENTRIES[0]),
    buildReadmeDocsSectionLine(README_DOCS_SECTION_ENTRIES[1]),
    "## Examples",
    buildReadmeDocsSectionLine(README_DOCS_SECTION_ENTRIES[2]),
  ].join("\n");
  const result = validateReadmeDocsSectionAlignment(content);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /workflow-production-live-execute-runbook\.md/);
});

test("validateReadmeToolAlignment rejects missing registered tool references", () => {
  const extensionSource = 'name: "multica_workflow_telemetry_record"';
  const result = validateReadmeToolAlignment("# README", extensionSource);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /multica_workflow_telemetry_record/);
});

const samplePackageFiles = ["dist/", "extensions/", "lib/", "skills/", "README.md", "LICENSE", "SECURITY.md"];

const samplePackageContentsReadme = [
  "```bash",
  "pi install npm:pi-multica-spine@0.12.7",
  "```",
  "",
  "## Package contents",
  "",
  "| Path | Purpose |",
  "|---|---|",
  "| `dist/` | Compiled output |",
  "| `extensions/` | Pi extension entrypoint |",
  "| `lib/` | TypeScript sources |",
  "| `skills/` | Entry skills |",
  "| `README.md` | Public entrypoint |",
  "| `LICENSE` | MIT license |",
  "| `SECURITY.md` | Security policy |",
  "",
  "## Development",
].join("\n");

test("normalizePackageContentsPath treats trailing slash and bare names as equal", () => {
  assert.equal(normalizePackageContentsPath("dist/"), "dist");
  assert.equal(normalizePackageContentsPath("`dist/`"), "dist");
  assert.equal(normalizePackageContentsPath("./SECURITY.md"), "SECURITY.md");
  assert.equal(normalizePackageContentsPath("skills\\"), "skills");
});

test("extractReadmePackageContentsPaths returns first-column paths from the table", () => {
  assert.deepEqual(extractReadmePackageContentsPaths(samplePackageContentsReadme), [
    "dist",
    "extensions",
    "lib",
    "skills",
    "README.md",
    "LICENSE",
    "SECURITY.md",
  ]);
  assert.equal(extractReadmePackageContentsPaths("# README\n\n## Development\n"), null);
});

test("validateReadmePackageContents accepts an aligned package contents table", () => {
  const result = validateReadmePackageContents(samplePackageContentsReadme, samplePackageFiles);
  assert.equal(result.ok, true);
});

test("extractReadmePackageContentsPaths skips a colon-aligned separator row", () => {
  const readme = samplePackageContentsReadme.replace("|---|---|", "|:---|---:|");
  assert.deepEqual(extractReadmePackageContentsPaths(readme), [
    "dist",
    "extensions",
    "lib",
    "skills",
    "README.md",
    "LICENSE",
    "SECURITY.md",
  ]);
});

test("validateReadmePackageContents reports no extra path for a colon-aligned separator", () => {
  const readme = samplePackageContentsReadme.replace("|---|---|", "|:---|---:|");
  const result = validateReadmePackageContents(readme, samplePackageFiles);
  assert.equal(result.ok, true);
  assert.deepEqual(result.extra, []);
  assert.deepEqual(result.documented, [
    "dist",
    "extensions",
    "lib",
    "skills",
    "README.md",
    "LICENSE",
    "SECURITY.md",
  ]);
  assert.doesNotMatch(result.errors.join("\n"), /:---/);
});

test("validateReadmePackageContents rejects a missing skills/ row and names it", () => {
  const readme = samplePackageContentsReadme.replace("| `skills/` | Entry skills |\n", "");
  const result = validateReadmePackageContents(readme, samplePackageFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /skills/);
  assert.deepEqual(result.missing, ["skills"]);
});

test("validateReadmePackageContents rejects a row that is not shipped", () => {
  const readme = samplePackageContentsReadme.replace(
    "| `LICENSE` | MIT license |",
    "| `LICENSE` | MIT license |\n| `docs/` | Not actually shipped in this fixture |",
  );
  const result = validateReadmePackageContents(readme, samplePackageFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /not in package\.json files: docs/);
  assert.deepEqual(result.extra, ["docs"]);
});

test("validateReadmePackageContents rejects a README without the section", () => {
  const result = validateReadmePackageContents("# README\n\n## Development\n", samplePackageFiles);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /Package contents section missing/);
});

test("validateReadmePackageContents fails closed without a files list", () => {
  const result = validateReadmePackageContents(samplePackageContentsReadme, []);
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /files list unavailable/);
});

test("validateReadme wires package contents validation when asked", () => {
  const result = validateReadme(samplePackageContentsReadme, {
    packageFiles: samplePackageFiles,
    validatePackageContents: true,
  });
  assert.equal(result.ok, true);
});

test("validateReadme fails when registered tool validation is required without extension source", () => {
  const result = validateReadme(sampleReadme, {
    version: "0.12.7",
    ciScript: sampleCiScript,
    validateRegisteredTools: true,
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /extension entry source required/);
});

test("runCheckReadme fails when extension entry is unavailable", () => {
  const exitCode = runCheckReadme({
    readmePath: "README.md",
    packageJsonPath: "package.json",
    extensionPath: "extensions/__missing-index.ts",
  });
  assert.equal(exitCode, 1);
});

test("extractRoadmapDocumentedVersions returns both current version markers", () => {
  assert.deepEqual(extractRoadmapDocumentedVersions(sampleRoadmap), {
    published: "0.12.7",
    workingTree: "0.12.7",
  });
});

test("extractOpenRoadmapSeeds ignores completed entries and parses scope columns", () => {
  const roadmap = sampleRoadmap.replace(
    "| R-MNT-47 | Third scoped task | ~60 min | Keeps the third lane healthy |",
    "| ~~R-MNT-47~~ | Completed task | ~60 min | Already shipped |",
  );
  assert.deepEqual(extractOpenRoadmapSeeds(roadmap), [
    { id: "R-MNT-45", task: "First scoped task", estimate: "~30 min", scopeNote: "Keeps the first lane healthy" },
    { id: "R-MNT-46", task: "Second scoped task", estimate: "~45 min", scopeNote: "Keeps the second lane healthy" },
  ]);
});

test("validateRoadmapFreshness accepts aligned versions and three scoped seeds", () => {
  const result = validateRoadmapFreshness(sampleRoadmap, "0.12.7");
  assert.equal(result.ok, true);
  assert.equal(result.scopedSeeds.length, 3);
});

test("validateRoadmapFreshness accepts a prepared package version newer than the published version", () => {
  const roadmap = sampleRoadmap
    .replace("| Published version | **0.12.7** (npm) |", "| Published version | **0.12.17** (npm; 0.12.18 prepared, publication pending) |")
    .replace("| Working-tree version | `0.12.7` |", "| Working-tree version | `0.12.18` |");
  const result = validateRoadmapFreshness(roadmap, "0.12.18");
  assert.equal(result.ok, true);
  assert.deepEqual(result.versions, { published: "0.12.17", workingTree: "0.12.18" });
});

test("validateRoadmapFreshness rejects version drift", () => {
  const roadmap = sampleRoadmap.replace("| Working-tree version | `0.12.7` |", "| Working-tree version | `0.12.6` |");
  const result = validateRoadmapFreshness(roadmap, "0.12.7");
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /Working-tree version 0\.12\.6 does not match package\.json version 0\.12\.7/);
});

test("validateRoadmapFreshness rejects too few or unscoped open seeds", () => {
  const roadmap = sampleRoadmap
    .replace("| R-MNT-46 | Second scoped task | ~45 min | Keeps the second lane healthy |", "")
    .replace("| R-MNT-47 | Third scoped task | ~60 min | Keeps the third lane healthy |", "| R-MNT-47 | Third scoped task | ~60 min | |\n");
  const result = validateRoadmapFreshness(roadmap, "0.12.7");
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /missing scope notes.*R-MNT-47/);
  assert.match(result.errors.join("\n"), /at least 3 open seed entries with scope notes; found 1/);
});

test("validateRoadmapFreshness accepts a closed candidate that is also recorded as completed", () => {
  const result = validateRoadmapFreshness(sampleRoadmapWithCompletedSeeds, "0.12.7");
  assert.equal(result.ok, true);
  assert.deepEqual(result.duplicateSeeds, []);
  assert.deepEqual(extractDuplicateRoadmapSeedIds(sampleRoadmapWithCompletedSeeds), []);
  assert.deepEqual(result.openSeeds.map((seed) => seed.id), ["R-MNT-45", "R-MNT-46", "R-MNT-47"]);
});

test("validateRoadmapFreshness fails when one seed ID is both open and completed", () => {
  const roadmap = sampleRoadmapWithCompletedSeeds.replace(
    "| ~~R-MNT-44~~ | Current release |",
    "| ~~R-MNT-44~~ | Current release |\n| ~~R-MNT-46~~ | Current release |",
  );
  const result = validateRoadmapFreshness(roadmap, "0.12.7");
  assert.equal(result.ok, false);
  assert.deepEqual(result.duplicateSeeds, ["R-MNT-46"]);
  assert.match(result.errors.join("\n"), /both open and completed: R-MNT-46/);
  assert.deepEqual(extractDuplicateRoadmapSeedIds(roadmap), ["R-MNT-46"]);
});

test("extractDuplicateRoadmapSeedIds reports nothing when either seed table is absent", () => {
  const roadmap = sampleRoadmap.replace("## Completed seeds (reference)", "## Release notes");
  assert.deepEqual(extractDuplicateRoadmapSeedIds(roadmap), []);
  const candidateLess = sampleRoadmapWithCompletedSeeds.replace("## Candidate maintenance seeds", "## Candidate backlog");
  assert.deepEqual(extractDuplicateRoadmapSeedIds(candidateLess), []);
});

test("validateReadme accepts current README and roadmap shape", () => {
  const result = validateReadme(sampleReadme, {
    version: "0.12.7",
    ciScript: sampleCiScript,
    roadmapContent: sampleRoadmap,
  });
  assert.equal(result.ok, true);
});

test("validateReadme accepts a published pin distinct from package.json working version", () => {
  const readme = sampleReadme.replace("pi-multica-spine@0.12.7", "pi-multica-spine@0.12.17");
  const result = validateReadme(readme, {
    version: "0.12.18",
    ciScript: sampleCiScript,
    roadmapContent: samplePreparedRoadmap,
  });
  assert.equal(result.ok, true);
});

test("validateReadme rejects a pin to an unpublished package version", () => {
  const readme = sampleReadme.replace("pi-multica-spine@0.12.7", "pi-multica-spine@0.12.18");
  const result = validateReadme(readme, {
    version: "0.12.18",
    ciScript: sampleCiScript,
    roadmapContent: samplePreparedRoadmap,
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /install pin example @0\.12\.18 does not match ROADMAP published version 0\.12\.17/);
});

test("validateReadme rejects a stale pin when no roadmap is supplied", () => {
  // Regression: validateReadme must not skip pin validation just because the
  // caller omitted roadmapContent. Without a roadmap the package.json version
  // is the reference, so a stale pin still has to fail.
  const stale = ["```bash", "pi install npm:pi-multica-spine@0.0.1", "```"].join("\n");
  const staleResult = validateReadme(stale, { version: "0.12.7" });
  assert.equal(staleResult.ok, false);
  assert.equal(
    staleResult.errors.some((error) => error.includes("does not match package.json version 0.12.7")),
    true,
  );

  const current = ["```bash", "pi install npm:pi-multica-spine@0.12.7", "```"].join("\n");
  const currentResult = validateReadme(current, { version: "0.12.7" });
  assert.equal(
    currentResult.errors.some((error) => error.includes("install pin example")),
    false,
  );
});

test("validateReadme rejects unbalanced fences and stale pin", () => {
  const content = [
    "```bash",
    "pi install npm:pi-multica-spine@0.8.0",
    "```",
    "",
    "### Idea-to-build entry skill",
    "",
    "```bash",
    "open block",
  ].join("\n");
  const result = validateReadme(content, { version: "0.12.7", roadmapContent: sampleRoadmap });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /unbalanced/);
  assert.match(result.errors.join("\n"), /0\.8\.0/);
});

test("validateReadme rejects malformed npm run ci backticks", () => {
  const content = [
    "```bash",
    "pi install npm:pi-multica-spine@0.12.7",
    "```",
    "",
    "``npm run ci` runs build.",
  ].join("\n");
  const result = validateReadme(content, { version: "0.12.7", roadmapContent: sampleRoadmap });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /malformed backticks around npm run ci/);
});

test("validateReadme rejects stray fence closer after maintenance-build entry skill", () => {
  const content = [
    "```bash",
    "pi install npm:pi-multica-spine@0.12.7",
    "```",
    "",
    "productionAllowed=false).",
    "",
    "```",
    "",
    "Install into the current project",
  ].join("\n");
  const result = validateReadme(content, { version: "0.12.7", roadmapContent: sampleRoadmap });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /stray fenced-code closer after maintenance-build entry skill/);
});

test("validateReadmeVersionScopeMarkers rejects a marker older than the current minor line", () => {
  const content = [
    "```bash",
    "pi install npm:pi-multica-spine@0.12.25",
    "```",
    "",
    "## Workflow operations (v0.5.0+)",
  ].join("\n");
  const result = validateReadmeVersionScopeMarkers(content, "0.12.26");
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /version marker \(v0\.5\.0\+\) is older than the current minor line 0\.12/);
});

test("validateReadmeVersionScopeMarkers accepts current, differing-patch and absent markers", () => {
  const content = [
    "## Workflow operations (v0.12+)",
    "",
    "## Older notes (v0.12.24+)",
    "",
    "## Workflow operations",
  ].join("\n");
  const result = validateReadmeVersionScopeMarkers(content, "0.12.26");
  assert.equal(result.ok, true);
  assert.deepEqual(result.markers.map((marker) => marker.minor), ["0.12", "0.12"]);
});

test("validateReadmeVersionScopeMarkers skips the comparison when the version is unavailable", () => {
  const result = validateReadmeVersionScopeMarkers("## Workflow operations (v0.5.0+)", undefined);
  assert.equal(result.ok, true);
  assert.equal(result.markers.length, 1);
});

test("validateReadme wires the version-scope marker guard when asked", () => {
  const content = [
    "```bash",
    "pi install npm:pi-multica-spine@0.12.7",
    "```",
    "",
    "## Workflow operations (v0.5.0+)",
  ].join("\n");
  const guarded = validateReadme(content, { version: "0.12.7", validateVersionScopeMarkers: true });
  assert.equal(guarded.ok, false);
  assert.match(guarded.errors.join("\n"), /version marker/);

  const unguarded = validateReadme(content, { version: "0.12.7" });
  assert.equal(unguarded.errors.some((error) => error.includes("version marker")), false);
});

test("parseCoverageSummary averages lib and extension ts files", () => {
  const output = [
    "ℹ lib                                 |        |          |         |",
    "ℹ  foo.ts                            |  80.00 |    70.00 |   90.00 |",
    "ℹ extensions                          |        |          |         |",
    "ℹ  index.ts                          |  70.00 |    50.00 |   80.00 |",
    "ℹ  workflow-sandbox-campaign.js       |   3.50 |   100.00 |    0.00 | ignored",
  ].join("\n");
  const summary = parseCoverageSummary(output);
  assert.equal(summary.fileCount, 2);
  assert.equal(summary.lines, 75);
});

test("coverage parsing resets the section for bare TypeScript rows in a CRLF report", () => {
  const output = [
    "ℹ lib                                 |        |          |         |",
    "ℹ  index.ts                          |  80.50 |    60.00 |   90.00 |",
    "ℹ tests                               |        |          |         |",
    "ℹ  index.ts                          |  10.00 |    20.00 |   30.00 |",
    "ℹ extensions                          |        |          |         |",
    "ℹ  index.ts                          |  70.00 |    75.50 |   80.50 |",
  ].join("\r\n");

  const expectedFiles = [
    { file: "lib/index.ts", lines: 80.5, branches: 60, functions: 90 },
    { file: "extensions/index.ts", lines: 70, branches: 75.5, functions: 80.5 },
  ];
  assert.deepEqual(parseCoverageFileRows(output), expectedFiles);
  assert.deepEqual(parseCoverageSummary(output), {
    lines: 75.25,
    branches: 67.75,
    functions: 85.25,
    fileCount: 2,
    files: expectedFiles,
  });
});

const coverageGateScript = fileURLToPath(new URL("../scripts/coverage-gate.mjs", import.meta.url));

for (const { name, report, stderr } of [
  {
    name: "missing",
    stderr: 'coverage gate: cannot read "saved coverage.txt" (ENOENT); check the report path and permissions.',
  },
  {
    name: "unrecognized",
    report: "This is not a Node test coverage report.\n",
    stderr: 'coverage gate: invalid coverage report "saved coverage.txt": could not parse lib/extensions TypeScript coverage rows; use output from node --experimental-test-coverage --test.',
  },
]) {
  test(`coverage gate CLI reports a ${name} saved report without a stack trace`, (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "coverage-gate-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const reportPath = "saved coverage.txt";
    if (report !== undefined) writeFileSync(join(cwd, reportPath), report);

    const result = spawnSync(process.execPath, [coverageGateScript, reportPath], { cwd, encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr.trimEnd(), stderr);
  });
}

test("evaluateCoverage enforces thresholds", () => {
  const pass = evaluateCoverage({ lines: 76, branches: 69, functions: 79 });
  assert.equal(pass.ok, true);
  const fail = evaluateCoverage({ lines: 65, branches: 69, functions: 79 });
  assert.equal(fail.ok, false);
});

test("evaluateCoverageHotspots enforces per-file floors", () => {
  const files = [
    { file: "lib/hash.ts", lines: 100, branches: 100, functions: 100 },
    { file: "lib/state-machine.ts", lines: 100, branches: 90, functions: 100 },
    { file: "lib/jsonl-digest.ts", lines: 96, branches: 86, functions: 88 },
    { file: "lib/workflow-run-state.ts", lines: 90, branches: 87, functions: 92 },
    { file: "lib/project-workflow-binding.ts", lines: 94, branches: 66, functions: 100 },
    { file: "lib/npm-publish-classify.ts", lines: 82, branches: 74, functions: 100 },
  ];
  const pass = evaluateCoverageHotspots(files);
  assert.equal(pass.ok, true);
  const fail = evaluateCoverageHotspots([
    ...files.filter((f) => f.file !== "lib/hash.ts"),
    { file: "lib/hash.ts", lines: 50, branches: 50, functions: 50 },
  ]);
  assert.equal(fail.ok, false);
});

test("evaluateCoverageSandboxBranches enforces sandbox module branch floors", () => {
  const files = [
    { file: "lib/workflow-sandbox-campaign.ts", lines: 90, branches: 68, functions: 90 },
    { file: "lib/workflow-sandbox-fixtures.ts", lines: 55, branches: 33, functions: 66 },
    { file: "lib/workflow-controller-autopilot.ts", lines: 76, branches: 78, functions: 80 },
    { file: "lib/workflow-sandbox-human-review.ts", lines: 96, branches: 36, functions: 100 },
  ];
  const pass = evaluateCoverageSandboxBranches(files);
  assert.equal(pass.ok, true);
  const fail = evaluateCoverageSandboxBranches([
    ...files.filter((f) => f.file !== "lib/workflow-sandbox-fixtures.ts"),
    { file: "lib/workflow-sandbox-fixtures.ts", lines: 55, branches: 20, functions: 66 },
  ]);
  assert.equal(fail.ok, false);
});

test("evaluateCoverageExtensionLines enforces extension entry line floors", () => {
  const pass = evaluateCoverageExtensionLines([
    { file: "extensions/index.ts", lines: 75, branches: 68, functions: 76 },
  ]);
  assert.equal(pass.ok, true);
  const fail = evaluateCoverageExtensionLines([
    { file: "extensions/index.ts", lines: 70, branches: 68, functions: 76 },
  ]);
  assert.equal(fail.ok, false);
});

test("evaluateCoverageExtensionFunctions enforces extension entry function floors", () => {
  const pass = evaluateCoverageExtensionFunctions([
    { file: "extensions/index.ts", lines: 75, branches: 68, functions: 76 },
  ]);
  assert.equal(pass.ok, true);
  const fail = evaluateCoverageExtensionFunctions([
    { file: "extensions/index.ts", lines: 75, branches: 68, functions: 70 },
  ]);
  assert.equal(fail.ok, false);
});

test("evaluateCoverageSandboxFunctions enforces sandbox module function floors", () => {
  const files = [
    { file: "lib/workflow-sandbox-campaign.ts", lines: 90, branches: 68, functions: 90 },
    { file: "lib/workflow-sandbox-fixtures.ts", lines: 55, branches: 33, functions: 66 },
    { file: "lib/workflow-controller-autopilot.ts", lines: 76, branches: 78, functions: 80 },
    { file: "lib/workflow-sandbox-human-review.ts", lines: 96, branches: 36, functions: 100 },
  ];
  const pass = evaluateCoverageSandboxFunctions(files);
  assert.equal(pass.ok, true);
  const fail = evaluateCoverageSandboxFunctions([
    ...files.filter((f) => f.file !== "lib/workflow-controller-autopilot.ts"),
    { file: "lib/workflow-controller-autopilot.ts", lines: 76, branches: 78, functions: 70 },
  ]);
  assert.equal(fail.ok, false);
});

test("evaluateCoverageSandboxLines enforces sandbox module line floors", () => {
  const files = [
    { file: "lib/workflow-sandbox-campaign.ts", lines: 90, branches: 68, functions: 90 },
    { file: "lib/workflow-sandbox-fixtures.ts", lines: 51, branches: 33, functions: 66 },
    { file: "lib/workflow-controller-autopilot.ts", lines: 76, branches: 78, functions: 80 },
    { file: "lib/workflow-sandbox-human-review.ts", lines: 95, branches: 36, functions: 100 },
  ];
  const pass = evaluateCoverageSandboxLines(files);
  assert.equal(pass.ok, true);
  const fail = evaluateCoverageSandboxLines([
    ...files.filter((f) => f.file !== "lib/workflow-sandbox-fixtures.ts"),
    { file: "lib/workflow-sandbox-fixtures.ts", lines: 40, branches: 33, functions: 66 },
  ]);
  assert.equal(fail.ok, false);
});

test("parseCoverageFileRows prefixes extensions section rows", () => {
  const rows = parseCoverageFileRows(
    "ℹ extensions                          |        |          |         |\nℹ  index.ts                          |  70.00 |    50.00 |   80.00 |",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].file, "extensions/index.ts");
});

test("parseCoverageFileRows ignores dist js rows", () => {
  const rows = parseCoverageFileRows("ℹ  lib/foo.ts | 80.00 | 70.00 | 90.00 |\nℹ  dist/lib/foo.js | 1.00 | 100.00 | 0.00 |");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].file, "lib/foo.ts");
});
