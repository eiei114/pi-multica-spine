import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, parse, resolve } from "node:path";
import test from "node:test";

const { checkPrBinding, recommendedPrBodyLine } = await import("../lib/pr-binding-checker.ts");
const { evaluateSpine } = await import("../lib/state-machine.ts");
const { safeIssueIdentifier, SpineStateStore } = await import("../lib/state-store.ts");

test("SpineStateStore binds opaque issue identifiers and preserves canonical ID", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-bind-"));
  const store = new SpineStateStore(cwd);

  const snapshot = await store.bind({ issueIdentifier: "TASK/45 日本語", issueUrl: "https://example.test/issue" });

  assert.equal(snapshot.task.issue.identifier, "TASK/45 日本語");
  assert.match(snapshot.current.taskFile, /^tasks\//);
  assert.match(snapshot.current.taskFile, /\.json$/);
  assert.equal(snapshot.evaluation.status, "BOUND");

  const taskJson = JSON.parse(await readFile(store.taskPath("TASK/45 日本語"), "utf8"));
  assert.equal(taskJson.issue.identifier, "TASK/45 日本語");
});

test("safeIssueIdentifier creates ASCII filenames without changing stored IDs", () => {
  assert.match(safeIssueIdentifier("TASK-45"), /^task-45-[a-f0-9]{8}$/);
  assert.match(safeIssueIdentifier("課題/45"), /^45-[a-f0-9]{8}$|^issue-[a-f0-9]{8}$/);
});

test("SpineStateStore addEvidence dedups repeated kind+command+exitCode to one record", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-evidence-dedup-"));
  const store = new SpineStateStore(cwd);
  await store.bind({ issueIdentifier: "DOT-752" });

  const evidence = { kind: "command", command: "npm run ci", exitCode: 0, summary: "first run" };
  await store.addEvidence(evidence);
  await store.addEvidence({ ...evidence, summary: "second run" });
  await store.addEvidence({ ...evidence, summary: "third run" });

  const snapshot = await store.context();
  assert.equal(snapshot.task.evidence.length, 1);
  assert.equal(snapshot.task.evidence[0].kind, "command");
  assert.equal(snapshot.task.evidence[0].command, "npm run ci");
  assert.equal(snapshot.task.evidence[0].exitCode, 0);
  assert.equal(snapshot.task.evidence[0].summary, "third run");
  assert.match(snapshot.task.evidence[0].timestamp, /^\d{4}-\d{2}-\d{2}T/);
});

test("SpineStateStore addEvidence keeps distinct records when kind, command, or exitCode differ", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-evidence-distinct-"));
  const store = new SpineStateStore(cwd);
  await store.bind({ issueIdentifier: "DOT-752" });

  await store.addEvidence({ kind: "command", command: "npm run ci", exitCode: 0, summary: "ci passed" });
  // Different command -> distinct record.
  await store.addEvidence({ kind: "command", command: "npm run typecheck", exitCode: 0, summary: "typecheck passed" });
  // Different exitCode -> distinct record.
  await store.addEvidence({ kind: "command", command: "npm run ci", exitCode: 1, summary: "ci failed" });
  // Different kind -> distinct record.
  await store.addEvidence({ kind: "manual", summary: "manual check" });
  // Manual evidence without command dedups against itself.
  await store.addEvidence({ kind: "manual", summary: "manual check again" });

  const snapshot = await store.context();
  assert.equal(snapshot.task.evidence.length, 4);
  const manualRecords = snapshot.task.evidence.filter((record) => record.kind === "manual");
  assert.equal(manualRecords.length, 1);
});

