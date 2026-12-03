import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  extractPackedPaths,
  IMPLICIT_PACK_PATHS,
  normalizeAllowlistEntry,
  normalizePackPath,
  parsePackJson,
  SHIPPED_PATH_ALLOWLIST,
  validateAllowlistReadmeSync,
  validatePackContents,
} from "../scripts/check-pack-contents.mjs";
import { extractReadmePackageContentsPaths } from "../scripts/check-readme.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(ROOT, "scripts", "check-pack-contents.mjs");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

/** Packed paths a healthy tarball holds, one per allowlist entry plus deeper files. */
const HEALTHY_PACKED_PATHS = [
  "CHANGELOG.md",
  "CONTEXT.md",
  "LICENSE",
  "README.md",
  "SECURITY.md",
  "package.json",
  "dist/lib/hash.js",
  "dist/lib/jsonl-digest.js",
  "docs/release.md",
  "extensions/index.ts",
  "lib/hash.ts",
  "lib/jsonl-digest.ts",
  "scripts/jsonl-digest.mjs",
  "skills/idea-to-build/SKILL.md",
];

function packDocument(paths) {
  return [
    {
      id: "pi-multica-spine@0.12.26",
      name: "pi-multica-spine",
      version: "0.12.26",
      files: paths.map((path) => ({ path, size: 10, mode: 420 })),
    },
  ];
}

test("validatePackContents passes on a pack output that matches the allowlist and README", () => {
  const result = validatePackContents(packDocument(HEALTHY_PACKED_PATHS), { readmeContent: README });
  assert.equal(result.ok, true, result.errors.join("; "));
  assert.deepEqual(result.errors, []);
  assert.equal(result.packedCount, HEALTHY_PACKED_PATHS.length);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.undocumented, []);
});

test("validatePackContents names a documented shipped path missing from pack output", (t) => {
  const cases = [
    { dropped: "docs/release.md", expected: "docs/" },
    { dropped: "SECURITY.md", expected: "SECURITY.md" },
    { dropped: "skills/idea-to-build/SKILL.md", expected: "skills/" },
  ];
  for (const { dropped, expected } of cases) {
    t.diagnostic(`dropping ${dropped} must fail naming ${expected}`);
    const packed = HEALTHY_PACKED_PATHS.filter((path) => path !== dropped);
    const result = validatePackContents(packDocument(packed), { readmeContent: README });
    assert.equal(result.ok, false, `dropping ${dropped} must fail`);
    assert.deepEqual(result.missing, [expected]);
    assert.match(
      result.errors.join("\n"),
      new RegExp(`documented shipped path missing from npm pack output: ${expected.replace(/[.+]/g, "\\$&")}`),
    );
  }
});

test("validatePackContents names a packed path no allowlist entry documents", () => {
  const packed = [...HEALTHY_PACKED_PATHS, "tests/check-pack-contents.test.mjs", "ROADMAP.md"];
  const result = validatePackContents(packDocument(packed), { readmeContent: README });
  assert.equal(result.ok, false);
  assert.deepEqual(result.undocumented, ["tests/check-pack-contents.test.mjs", "ROADMAP.md"]);
  assert.match(
    result.errors.join("\n"),
    /packed path is not documented in SHIPPED_PATH_ALLOWLIST: tests\/check-pack-contents\.test\.mjs, ROADMAP\.md/,
  );
});

test("validatePackContents reports both error classes at once", () => {
  const packed = HEALTHY_PACKED_PATHS.filter((path) => path !== "LICENSE");
  packed.push("notes/scratch.md");
  const result = validatePackContents(packDocument(packed), { readmeContent: README });
  assert.equal(result.ok, false);
  const errors = result.errors.join("\n");
  assert.match(errors, /documented shipped path missing from npm pack output: LICENSE/);
  assert.match(errors, /packed path is not documented in SHIPPED_PATH_ALLOWLIST: notes\/scratch\.md/);
});

test("validatePackContents fails closed without a usable pack document or allowlist", () => {
  const noDocument = validatePackContents(null);
  assert.equal(noDocument.ok, false);
  assert.match(noDocument.errors.join("\n"), /npm pack output unavailable/);

  const malformed = validatePackContents([{ files: [{ size: 1 }] }]);
  assert.equal(malformed.ok, false);
  assert.match(malformed.errors.join("\n"), /npm pack output unavailable/);

  const emptyAllowlist = validatePackContents(packDocument(HEALTHY_PACKED_PATHS), { allowlist: [] });
  assert.equal(emptyAllowlist.ok, false);
  assert.match(emptyAllowlist.errors.join("\n"), /SHIPPED_PATH_ALLOWLIST is empty/);
});

test("SHIPPED_PATH_ALLOWLIST stays in sync with the README Package contents table", () => {
  const documented = extractReadmePackageContentsPaths(README);
  assert.notEqual(documented, null);
  assert.deepEqual(
    SHIPPED_PATH_ALLOWLIST.filter((entry) => !IMPLICIT_PACK_PATHS.includes(normalizePackPath(entry)))
      .map((entry) => normalizePackPath(entry)),
    documented,
    "allowlist and README Package contents table must name the same paths",
  );

  const sync = validateAllowlistReadmeSync(undefined, README);
  assert.equal(sync.ok, true, sync.errors.join("; "));
});

