import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  computeJsonlDigest,
  digestJsonlFileContent,
  extractJsonlRecordStatus,
  formatJsonlDigestHuman,
  formatJsonlDigestJson,
  parseJsonlLines,
} from "../lib/jsonl-digest.ts";

const digestCli = fileURLToPath(new URL("../scripts/jsonl-digest.mjs", import.meta.url));

function tempDigestInput(t, filename) {
  const dir = mkdtempSync(join(tmpdir(), "jsonl-digest-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, filename);
}

test("digest CLI reports missing input on stderr without a stack trace", (t) => {
  const input = tempDigestInput(t, "missing.jsonl");
  const result = spawnSync(process.execPath, [digestCli, input], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^jsonl-digest: [^\r\n]+\r?\n$/);
  assert.ok(result.stderr.includes(JSON.stringify(input)));
  assert.match(result.stderr, /ENOENT/);
});

test("digest CLI reports an unknown option with a help hint instead of a stack trace", () => {
  const result = spawnSync(process.execPath, [digestCli, "--humna"], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^jsonl-digest: [^\r\n]*--humna[^\r\n]*--help[^\r\n]*\r?\n$/);
});

test("digest CLI rejects two input paths without writing a digest or stack trace", (t) => {
  const first = tempDigestInput(t, "first.jsonl");
  const second = tempDigestInput(t, "second.jsonl");
  writeFileSync(first, '{"id":"t1","status":"open"}\n');
  writeFileSync(second, '{"id":"t2","status":"done"}\n');
  const result = spawnSync(process.execPath, [digestCli, first, second], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^jsonl-digest: Only one input path is allowed\. See --help for usage\.\r?\n$/);
});

test("digest CLI prints usage on stderr and exits successfully for --help", () => {
  const result = spawnSync(process.execPath, [digestCli, "--help"], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^usage: jsonl-digest \[--human\] \[--color\|--no-color\] <tasks\.jsonl>\r?\n/);
});

test("digest CLI writes one JSON line by default for a valid input", (t) => {
  const input = tempDigestInput(t, "tasks.jsonl");
  const content = '{"id":"t1","status":"open"}\n';
  writeFileSync(input, content);
  const result = spawnSync(process.execPath, [digestCli, input], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /^[^\r\n]+\n$/);
  assert.deepEqual(JSON.parse(result.stdout), digestJsonlFileContent(content));
});

test("computeJsonlDigest returns stable sorted digest", () => {
  const lines = ['{"id":"t1","status":"open"}', '{"id":"t2","status":"done"}', '{"id":"t3","status":"open"}'];
  const first = computeJsonlDigest(lines);
  const second = computeJsonlDigest(lines);
  assert.equal(first.digest, second.digest);
  assert.deepEqual(first.counts, { done: 1, open: 2 });
  assert.equal(first.lineCount, 3);
});

test("formatJsonlDigestJson is single-line JSON", () => {
  const json = formatJsonlDigestJson({ counts: { open: 1 }, lineCount: 1, digest: "a".repeat(64) });
  assert.equal(JSON.parse(json.trim()).lineCount, 1);
});

test("formatJsonlDigestHuman supports plain and color modes", () => {
  const result = { counts: { open: 2, done: 1 }, lineCount: 3, digest: "b".repeat(64) };
  const plain = formatJsonlDigestHuman(result, { color: false });
  assert.match(plain, /open: 2/);
  assert.doesNotMatch(plain, /\u001B/);
  const colored = formatJsonlDigestHuman(result, { color: true });
  assert.match(colored, /\u001B\[/);
});

test("parseJsonlLines ignores blank lines", () => {
  assert.equal(parseJsonlLines('{"status":"open"}\n\n').length, 1);
});

test("parseJsonlLines skips whitespace-only physical lines but keeps malformed records", () => {
  const content =
    '{"id":"t1","status":"open"}\r\n \r\n\t\n{"id":"t2","status":"done"}\r\n\r\nnot-json\r\n   \n{"id":"t3","status":"open"}';
  const lines = parseJsonlLines(content);
  assert.deepEqual(lines, [
    '{"id":"t1","status":"open"}\r',
    '{"id":"t2","status":"done"}\r',
    "not-json\r",
    '{"id":"t3","status":"open"}',
  ]);
});

test("whitespace-only lines no longer count as unknown records on either entry point", () => {
  const content =
    '{"status":"open"}\r\n  \r\n\t\n{"status":"done"}\n\r\n{"status":"bogus\r\n';
  const expected = { counts: { done: 1, open: 1, unknown: 1 }, lineCount: 3 };
  const lazy = digestJsonlFileContent(content);
  const eager = computeJsonlDigest(parseJsonlLines(content));
  assert.deepEqual(lazy.counts, expected.counts);
  assert.equal(lazy.lineCount, expected.lineCount);
  assert.deepEqual(eager, lazy);
  assert.match(lazy.digest, /^[a-f0-9]{64}$/);
});

test("digestJsonlFileContent preserves parsing semantics when consuming lines lazily", () => {
  const contents = [
    "",
    " \n\t",
    '\n  {"status":"done"}\n\n{"status":"open"}\r\n',
    '{"status":"done"}\n   \n{"status":"open"}\n',
    '{"status":"open"}\r\n{"status":"done"}',
    '{"status":"open"}\r\n\r\n \t\r\n{"status":"done"}\r\n',
    '{"status":"done"}\n\t \nnot-json\n \n{"status":"open"}',
    '\r\n\r\n{"status":"open"}\n \n',
  ];
  for (const content of contents) {
    assert.deepEqual(
      digestJsonlFileContent(content),
      computeJsonlDigest(parseJsonlLines(content)),
      `digest differs for ${JSON.stringify(content)}`,
    );
  }
});

test("extractJsonlRecordStatus reads top-level status without nested false positives", () => {
  assert.equal(extractJsonlRecordStatus('{"id":"t1","status":"open"}'), "open");
  assert.equal(extractJsonlRecordStatus('{"meta":{"status":"ignored"},"status":"done"}'), "done");
  assert.equal(extractJsonlRecordStatus('{"id":"t1"}'), "unknown");
  assert.equal(extractJsonlRecordStatus('{"status":42}'), "42");
  assert.equal(extractJsonlRecordStatus("not-json"), "unknown");
});

test("extractJsonlRecordStatus matches JSON.parse semantics on hostile shapes", () => {
  const inputs = [
    '{"status":"first","status":"last"}',
    '{"status":"done"} trailing',
    '{"status":1e3}',
    '{"status":-12.5e2}',
    '{"status":[]}',
    '{"status":{}}',
    '{"status":true}',
    '{"status":null}',
    '{"status":"a\\nb"}',
    '{"status":"\\q"}',
    '{"a":"\\q","status":"x"}',
    '{"status":"x",}',
    '{"status" "x"}',
    '{"status":"unterminated}',
    '{"status":{"a":1}}',
    '{"status":[1,2]}',
    '{"meta":{"status":"in"},"status":"top"}',
    '{"status" : "spaced" }',
    '{}',
    '{"Status":"caps"}',
    '{"statusX":"y"}',
    '  {"status":"pad"}  ',
    '{"status":01}',
    '{"status":+1}',
    '[{"status":"arr"}]',
    '"bare"',
    '',
  ];
  for (const input of inputs) {
    let expected;
    try {
      const record = JSON.parse(input);
      expected =
        record !== null && typeof record === "object" && !Array.isArray(record) && "status" in record
          ? String(record.status)
          : String(record?.status ?? "unknown");
    } catch {
      expected = "unknown";
    }
    assert.equal(extractJsonlRecordStatus(input), expected, `mismatch for ${input}`);
  }
});

test("computeJsonlDigest fast path matches JSON.parse fallback digest", () => {
  const lines = [
    '{"id":"t1","status":"open","metadata":{"status":"ignored"}}',
    '{"id":"t2","status":"done"}',
    '{"id":"t3","status":"open"}',
    '{"id":"t4","status":null}',
    '{"id":"t5"}',
  ];
  const result = computeJsonlDigest(lines);
  assert.deepEqual(result.counts, { done: 1, null: 1, open: 2, unknown: 1 });
  assert.equal(result.lineCount, 5);
  assert.match(result.digest, /^[a-f0-9]{64}$/);
});