test("SpineStateMachine returns actionable missing items", () => {
  assert.deepEqual(evaluateSpine(undefined).missing, ["active issue identifier"]);

  const base = {
    issue: { identifier: "TASK-45", boundAt: "2026-01-01T00:00:00.000Z" },
    evidence: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const bindingOnly = evaluateSpine(base);
  assert.equal(bindingOnly.status, "BOUND");
  assert.ok(bindingOnly.missing.includes("PR URL"));

  const prLinked = evaluateSpine({
    ...base,
    pr: {
      prUrl: "https://github.com/eiei114/pi-multica-spine/pull/1",
      prNumber: 1,
      prHeadSha: "abc123",
      prBranch: "TASK-45-work-agent-contract",
      writebackRecorded: true,
      linkedAt: "2026-01-01T00:00:00.000Z",
    },
  });
  assert.equal(prLinked.status, "PR_LINKED");
  assert.deepEqual(prLinked.missing, ["verification evidence", "handoff"]);

  const evidenceReady = evaluateSpine({
    ...base,
    pr: {
      prUrl: "https://github.com/eiei114/pi-multica-spine/pull/1",
      prNumber: 1,
      prHeadSha: "abc123",
      prBranch: "TASK-45-work-agent-contract",
      writebackRecorded: true,
      linkedAt: "2026-01-01T00:00:00.000Z",
    },
    evidence: [{ kind: "test", summary: "tests passed", timestamp: "2026-01-01T00:00:00.000Z" }],
  });
  assert.equal(evidenceReady.status, "EVIDENCE_READY");
  assert.deepEqual(evidenceReady.missing, ["handoff"]);
});

function completeTask() {
  return {
    issue: { identifier: "TASK-45", boundAt: "2026-01-01T00:00:00.000Z" },
    pr: {
      prUrl: "https://github.com/eiei114/pi-multica-spine/pull/1",
      prNumber: 1,
      prHeadSha: "abc123",
      prBranch: "feature/no-issue",
      prBody: "Multica Issue: TASK-45",
      writebackRecorded: true,
      linkedAt: "2026-01-01T00:00:00.000Z",
    },
    evidence: [{ kind: "command", command: "npm run ci", exitCode: 0, summary: "passed", timestamp: "2026-01-01T00:00:00.000Z" }],
    handoff: {
      done: ["Implemented TASK-45"],
      changed: ["lib and extension tools"],
      verification: ["npm run ci passed for https://github.com/eiei114/pi-multica-spine/pull/1"],
      timestamp: "2026-01-01T00:00:00.000Z",
    },
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

test("verified state requires issue, PR reference, writeback, evidence, and handoff", () => {
  const evaluation = evaluateSpine({ ...completeTask(), verifiedAt: "2026-01-01T00:00:01.000Z" });
  assert.equal(evaluation.status, "VERIFIED");
  assert.equal(evaluation.verified, true);
  assert.deepEqual(evaluation.missing, []);
});

for (const [name, blocker, handoffOverride] of [
  [
    "stale PR URL",
    "handoff PR URL",
    { verification: ["npm run ci passed for https://github.com/eiei114/pi-multica-spine/pull/2"] },
  ],
  ["omitted issue identifier", "handoff issue identifier", { done: ["Implemented the change"] }],
]) {
  test(`evaluateSpine routes handoff reference failures to repair: ${name}`, () => {
    const task = completeTask();
    const evaluation = evaluateSpine({ ...task, handoff: { ...task.handoff, ...handoffOverride } });
    assert.deepEqual(evaluation.missing, [blocker]);
    assert.equal(evaluation.nextAction.tool, "multica_spine_handoff");

    const repaired = evaluateSpine(task);
    assert.deepEqual(repaired.missing, []);
    assert.equal(repaired.nextAction.tool, "multica_spine_verify");
  });
}

test("PrBindingChecker accepts issue identifier in branch, title, body, or metadata without DOT assumptions", () => {
  assert.equal(checkPrBinding("TASK-45", { prUrl: "u", prBranch: "TASK-45-work", linkedAt: "t" }).ok, true);
  assert.equal(checkPrBinding("TASK-45", { prUrl: "u", prTitle: "TASK-45 contract", linkedAt: "t" }).ok, true);
  assert.equal(checkPrBinding("TASK-45", { prUrl: "u", prBody: recommendedPrBodyLine("TASK-45"), linkedAt: "t" }).ok, true);
  assert.equal(checkPrBinding("ABC-9", { prUrl: "u", metadata: { source: "ABC-9" }, linkedAt: "t" }).ok, true);
  assert.equal(checkPrBinding("TASK-45", { prUrl: "u", prBranch: "feature/nope", linkedAt: "t" }).ok, false);
});

const { checkGitCompletion } = await import("../lib/git-completion-checker.ts");

test("evaluateSpine blocks verified state when git completion blockers exist", () => {
  const task = {
    issue: { identifier: "TASK-45", boundAt: "2026-01-01T00:00:00.000Z" },
    pr: {
      prUrl: "https://github.com/eiei114/pi-multica-spine/pull/1",
      prNumber: 1,
      prHeadSha: "abc123",
      prBranch: "TASK-45-work-agent-contract",
      writebackRecorded: true,
      linkedAt: "2026-01-01T00:00:00.000Z",
    },
    evidence: [{ kind: "command", command: "npm run ci", exitCode: 0, summary: "passed", timestamp: "2026-01-01T00:00:00.000Z" }],
    handoff: {
      done: ["Implemented TASK-45"],
      changed: ["lib and extension tools"],
      verification: ["npm run ci passed for https://github.com/eiei114/pi-multica-spine/pull/1"],
      timestamp: "2026-01-01T00:00:00.000Z",
    },
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const evaluation = evaluateSpine(task, {
    checked: true,
    blockers: ["git: local commits not pushed to remote"],
    nextAction: "Push with git push --force-with-lease.",
  });

  assert.equal(evaluation.verified, false);
  assert.equal(evaluation.status, "HANDOFF_READY");
  assert.ok(evaluation.missing.includes("git: local commits not pushed to remote"));
  assert.equal(evaluation.nextAction.tool, "git");
});

test("SpineStateStore verify blocks when linked local issue still has ready_for_multica: true", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-verify-local-import-"));
  const { mkdir, writeFile } = await import("node:fs/promises");
  await mkdir(join(cwd, "Issues"), { recursive: true });
  await writeFile(
    join(cwd, "Issues", "01-example.md"),
    `---\ntitle: Example\nready_for_multica: true\nmultica_issue: TASK-45\n---\n# Example\n`,
    "utf8",
  );

  const store = new SpineStateStore(cwd);
  await store.bind({ issueIdentifier: "TASK-45" });
  await store.linkPr({
    prUrl: "https://github.com/eiei114/pi-multica-spine/pull/1",
    prNumber: 1,
    prHeadSha: "abc123",
    prBranch: "TASK-45-work-agent-contract",
    prBody: "Multica Issue: TASK-45",
    writebackRecorded: true,
  });
  await store.addEvidence({ kind: "test", summary: "tests passed" });
  await store.handoff({
    done: ["Implemented TASK-45"],
    changed: ["Issues/01-example.md"],
    verification: ["npm run ci passed"],
  });

  const snapshot = await store.verify();
  assert.equal(snapshot.evaluation.verified, false);
  assert.ok(snapshot.evaluation.missing.includes("local import closure"));
});

test("checkGitCompletion ignores spine state files but detects dirty worktree", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-git-check-"));
  const { mkdir, writeFile } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  const remote = await mkdtemp(join(tmpdir(), "spine-git-remote-"));
  execFileSync("git", ["init", "--bare"], { cwd: remote, stdio: "ignore" });
  execFileSync("git", ["init"], { cwd, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd });
  await writeFile(join(cwd, "README.md"), "# test\n");
  execFileSync("git", ["add", "README.md"], { cwd });
  execFileSync("git", ["commit", "-m", "init"], { cwd, stdio: "ignore" });
  execFileSync("git", ["remote", "add", "origin", remote], { cwd });
  execFileSync("git", ["push", "-u", "origin", "HEAD"], { cwd, stdio: "ignore" });

  await mkdir(join(cwd, ".multica-spine", "tasks"), { recursive: true });
  await writeFile(join(cwd, ".multica-spine", "current.json"), "{}\n");
  assert.deepEqual(checkGitCompletion(cwd).blockers, []);

  await writeFile(join(cwd, "changed.ts"), "const value = 1;\n");
  assert.ok(checkGitCompletion(cwd).blockers.some((item) => item.startsWith("git: working tree")));
});

test("checkGitCompletion blocks branches without upstream", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-git-no-upstream-"));
  const { writeFile } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  execFileSync("git", ["init"], { cwd, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd });
  await writeFile(join(cwd, "README.md"), "# test\n");
  execFileSync("git", ["add", "README.md"], { cwd });
  execFileSync("git", ["commit", "-m", "init"], { cwd, stdio: "ignore" });

  assert.ok(checkGitCompletion(cwd).blockers.includes("git: local commits not pushed to remote"));
});

test("checkGitCompletion detects leftover conflict markers from git diff --check output", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "spine-git-conflict-marker-"));
  const { writeFile } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  execFileSync("git", ["init"], { cwd, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd });
  await writeFile(join(cwd, "file.txt"), "base\n");
  execFileSync("git", ["add", "file.txt"], { cwd });
  execFileSync("git", ["commit", "-m", "init"], { cwd, stdio: "ignore" });
  await writeFile(join(cwd, "file.txt"), "<<<<<<< HEAD\na\n=======\nb\n>>>>>>> branch\n");

  assert.ok(checkGitCompletion(cwd).blockers.includes("git: leftover conflict markers"));
});

