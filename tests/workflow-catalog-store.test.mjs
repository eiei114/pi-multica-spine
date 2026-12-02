import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";

const { WorkflowCatalogStore } = await import("../lib/workflow-catalog-store.ts");

/**
 * Same fixture as `tests/workflow-catalog.test.mjs`. It is copied instead of imported so that
 * suite stays untouched; overrides keep the store cases from drifting apart.
 */
function sampleManifest(overrides = {}) {
  return {
    adapterId: "hermes-idea-workflow",
    adapterVersion: 1,
    sourceUrl: "https://github.com/example/hermes",
    sourceCommit: "acf82c9a169050c06ed33b9514ac1e17b6ccb68c",
    sourceContentHash: "a".repeat(64),
    derivedBundleHash: "b".repeat(64),
    license: "MIT",
    auditToolVersion: 1,
    stateSchemaVersion: 1,
    artifactSchemaVersion: 1,
    compatibleFrom: [],
    requiredTools: ["multica issue create", "multica issue update"],
    sideEffects: ["issue creation"],
    humanGates: ["final_review"],
    roles: ["interview", "reviewer"],
    stages: [
      { stageId: "capture_interview", role: "interview", questionParallelism: "serial" },
      { stageId: "spec_review", role: "reviewer" },
    ],
    ...overrides,
  };
}

