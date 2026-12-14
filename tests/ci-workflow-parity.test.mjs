import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const ciWorkflow = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

// Steps that must stay CI-only: they need the hosted runner or the lockfile
// install, so `npm run ci` cannot reach them from a contributor machine.
// `npm ci` is an install command rather than an `npm run <script>` step, so it
// needs no entry here. Keep this list short and commented; a step that the
// local gate could run belongs in `scripts.ci` instead of on this list.
const CI_ONLY_SCRIPT_STEPS = [];

function workflowRunCommands(workflow) {
  const lines = workflow.split(/\r?\n/);
  const commands = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(\s*)(?:-\s*)?run:\s*(.*)$/);
    if (!match) continue;
    const [, indent, rawValue] = match;
    const value = rawValue.trim().replace(/^("|')(.*)("|')$/, "$2");
    if (/^[|>][+-]?$/.test(value)) {
      const block = [];
      for (let inner = index + 1; inner < lines.length; inner += 1) {
        const line = lines[inner];
        if (line.trim() === "") {
          block.push("");
          continue;
        }
        if ((line.match(/^ */)?.[0].length ?? 0) <= indent.length) break;
        block.push(line.trim());
      }
      commands.push(block.join("\n"));
      continue;
    }
    if (value) commands.push(value);
  }
  return commands;
}

function npmRunScripts(command) {
  return [...command.matchAll(/\bnpm run ([^\s&|;]+)/g)].map((match) => match[1]);
}

function reachableScripts(scripts, entry = "ci") {
  const reachable = new Set([entry]);
  const queue = npmRunScripts(scripts[entry] ?? "");
  while (queue.length > 0) {
    const script = queue.shift();
    if (reachable.has(script)) continue;
    reachable.add(script);
    queue.push(...npmRunScripts(scripts[script] ?? ""));
  }
  return reachable;
}

function unreachedWorkflowSteps(scripts, workflow, exceptions = CI_ONLY_SCRIPT_STEPS) {
  const reachable = reachableScripts(scripts);
  const unreached = [];
  for (const command of workflowRunCommands(workflow)) {
    for (const script of npmRunScripts(command)) {
      if (reachable.has(script) || exceptions.includes(script)) continue;
      unreached.push({ script, command });
    }
  }
  return unreached;
}

test("npm run ci reaches every npm run step in .github/workflows/ci.yml", () => {
  assert.equal(typeof manifest.scripts?.ci, "string", "package.json scripts.ci must exist");
  assert.ok(manifest.scripts.ci.length > 0, "package.json scripts.ci must not be empty");

  const steps = workflowRunCommands(ciWorkflow);
  assert.ok(steps.length > 0, "ci.yml must expose at least one run step; a parser that finds none cannot guard drift");

  const reachable = reachableScripts(manifest.scripts);
  assert.ok(
    reachable.has("review:guardrails"),
    "npm run ci must reach review:guardrails so the local gate fails where CI fails",
  );

  const unreached = unreachedWorkflowSteps(manifest.scripts, ciWorkflow);
  assert.deepEqual(
    unreached,
    [],
    `ci.yml runs npm scripts that npm run ci cannot reach: ${unreached
      .map((entry) => `${entry.script} from "${entry.command}"`)
      .join(", ")}`,
  );
});

test("the parity check fails on an unreached step and honours the commented exception list", () => {
  const drifted = "jobs:\n  test:\n    steps:\n      - run: npm ci\n      - run: npm run test:coverage\n";
  const unreached = unreachedWorkflowSteps(manifest.scripts, drifted);
  assert.deepEqual(unreached.map((entry) => entry.script), ["test:coverage"], "an unreached npm run step must fail the guard");
  assert.deepEqual(
    unreachedWorkflowSteps(manifest.scripts, drifted, ["test:coverage"]),
    [],
    "an explicitly listed CI-only step must be exempt",
  );

  const reached = "jobs:\n  test:\n    steps:\n      - run: npm run pack:smoke\n";
  assert.deepEqual(unreachedWorkflowSteps(manifest.scripts, reached), [], "a step npm run ci reaches must pass");
});