// Shared bootstrap for the git-state cases below: a temp repository with one commit and, when the
// case needs a pushed branch, a bare remote it is pushed to with `-u` so no unpushed-commits
// blocker is reported alongside the blocker under test.
async function makeGitFixture(prefix, { push = false } = {}) {
  const { writeFile } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  const cwd = await mkdtemp(join(tmpdir(), prefix));
  const git = (args, env) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: env ? { ...process.env, ...env } : process.env,
    }).trim();
  git(["init"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "Test User"]);
  await writeFile(join(cwd, "README.md"), "# test\n");
  git(["add", "README.md"]);
  git(["commit", "-m", "init"]);
  if (push) {
    const remote = await mkdtemp(join(tmpdir(), `${prefix}remote-`));
    git(["init", "--bare", "--quiet", remote]);
    git(["remote", "add", "origin", remote]);
    git(["push", "-u", "origin", "HEAD"]);
  }
  return { cwd, git };
}

test("checkGitCompletion reports an interrupted rebase and its cleanup next action", async () => {
  const { mkdir, rm } = await import("node:fs/promises");
  const { cwd } = await makeGitFixture("spine-git-rebase-", { push: true });

  // `rebase-merge` is the interactive/merge-backend state dir; `rebase-apply` is the am backend.
  for (const state of ["rebase-merge", "rebase-apply"]) {
    await mkdir(join(cwd, ".git", state), { recursive: true });
    const check = checkGitCompletion(cwd);
    assert.equal(check.checked, true);
    assert.deepEqual(check.blockers, ["git: rebase in progress"], `.git/${state} must produce the rebase blocker`);
    assert.equal(
      check.nextAction,
      "Finish git cleanup, run verification, update PR metadata/evidence, then run multica_spine_verify again.",
    );
    assert.match(check.headSha ?? "", /^[0-9a-f]{40}$/);
    await rm(join(cwd, ".git", state), { recursive: true });
  }
});