test("validateAllowlistReadmeSync rejects an allowlist entry the README does not document", () => {
  const allowlist = [...SHIPPED_PATH_ALLOWLIST, "ROADMAP.md"];
  const result = validatePackContents(packDocument([...HEALTHY_PACKED_PATHS, "ROADMAP.md"]), {
    allowlist,
    readmeContent: README,
  });
  assert.equal(result.ok, false);
  assert.match(
    result.errors.join("\n"),
    /SHIPPED_PATH_ALLOWLIST documents paths absent from the README Package contents table: ROADMAP\.md/,
  );
});

test("validateAllowlistReadmeSync rejects a README row the allowlist dropped", () => {
  const allowlist = SHIPPED_PATH_ALLOWLIST.filter((entry) => normalizePackPath(entry) !== "SECURITY.md");
  const packed = HEALTHY_PACKED_PATHS.filter((path) => path !== "SECURITY.md");
  const result = validatePackContents(packDocument(packed), { allowlist, readmeContent: README });
  assert.equal(result.ok, false);
  assert.match(
    result.errors.join("\n"),
    /README Package contents table lists paths absent from SHIPPED_PATH_ALLOWLIST: SECURITY\.md/,
  );
});

test("validateAllowlistReadmeSync fails closed without the Package contents section", () => {
  const sync = validateAllowlistReadmeSync(undefined, "# Title\n\nNo package table here.\n");
  assert.equal(sync.ok, false);
  assert.match(sync.errors.join("\n"), /README Package contents section missing/);
});

test("IMPLICIT_PACK_PATHS are not required in the README table", () => {
  for (const entry of IMPLICIT_PACK_PATHS) {
    assert.equal(extractReadmePackageContentsPaths(README).includes(entry), false, entry);
    assert.equal(normalizeAllowlistEntry(entry).implicit, true, entry);
  }
});

test("normalizePackPath treats directory, dot-slash and backslash forms alike", () => {
  assert.equal(normalizePackPath("dist/"), "dist");
  assert.equal(normalizePackPath("./lib"), "lib");
  assert.equal(normalizePackPath("skills\\idea-status"), "skills/idea-status");
  assert.equal(normalizePackPath("`dist/`"), "dist");
  assert.deepEqual(normalizeAllowlistEntry("dist/"), { path: "dist", directory: true, implicit: false });
  assert.deepEqual(normalizeAllowlistEntry("LICENSE"), { path: "LICENSE", directory: false, implicit: false });
});

test("extractPackedPaths accepts array, flat object and name map shapes", () => {
  const array = packDocument(["README.md"]);
  assert.deepEqual(extractPackedPaths(array), ["README.md"]);
  assert.deepEqual(extractPackedPaths(array[0]), ["README.md"]);
  assert.deepEqual(extractPackedPaths({ "pi-multica-spine@0.12.26": array[0] }), ["README.md"]);
  assert.deepEqual(extractPackedPaths([{ files: ["dist/lib/hash.js"] }]), ["dist/lib/hash.js"]);
  assert.equal(extractPackedPaths(null), null);
  assert.equal(extractPackedPaths([{ files: [] }]), null);
});

test("parsePackJson ignores leading npm output before the JSON document", () => {
  const stdout = `> pi-multica-spine@0.12.26 prepack\n>\n> npm run build\n\n${JSON.stringify(packDocument(["README.md"]))}\n`;
  assert.deepEqual(extractPackedPaths(parsePackJson(stdout)), ["README.md"]);
  assert.throws(() => parsePackJson("no json here"), /npm pack produced no JSON document/);
});

test("check-pack-contents CLI reads a supplied pack document offline and exits 0", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "check-pack-contents-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const packJsonPath = join(cwd, "pack.json");
  writeFileSync(packJsonPath, JSON.stringify(packDocument(HEALTHY_PACKED_PATHS)), "utf8");

  const result = spawnSync(process.execPath, [SCRIPT, "--pack-json", packJsonPath], {
    cwd,
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.trimEnd(), `pack-contents ok (${HEALTHY_PACKED_PATHS.length} packed files)`);
});

test("check-pack-contents CLI exits 1 naming the drifting path", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "check-pack-contents-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const packJsonPath = join(cwd, "pack.json");
  const packed = HEALTHY_PACKED_PATHS.filter((path) => path !== "SECURITY.md");
  packed.push("notes/scratch.md");
  writeFileSync(packJsonPath, JSON.stringify(packDocument(packed)), "utf8");

  const result = spawnSync(process.execPath, [SCRIPT, "--pack-json", packJsonPath], {
    cwd,
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /documented shipped path missing from npm pack output: SECURITY\.md/);
  assert.match(
    result.stderr,
    /packed path is not documented in SHIPPED_PATH_ALLOWLIST: notes\/scratch\.md/,
  );
});