/** One `mkdtemp` cwd per case; the store derives its catalog root underneath it. */
async function createStore(t) {
  const cwd = await mkdtemp(join(tmpdir(), "spine-workflow-catalog-store-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, store: new WorkflowCatalogStore(cwd) };
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** `updatedAt` is stamped from the wall clock, so a real elapsed tick is required to observe it. */
function nextTick() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

function catalogFiles(directory) {
  return readdir(directory).then((names) => names.filter((name) => name.endsWith(".json")).sort());
}

test("upsert stores a new manifest as a quarantined entry at entryPath", async (t) => {
  const { store } = await createStore(t);
  const path = store.entryPath("hermes-idea-workflow", 1);

  const entry = await store.upsert(sampleManifest());

  assert.equal(entry.status, "quarantined");
  assert.equal(entry.manifestDigest.length, 64);
  assert.equal(entry.createdAt, entry.updatedAt);
  assert.deepEqual(await catalogFiles(dirname(path)), ["v1.json"]);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), entry);
  assert.deepEqual(await store.get("hermes-idea-workflow", 1), entry);
  assert.equal(await store.get("hermes-idea-workflow", 2), undefined);
});

test("upsert rejects a new entry that does not start quarantined", async (t) => {
  const { store } = await createStore(t);

  for (const status of ["audited", "active", "deprecated", "revoked"]) {
    await assert.rejects(store.upsert(sampleManifest(), status), {
      message: `New workflow catalog entries must start quarantined; use transition after audit (received ${status})`,
    });
    assert.equal(await fileExists(store.entryPath("hermes-idea-workflow", 1)), false);
  }
});

test("upsert returns the stored entry unchanged when the manifest digest matches", async (t) => {
  const { store } = await createStore(t);
  const path = store.entryPath("hermes-idea-workflow", 1);

  const first = await store.upsert(sampleManifest());
  const second = await store.upsert(sampleManifest());

  assert.deepEqual(second, first);
  assert.equal(second.updatedAt, first.updatedAt);
  assert.deepEqual(await catalogFiles(dirname(path)), ["v1.json"]);
});

test("upsert refreshes a quarantined entry when the manifest changes", async (t) => {
  const { store } = await createStore(t);
  const path = store.entryPath("hermes-idea-workflow", 1);

  const first = await store.upsert(sampleManifest());
  await nextTick();
  const second = await store.upsert(sampleManifest({ sourceCommit: "1".repeat(40) }));

  assert.notEqual(second.manifestDigest, first.manifestDigest);
  assert.equal(second.manifest.sourceCommit, "1".repeat(40));
  assert.equal(second.status, "quarantined");
  assert.equal(second.createdAt, first.createdAt);
  assert.ok(second.updatedAt > first.updatedAt, `${second.updatedAt} should follow ${first.updatedAt}`);
  assert.deepEqual(await catalogFiles(dirname(path)), ["v1.json"]);
  assert.deepEqual(await store.get("hermes-idea-workflow", 1), second);
});

test("upsert refuses to replace an entry once it is no longer quarantined", async (t) => {
  const { store } = await createStore(t);
  await store.upsert(sampleManifest());
  const audited = await store.transition("hermes-idea-workflow", 1, "audited");

  await assert.rejects(store.upsert(sampleManifest({ sourceCommit: "2".repeat(40) })), {
    message: "Cannot replace immutable audited catalog entry: hermes-idea-workflow@1",
  });

  assert.deepEqual(await store.get("hermes-idea-workflow", 1), audited);
});

test("transition reports a missing entry and delegates the state rule", async (t) => {
  const { store } = await createStore(t);

  await assert.rejects(store.transition("ghost-workflow", 2, "audited"), {
    message: "Workflow catalog entry not found: ghost-workflow@2",
  });

  await store.upsert(sampleManifest());
  await assert.rejects(store.transition("hermes-idea-workflow", 1, "active"), {
    message: "Invalid workflow catalog transition: quarantined -> active",
  });

  const audited = await store.transition("hermes-idea-workflow", 1, "audited");
  const active = await store.transition("hermes-idea-workflow", 1, "active");

  assert.equal(audited.status, "audited");
  assert.equal(active.status, "active");
  assert.equal(active.createdAt, audited.createdAt);
  assert.deepEqual(await store.get("hermes-idea-workflow", 1), active);
});

test("get rejects an entry file that is valid JSON but not a catalog entry", async (t) => {
  const { store } = await createStore(t);
  const path = store.entryPath("hermes-idea-workflow", 1);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify({ status: "quarantined", manifestDigest: "a".repeat(64) })}\n`, "utf8");

  await assert.rejects(store.get("hermes-idea-workflow", 1), (error) => {
    assert.ok(
      error.message.startsWith("Invalid workflow catalog entry: "),
      `expected the schema rejection label, received ${error.message}`,
    );
    return true;
  });
});

test("list returns no entries when the catalog root does not exist", async (t) => {
  const { store } = await createStore(t);

  assert.deepEqual(await store.list(), []);
  assert.equal(await fileExists(store.root), false);
});

test("list skips stray files and junk directories and sorts by adapter then version", async (t) => {
  const { store } = await createStore(t);
  await store.upsert(sampleManifest({ adapterId: "alpha-workflow", adapterVersion: 1 }));
  await store.upsert(sampleManifest({ adapterId: "alpha-workflow", adapterVersion: 3 }));
  await store.upsert(sampleManifest({ adapterId: "beta-workflow", adapterVersion: 1 }));

  const alphaDir = dirname(store.entryPath("alpha-workflow", 1));
  await writeFile(join(alphaDir, "notes.md"), "not a catalog entry\n", "utf8");
  const nestedDir = join(alphaDir, "nested");
  await mkdir(nestedDir, { recursive: true });
  await writeFile(join(nestedDir, "v9.json"), `${JSON.stringify({})}\n`, "utf8");
  // A directory that carries the version-file suffix must still be skipped, not read as a file.
  const jsonNamedDir = join(alphaDir, "v9.json");
  await mkdir(jsonNamedDir, { recursive: true });
  await writeFile(join(jsonNamedDir, "placeholder.txt"), "not a catalog entry\n", "utf8");
  const emptyDir = join(store.root, "stray-directory");
  await mkdir(emptyDir, { recursive: true });
  await writeFile(join(store.root, "stray.json"), `${JSON.stringify({})}\n`, "utf8");

  const listed = await store.list();

  assert.deepEqual(
    listed.map((entry) => [entry.manifest.adapterId, entry.manifest.adapterVersion]),
    [
      ["alpha-workflow", 3],
      ["alpha-workflow", 1],
      ["beta-workflow", 1],
    ],
  );
});

test("entryPath separates adapter ids that normalise to one ASCII stem", async (t) => {
  const { store } = await createStore(t);

  const spaced = dirname(store.entryPath("Hermes Workflow", 1));
  const kebab = dirname(store.entryPath("hermes-workflow", 1));

  assert.match(basename(spaced), /^hermes-workflow-[0-9a-f]{8}$/);
  assert.match(basename(kebab), /^hermes-workflow-[0-9a-f]{8}$/);
  assert.notEqual(spaced, kebab);
  assert.equal(basename(store.entryPath("hermes-workflow", 7)), "v7.json");
});

test("upsert keeps adapter ids that collapse to one ASCII stem in separate entries", async (t) => {
  const { store } = await createStore(t);

  await store.upsert(sampleManifest({ adapterId: "shadow--idea" }));
  await store.upsert(sampleManifest({ adapterId: "shadow-idea" }));

  assert.notEqual(store.entryPath("shadow--idea", 1), store.entryPath("shadow-idea", 1));
  const listed = await store.list();
  assert.deepEqual(
    listed.map((entry) => entry.manifest.adapterId).sort(),
    ["shadow--idea", "shadow-idea"],
  );
});