test("checkGitCompletion reports a merge in progress", async () => {
  const { writeFile } = await import("node:fs/promises");
  const { cwd, git } = await makeGitFixture("spine-git-merge-", { push: true });

  await writeFile(join(cwd, ".git", "MERGE_HEAD"), `${git(["rev-parse", "HEAD"])}\n`);

  const check = checkGitCompletion(cwd);
  assert.equal(check.checked, true);
  assert.deepEqual(check.blockers, ["git: merge in progress"]);
});

test("checkGitCompletion reports stale PR head SHA metadata and clears it at the real HEAD", async () => {
  const { writeFile } = await import("node:fs/promises");
  const { cwd, git } = await makeGitFixture("spine-git-stale-sha-", { push: true });

  const previousSha = git(["rev-parse", "HEAD"]);
  await writeFile(join(cwd, "README.md"), "# test\n\nsecond\n");
  git(["add", "README.md"]);
  git(["commit", "-m", "second"]);
  git(["push", "origin", "HEAD"]);
  const headSha = git(["rev-parse", "HEAD"]);
  assert.notEqual(previousSha, headSha);

  const stale = checkGitCompletion(cwd, { pr: { prHeadSha: previousSha } });
  assert.deepEqual(stale.blockers, ["git: PR head SHA metadata is stale"]);
  assert.equal(stale.headSha, headSha);

  const current = checkGitCompletion(cwd, { pr: { prHeadSha: headSha } });
  assert.deepEqual(current.blockers, [], "a task bound to the real HEAD must not report a stale PR SHA");
});

test("checkGitCompletion reports unpushed commits on a detached HEAD without an upstream", async () => {
  const { cwd, git } = await makeGitFixture("spine-git-detached-");

  git(["checkout", "--detach"]);
  assert.equal(git(["status", "--short", "--branch"]).split("\n")[0], "## HEAD (no branch)");

  // Contract pinned here: a detached HEAD can never prove its commits reached the remote branch,
  // so `branchHasUnpushedCommits()` reports the unpushed blocker for it even without an upstream.
  const check = checkGitCompletion(cwd);
  assert.equal(check.checked, true);
  assert.deepEqual(check.blockers, ["git: local commits not pushed to remote"]);
  assert.equal(check.branchStatus, "## HEAD (no branch)");
  assert.equal(
    check.nextAction,
    "Push the current branch. If history was rewritten by rebase and CI passed, run `git push --force-with-lease` without asking the user.",
  );
});

test("checkGitCompletion reports no blockers for a workspace checked at a filesystem root", async () => {
  const root = parse(resolve(tmpdir())).root;

  // 1. A root path that is not a repository: git cannot resolve a work tree at all.
  assert.deepEqual(checkGitCompletion(root), { checked: false, blockers: [] });

  // 2. A repository whose top level *is* the filesystem root: the `isFilesystemRoot(topLevel)`
  //    guard must return before any git status scan, so a root-level workspace never reports a
  //    blocker (and never verifies through a whole-disk working tree).
  const { cwd } = await makeGitFixture("spine-git-root-guard-", { push: true });
  const saved = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  try {
    process.env.GIT_DIR = join(cwd, ".git");
    process.env.GIT_WORK_TREE = root;
    const { execFileSync } = await import("node:child_process");
    const topLevel = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" }).trim();
    if (resolve(topLevel) !== root) {
      assert.ok(false, `git resolved the injected work tree to ${topLevel}, not the filesystem root ${root}`);
    }
    assert.deepEqual(checkGitCompletion(root), { checked: false, blockers: [] });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
