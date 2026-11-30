import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

import { importSpineLib, importSpineLibs, spinePackageRoot } from "../scripts/spine-lib-import.mjs";

const CHECKOUT_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const COMPILED_SENTINEL = "compiled";
const SOURCE_SENTINEL = "source";

/**
 * True only when `path` is the checkout root itself or one of its descendants.
 * Built from `path.relative` so it is insensitive to whether the base path ends
 * with a separator (`fileURLToPath(new URL(".."))` keeps a trailing slash, which
 * makes a naive `${root}${sep}` prefix match silently accept nothing).
 */
function isInsideCheckout(path) {
  const relativePath = relative(CHECKOUT_ROOT, resolve(path));
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

/** Every fixture module exports one named sentinel so the resolved branch is observable. */
const moduleBody = (exportName, sentinel) =>
  `export const ${exportName} = ${JSON.stringify(sentinel)};\n`;

/**
 * Build an isolated, disposable package-like fixture tree: `lib/<name>.ts` is the
 * TypeScript source and `dist/lib/<name>.js` is the compiled artifact. The resolver
 * stays the real one from this checkout, and nothing is written into it — the
 * developer checkout's `dist/`, `lib/` and packaging are left untouched.
 */
async function createPackageFixture(t, files) {
  const root = await mkdtemp(join(tmpdir(), "spine-lib-import-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(root, relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, "utf8");
  }
  // A CLI entry under `<root>/scripts/` supplies the import.meta.url the resolver
  // anchors on, exactly like a real `scripts/*.mjs` importer.
  return {
    root,
    importMetaUrl: pathToFileURL(join(root, "scripts", "cli-entry.mjs")).href,
  };
}

test("spinePackageRoot resolves repository root from scripts/", () => {
  const root = spinePackageRoot(new URL("../scripts/spine-lib-import.mjs", import.meta.url).href);
  assert.equal(root, resolve(CHECKOUT_ROOT));
});

test("spinePackageRoot resolves the fixture root instead of the checkout", async (t) => {
  const { root, importMetaUrl } = await createPackageFixture(t, {});
  assert.notEqual(root, CHECKOUT_ROOT);
  assert.equal(spinePackageRoot(importMetaUrl), root);
});

test("importSpineLib loads jsonl-digest exports", async () => {
  const mod = await importSpineLib(import.meta.url, "jsonl-digest.ts");
  assert.equal(typeof mod.computeJsonlDigest, "function");
  assert.equal(typeof mod.digestJsonlFileContent, "function");
});

test("importSpineLibs merges multiple lib modules", async () => {
  const mod = await importSpineLibs(import.meta.url, [
    "hash.ts",
    "jsonl-digest.ts",
  ]);
  assert.equal(typeof mod.sha256Hex, "function");
  assert.equal(typeof mod.computeJsonlDigest, "function");
});

test("importSpineLib prefers the compiled dist module when both files exist", async (t) => {
  const fixture = {
    "lib/probe.ts": moduleBody("sentinel", SOURCE_SENTINEL),
    "dist/lib/probe.js": moduleBody("sentinel", COMPILED_SENTINEL),
  };
  const { importMetaUrl, root } = await createPackageFixture(t, fixture);

  // Prove the two fixture modules really are distinguishable, so the assertion
  // below fails loudly if the resolver silently picked the other branch.
  const sourceModule = await import(pathToFileURL(join(root, "lib", "probe.ts")).href);
  const compiledModule = await import(pathToFileURL(join(root, "dist", "lib", "probe.js")).href);
  assert.equal(sourceModule.sentinel, SOURCE_SENTINEL);
  assert.equal(compiledModule.sentinel, COMPILED_SENTINEL);

  const mod = await importSpineLib(importMetaUrl, "probe.ts");
  assert.equal(mod.sentinel, COMPILED_SENTINEL);
});

test("importSpineLib returns the source module when the compiled file is absent", async (t) => {
  const { importMetaUrl, root } = await createPackageFixture(t, {
    "lib/probe.ts": moduleBody("sentinel", SOURCE_SENTINEL),
  });

  const mod = await importSpineLib(importMetaUrl, "probe.ts");
  assert.notEqual(mod.sentinel, COMPILED_SENTINEL);
  assert.equal(mod.sentinel, SOURCE_SENTINEL);

  // A present but empty `dist/lib/` directory must not be mistaken for a compiled file.
  await mkdir(join(root, "dist", "lib"), { recursive: true });
  assert.equal((await importSpineLib(importMetaUrl, "probe.ts")).sentinel, SOURCE_SENTINEL);
});

test("importSpineLib normalizes lib/ and ../lib/ prefixes to the same module", async (t) => {
  const { importMetaUrl } = await createPackageFixture(t, {
    "lib/probe.ts": moduleBody("sentinel", SOURCE_SENTINEL),
    "dist/lib/probe.js": moduleBody("sentinel", COMPILED_SENTINEL),
  });

  for (const requested of ["probe.ts", "lib/probe.ts", "../lib/probe.ts"]) {
    assert.equal(
      (await importSpineLib(importMetaUrl, requested)).sentinel,
      COMPILED_SENTINEL,
      `prefix form ${requested}`,
    );
  }
});

test("importSpineLib appends .ts for a bare module name and falls back to source", async (t) => {
  const { importMetaUrl } = await createPackageFixture(t, {
    "lib/probe.ts": moduleBody("sentinel", SOURCE_SENTINEL),
  });

  assert.equal((await importSpineLib(importMetaUrl, "probe")).sentinel, SOURCE_SENTINEL);
});

test("importSpineLib rejects when neither the compiled nor the source module exists", async (t) => {
  const { importMetaUrl } = await createPackageFixture(t, {});

  await assert.rejects(importSpineLib(importMetaUrl, "missing.ts"), (error) => {
    assert.equal(error.code, "ERR_MODULE_NOT_FOUND");
    return true;
  });
});

test("importSpineLibs resolves compiled and source modules in one call", async (t) => {
  const { importMetaUrl } = await createPackageFixture(t, {
    "lib/compiled.ts": moduleBody("fromSource", SOURCE_SENTINEL),
    "dist/lib/compiled.js": moduleBody("fromCompiled", COMPILED_SENTINEL),
    "lib/source.ts": moduleBody("fromTs", SOURCE_SENTINEL),
  });

  const mod = await importSpineLibs(importMetaUrl, ["compiled.ts", "source.ts"]);
  assert.equal(mod.fromCompiled, COMPILED_SENTINEL);
  assert.equal(mod.fromTs, SOURCE_SENTINEL);
  assert.deepEqual(Object.keys(mod).sort(), ["fromCompiled", "fromTs"]);
});

test("fixture resolution stays outside the developer checkout and cleans up", async (t) => {
  const { root, importMetaUrl } = await createPackageFixture(t, {
    "lib/probe.ts": moduleBody("sentinel", SOURCE_SENTINEL),
    "dist/lib/probe.js": moduleBody("sentinel", COMPILED_SENTINEL),
  });

  assert.equal((await importSpineLib(importMetaUrl, "probe.ts")).sentinel, COMPILED_SENTINEL);

  // The resolver anchored on the fixture tree, and the compiled artifact it actually
  // loaded sits under that root — so this asserts nothing about what the checkout's
  // own `dist/` happens to contain.
  assert.equal(spinePackageRoot(importMetaUrl), root);
  assert.equal(
    join(spinePackageRoot(importMetaUrl), "dist", "lib", "probe.js"),
    join(root, "dist", "lib", "probe.js"),
  );

  // Prove the containment check itself is not vacuous before relying on its `false`:
  // known-inside paths must be reported as inside, including the checkout root and a
  // path a mutated fixture would write. A vacuous detector (always false) fails here.
  assert.equal(isInsideCheckout(join(CHECKOUT_ROOT, "dist", "lib", "probe.js")), true);
  assert.equal(isInsideCheckout(join(root, "dist", "lib", "probe.js")), false);
  assert.equal(isInsideCheckout(CHECKOUT_ROOT), true);
  assert.equal(isInsideCheckout(root), false);

  // The fixture lives in a temporary tree, so cleanup removes every artifact it wrote.
  await rm(root, { recursive: true, force: true });
  const afterCleanup = await readdir(root).then(
    () => "still present",
    (error) => error.code,
  );
  assert.equal(afterCleanup, "ENOENT");
});
