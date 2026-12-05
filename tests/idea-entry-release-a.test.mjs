import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { IdeaSessionManifestStore, IdeaSessionManifestSchema } from "../lib/idea-session-manifest.ts";
import { normalizeRoughIdea, IdeaInvocationReservationStore } from "../lib/idea-entry-reservation.ts";
import { validateSchema } from "../lib/validation.ts";

test("normalizeRoughIdea", () => assert.equal(normalizeRoughIdea("  a  b "), "a b"));

test("reservation reuse", async () => {
  const store = new IdeaInvocationReservationStore("C:/tmp/res-" + Date.now());
  const input = "Build a long enough idea seed";
  const a = await store.reserve({ invocationToken: "t1", normalizedInput: input });
  const b = await store.reserve({ invocationToken: "t1", normalizedInput: input });
  assert.equal(a.sessionId, b.sessionId);
});

test("idea session manifest writeOnce is serialized across concurrent sessions", async () => {
  const canary = await mkdtemp(join(tmpdir(), "idea-manifest-"));
  try {
    const store = new IdeaSessionManifestStore(canary);
    const base = {
      normalizedInputHash: "a".repeat(64),
      canaryPath: canary,
      lifecycleStatus: "planned",
    };
    const [r1, r2] = await Promise.allSettled([
      store.writeOnce({ ...base, sessionId: "session-a", invocationToken: "token-a" }),
      store.writeOnce({ ...base, sessionId: "session-b", invocationToken: "token-b" }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.match(String(rejected[0].reason?.message ?? rejected[0].reason), /immutable and already bound to a different session/);

    const manifest = await store.load();
    assert.ok(manifest);
    assert.equal(fulfilled[0].value.sessionId, manifest.sessionId);
    assert.equal(fulfilled[0].value.invocationToken, manifest.invocationToken);
    assert.ok(["session-a", "session-b"].includes(manifest.sessionId));
  } finally {
    await rm(canary, { recursive: true, force: true });
  }
});

test("idea session manifest writeOnce is idempotent for the same session/token", async () => {
  const canary = await mkdtemp(join(tmpdir(), "idea-manifest-"));
  try {
    const store = new IdeaSessionManifestStore(canary);
    const input = {
      sessionId: "session-a",
      invocationToken: "token-a",
      normalizedInputHash: "b".repeat(64),
      canaryPath: canary,
      lifecycleStatus: "planned",
      now: "2026-01-01T00:00:00.000Z",
    };
    const first = await store.writeOnce(input);
    const second = await store.writeOnce({ ...input, now: "2026-01-02T00:00:00.000Z" });
    assert.equal(second.sessionId, first.sessionId);
    assert.equal(second.invocationToken, first.invocationToken);
    assert.equal(second.createdAt, "2026-01-01T00:00:00.000Z");
    assert.equal(second.updatedAt, "2026-01-01T00:00:00.000Z");
  } finally {
    await rm(canary, { recursive: true, force: true });
  }
});

test("concurrent patch and writeOnce leave one valid manifest", async () => {
  const canary = await mkdtemp(join(tmpdir(), "idea-manifest-"));
  try {
    const store = new IdeaSessionManifestStore(canary);
    const base = {
      sessionId: "session-a",
      invocationToken: "token-a",
      normalizedInputHash: "c".repeat(64),
      canaryPath: canary,
      lifecycleStatus: "planned",
    };
    const [r1, r2] = await Promise.allSettled([
      store.writeOnce(base),
      store.patch({ lifecycleStatus: "active" }),
    ]);
    // Serialized by lock: either writeOnce->patch (both succeed, status active)
    // or patch->writeOnce (patch fails "not found", writeOnce succeeds, status planned).
    const manifest = await store.load();
    assert.ok(manifest);
    const validation = validateSchema(IdeaSessionManifestSchema, manifest);
    assert.equal(validation.ok, true);
    assert.equal(manifest.sessionId, "session-a");
    assert.equal(manifest.invocationToken, "token-a");
    assert.ok(["planned", "active"].includes(manifest.lifecycleStatus));
    const results = [r1, r2];
    const rejected = results.filter((r) => r.status === "rejected");
    assert.ok(rejected.length <= 1);
    for (const r of rejected) {
      assert.match(String(r.reason?.message ?? r.reason), /Idea session manifest not found/);
    }
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    assert.ok(fulfilled.length >= 1);
  } finally {
    await rm(canary, { recursive: true, force: true });
  }
});

