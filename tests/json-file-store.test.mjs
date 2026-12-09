import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const { readJsonFile, withFileLock, writeJsonAtomic } = await import("../lib/json-file-store.ts");

/** `writeJsonAtomic` names its scratch file `.<name>.<pid>.<uuid>.tmp`. */
const TEMP_FILE_NAME = /^\..+\.tmp$/;
/** Small enough to keep the suite fast, large enough that a real wait is observable. */
const LOCK_TIMEOUT_MS = 200;
/** Longer than any wait the suite performs, so only deliberately aged locks count as stale. */
const STALE_LOCK_MS = 60_000;

async function createTempDir(t) {
  const root = await mkdtemp(join(tmpdir(), "spine-json-file-store-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

/** Names of `writeJsonAtomic` scratch files still present in `directory`. */
async function tempFilesIn(directory) {
  return (await readdir(directory)).filter((name) => TEMP_FILE_NAME.test(name));
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

test("readJsonFile returns undefined for a missing file", async (t) => {
  const root = await createTempDir(t);
  // A missing parent directory raises ENOENT too, not only a missing leaf file.
  const missing = join(root, "absent", "state.json");

  assert.equal(await readJsonFile(missing), undefined);
  assert.equal(await fileExists(dirname(missing)), false);
});

test("readJsonFile parses a valid file", async (t) => {
  const root = await createTempDir(t);
  const path = join(root, "state.json");
  const value = { issue: "DOT-4532", nested: { ok: true, count: 2 }, list: [1, 2, 3] };
  await writeFile(path, JSON.stringify(value), "utf8");

  assert.deepEqual(await readJsonFile(path), value);
});

test("readJsonFile rethrows a SyntaxError for truncated JSON instead of swallowing it", async (t) => {
  const root = await createTempDir(t);
  const path = join(root, "truncated.json");
  await writeFile(path, '{"issue":"DOT-4532",', "utf8");

  await assert.rejects(readJsonFile(path), (error) => {
    assert.ok(error instanceof SyntaxError, `expected SyntaxError, received ${error?.constructor?.name}`);
    assert.notEqual(error.code, "ENOENT");
    return true;
  });
});

test("writeJsonAtomic writes two-space JSON with a trailing newline and no leftover temp file", async (t) => {
  const root = await createTempDir(t);
  const directory = join(root, "nested", "deeper");
  const path = join(directory, "state.json");
  const first = { issue: "DOT-4532", status: "todo" };
  const second = { issue: "DOT-4532", status: "done", extra: [1, 2] };

  // The parent directory does not exist yet: `writeJsonAtomic` creates it.
  assert.equal(await fileExists(directory), false);
  await writeJsonAtomic(path, first);

  assert.equal(await readFile(path, "utf8"), `${JSON.stringify(first, null, 2)}\n`);
  assert.equal((await stat(directory)).isDirectory(), true);
  assert.equal((await stat(path)).isFile(), true);
  assert.deepEqual(await readdir(directory), ["state.json"]);
  assert.deepEqual(await tempFilesIn(directory), []);

  // A second write replaces the file in place and still leaves nothing behind.
  await writeJsonAtomic(path, second);

  assert.equal(await readFile(path, "utf8"), `${JSON.stringify(second, null, 2)}\n`);
  assert.deepEqual(await readdir(directory), ["state.json"]);
  assert.deepEqual(await tempFilesIn(directory), []);
});

test("writeJsonAtomic leaves the previous file intact when serialisation throws mid-way", async (t) => {
  const root = await createTempDir(t);
  const path = join(root, "state.json");
  const previous = { issue: "DOT-4532", status: "todo", evidence: ["keep-me"] };
  const previousText = `${JSON.stringify(previous, null, 2)}\n`;
  await writeFile(path, previousText, "utf8");

  // `JSON.stringify` rejects a BigInt, so the write throws before it can replace the file.
  await assert.rejects(writeJsonAtomic(path, { issue: "DOT-4532", unserialisable: 1n }), TypeError);

  assert.equal(await readFile(path, "utf8"), previousText);
  assert.deepEqual(await tempFilesIn(root), []);
});

test("writeJsonAtomic removes its temp file when the rename fails", async (t) => {
  const root = await createTempDir(t);
  const directory = join(root, "artifacts");
  await mkdir(directory, { recursive: true });
  const path = join(directory, "state.json");
  // A directory sitting at the destination makes `rename` fail on every supported
  // platform (EISDIR on POSIX, EPERM/EEXIST on Windows), so the scratch file is written
  // and then abandoned by the failed rename. This case is what proves the cleanup runs:
  // without it, the `.state.json.<pid>.<uuid>.tmp` name survives in the directory.
  await mkdir(path);

  await assert.rejects(writeJsonAtomic(path, { issue: "DOT-4532" }));

  assert.deepEqual(await tempFilesIn(directory), []);
  assert.equal((await stat(path)).isDirectory(), true);
  assert.deepEqual(await readdir(path), []);
});

test("withFileLock records { pid, acquiredAt } and removes the lock after a successful mutation", async (t) => {
  const root = await createTempDir(t);
  const target = join(root, "state.json");
  const lockPath = `${target}.lock`;
  let observed;

  const result = await withFileLock(target, async () => {
    assert.equal(await fileExists(lockPath), true);
    observed = JSON.parse(await readFile(lockPath, "utf8"));
    return "mutation-result";
  });

  assert.equal(result, "mutation-result");
  assert.equal(await fileExists(lockPath), false);
  assert.equal(observed.pid, process.pid);
  assert.equal(typeof observed.acquiredAt, "string");
  // The timestamp is a real ISO instant, not an arbitrary string.
  assert.equal(new Date(Date.parse(observed.acquiredAt)).toISOString(), observed.acquiredAt);
});

test("withFileLock removes the lock after a throwing mutation and stays usable", async (t) => {
  const root = await createTempDir(t);
  const target = join(root, "state.json");
  const lockPath = `${target}.lock`;

  await assert.rejects(
    withFileLock(target, async () => {
      throw new Error("mutation failed");
    }),
    /mutation failed/,
  );

  assert.equal(await fileExists(lockPath), false);

  // A later mutation acquiring the same path proves the lock really was released.
  assert.equal(await withFileLock(target, async () => "after-failure"), "after-failure");
  assert.equal(await fileExists(lockPath), false);
});

test("withFileLock removes a lock older than staleLockMs and runs the mutation", async (t) => {
  const root = await createTempDir(t);
  const target = join(root, "state.json");
  const lockPath = `${target}.lock`;
  const aged = new Date(Date.now() - STALE_LOCK_MS * 10);
  await writeFile(lockPath, `${JSON.stringify({ pid: 1, acquiredAt: aged.toISOString() })}\n`, "utf8");
  await utimes(lockPath, aged, aged);

  assert.ok((await stat(lockPath)).mtimeMs <= Date.now() - STALE_LOCK_MS);
  assert.equal(
    await withFileLock(target, async () => "recovered", { timeoutMs: LOCK_TIMEOUT_MS, staleLockMs: STALE_LOCK_MS }),
    "recovered",
  );

  assert.equal(await fileExists(lockPath), false);
});

test("withFileLock waits until timeoutMs and throws for a lock newer than staleLockMs", async (t) => {
  const root = await createTempDir(t);
  const target = join(root, "state.json");
  const lockPath = `${target}.lock`;
  const startedAt = Date.now();
  let mutationRan = false;
  // A fresh lock belongs to a live writer: it is not stale, so the waiter must wait and
  // then give up without running the mutation and without removing the holder's lock.
  await writeFile(lockPath, `${JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() })}\n`, "utf8");

  await assert.rejects(
    withFileLock(
      target,
      async () => {
        mutationRan = true;
        return "should not run";
      },
      { timeoutMs: LOCK_TIMEOUT_MS, staleLockMs: STALE_LOCK_MS },
    ),
    /Timed out waiting for workflow state lock: /,
  );

  assert.equal(mutationRan, false);
  assert.ok(Date.now() - startedAt >= LOCK_TIMEOUT_MS - 50, `gave up after ${Date.now() - startedAt}ms`);
  assert.equal(await fileExists(lockPath), true);

  await rm(lockPath, { force: true });
});

test("two concurrent withFileLock calls on the same path serialise without overlap", async (t) => {
  const root = await createTempDir(t);
  const target = join(root, "state.json");
  const lockPath = `${target}.lock`;
  const events = [];
  let holders = 0;
  let maxHolders = 0;

  const runLockedMutation = (label, holdMs) =>
    withFileLock(
      target,
      async () => {
        holders += 1;
        maxHolders = Math.max(maxHolders, holders);
        events.push(`${label}:start`);
        await new Promise((resolve) => setTimeout(resolve, holdMs));
        events.push(`${label}:end`);
        holders -= 1;
        return label;
      },
      { timeoutMs: 5_000, staleLockMs: STALE_LOCK_MS },
    );

  const results = await Promise.all([runLockedMutation("first", 60), runLockedMutation("second", 20)]);

  assert.deepEqual(results.slice().sort(), ["first", "second"]);
  assert.equal(maxHolders, 1, `mutations overlapped: ${events.join(" ")}`);
  // Both ran, each start paired with its own immediately following end.
  assert.deepEqual(events.map((event) => event.split(":")[1]), ["start", "end", "start", "end"]);
  for (const index of [0, 2]) {
    assert.equal(events[index].split(":")[0], events[index + 1].split(":")[0], `interleaved: ${events.join(" ")}`);
  }
  assert.equal(await fileExists(lockPath), false);
});
