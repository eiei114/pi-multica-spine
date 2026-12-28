#!/usr/bin/env node
import { execFileSync, execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  extractReadmePackageContentsPaths,
  normalizePackageContentsPath,
} from "./check-readme.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * npm always ships the manifest even though `package.json` never lists itself
 * in `files`, so the pack output contains a path the README table cannot
 * document. Keep that allowance explicit instead of special-casing it inline.
 */
export const IMPLICIT_PACK_PATHS = ["package.json"];

/**
 * The shipped paths this package intends to publish, as documented in the
 * README `## Package contents` table. An entry with a trailing slash is a
 * directory prefix: at least one packed file must live under it, and any
 * packed file under it is documented. A bare entry is an exact file.
 *
 * `package.json` `files` alone cannot answer this: the entries are directory
 * prefixes (`dist/`) and `prepack` runs `npm run build`, so the real tarball
 * holds paths that `files` never enumerates.
 */
export const SHIPPED_PATH_ALLOWLIST = [
  "dist/",
  "extensions/",
  "lib/",
  "scripts/",
  "docs/",
  "skills/",
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  "CONTEXT.md",
  "SECURITY.md",
  ...IMPLICIT_PACK_PATHS,
];

/**
 * Normalize one pack output path or allowlist entry to the same POSIX form
 * the README table uses (`dist/` == `dist`, `./x` == `x`, backslashes).
 */
export function normalizePackPath(path = "") {
  return normalizePackageContentsPath(path);
}

/** Split an allowlist entry into its normalized path and directory flag. */
export function normalizeAllowlistEntry(entry = "") {
  const raw = String(entry).trim().replace(/\\/g, "/");
  return {
    path: normalizePackageContentsPath(raw),
    directory: raw.endsWith("/"),
    implicit: IMPLICIT_PACK_PATHS.includes(normalizePackageContentsPath(raw)),
  };
}

/**
 * List the package entries in any shape `npm pack --json` has used: a top-level
 * array, a flat object carrying `files`, or the name -> entry map of npm 12.
 */
export function packEntries(packDocument) {
  if (Array.isArray(packDocument)) return packDocument;
  return packDocument.files ? [packDocument] : Object.values(packDocument);
}

export function extractPackedPaths(packDocument) {
  if (packDocument === null || packDocument === undefined) {
    return null;
  }
  const entries = packEntries(packDocument);
  const paths = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.files)) {
      return null;
    }
    for (const file of entry.files) {
      const path = typeof file === "string" ? file : file?.path;
      if (typeof path !== "string" || path.length === 0) {
        return null;
      }
      paths.push(normalizePackPath(path));
    }
  }
  return paths.length > 0 ? paths : null;
}

function matchesAllowlistEntry(entry, packedPath) {
  if (entry.directory) {
    return packedPath === entry.path || packedPath.startsWith(`${entry.path}/`);
  }
  return packedPath === entry.path;
}

function describeEntry(entry) {
  return entry.directory ? `${entry.path}/` : entry.path;
}

/**
 * Compare a packed file list with the allowlist and, when supplied, with the
 * README `## Package contents` table.
 *
 * Error classes:
 * - `documented shipped path missing from npm pack output`: an allowlist entry
 *   that no packed file satisfies (`dist/` with no `dist/...` file).
 * - `packed path is not documented in SHIPPED_PATH_ALLOWLIST`: a packed file no
 *   allowlist entry documents.
 */
export function validatePackContents(
  packDocument,
  { allowlist = SHIPPED_PATH_ALLOWLIST, readmeContent = null } = {},
) {
  const packedPaths = extractPackedPaths(packDocument);
  if (packedPaths === null) {
    return {
      ok: false,
      errors: ["npm pack output unavailable: expected a JSON document with a files list"],
      packedCount: 0,
      missing: [],
      undocumented: [],
    };
  }

  const entries = (Array.isArray(allowlist) ? allowlist : [])
    .map(normalizeAllowlistEntry)
    .filter((entry) => entry.path.length > 0);
  if (entries.length === 0) {
    return {
      ok: false,
      errors: ["SHIPPED_PATH_ALLOWLIST is empty; it must document every shipped path"],
      packedCount: packedPaths.length,
      missing: [],
      undocumented: [],
    };
  }

  const errors = [];
  const missing = entries
    .filter((entry) => !packedPaths.some((packedPath) => matchesAllowlistEntry(entry, packedPath)))
    .map(describeEntry);

  const undocumented = packedPaths.filter(
    (packedPath) => !entries.some((entry) => matchesAllowlistEntry(entry, packedPath)),
  );

  if (missing.length > 0) {
    errors.push(
      `documented shipped path missing from npm pack output: ${missing.join(", ")}`,
    );
  }
  if (undocumented.length > 0) {
    const unique = [...new Set(undocumented)];
    errors.push(
      `packed path is not documented in SHIPPED_PATH_ALLOWLIST: ${unique.join(", ")}`,
    );
  }

  if (readmeContent !== null) {
    const sync = validateAllowlistReadmeSync(entries, readmeContent);
    errors.push(...sync.errors);
  }

  return { ok: errors.length === 0, errors, packedCount: packedPaths.length, missing, undocumented };
}

/**
 * Keep the allowlist in step with the README `## Package contents` table: the
 * implicit manifest allowance aside, the two must name the same paths.
 */
export function validateAllowlistReadmeSync(
  entries = SHIPPED_PATH_ALLOWLIST.map(normalizeAllowlistEntry),
  readmeContent = "",
) {
  const documented = extractReadmePackageContentsPaths(readmeContent);
  if (documented === null) {
    return { ok: false, errors: ["README Package contents section missing"] };
  }

  const allowlistPaths = entries
    .filter((entry) => !entry.implicit)
    .map((entry) => entry.path);
  const allowlistSet = new Set(allowlistPaths);
  const documentedSet = new Set(documented);

  const allowlistOnly = allowlistPaths.filter((path) => !documentedSet.has(path));
  const readmeOnly = documented.filter((path) => !allowlistSet.has(path));

  const errors = [];
  if (allowlistOnly.length > 0) {
    errors.push(
      `SHIPPED_PATH_ALLOWLIST documents paths absent from the README Package contents table: ${allowlistOnly.join(", ")}`,
    );
  }
  if (readmeOnly.length > 0) {
    errors.push(
      `README Package contents table lists paths absent from SHIPPED_PATH_ALLOWLIST: ${readmeOnly.join(", ")}`,
    );
  }
  return { ok: errors.length === 0, errors, allowlistOnly, readmeOnly };
}

/**
 * Run `npm pack --dry-run --json` offline. `prepack` still runs `npm run
 * build`, which is why the real tarball holds compiled `dist/` files that the
 * manifest `files` list never names.
 */
export function packDryRunDocument(root = ROOT) {
  const args = ["pack", "--dry-run", "--json"];
  const npmCli = process.env.npm_execpath;
  let stdout;
  if (npmCli) {
    stdout = execFileSync(process.execPath, [npmCli, ...args], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } else if (process.platform === "win32") {
    // Windows: spawning npm.cmd without a shell often throws EINVAL.
    stdout = execSync(["npm", ...args].join(" "), {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } else {
    stdout = execFileSync("npm", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  return parsePackJson(stdout);
}

/** Parse the JSON body of `npm pack --json`, ignoring any leading npm noise. */
export function parsePackJson(stdout = "") {
  const trimmed = String(stdout).trim();
  const starts = ["[", "{"].map((character) => trimmed.indexOf(character)).filter((index) => index >= 0);
  if (starts.length === 0) {
    throw new Error(`npm pack produced no JSON document: ${trimmed.slice(0, 200)}`);
  }
  return JSON.parse(trimmed.slice(Math.min(...starts)));
}

export function runCheckPackContents({
  root = ROOT,
  packJsonPath,
  readmePath = join(root, "README.md"),
  allowlist = SHIPPED_PATH_ALLOWLIST,
} = {}) {
  const packDocument = packJsonPath
    ? JSON.parse(readFileSync(packJsonPath, "utf8"))
    : packDryRunDocument(root);
  const readmeContent = readFileSync(readmePath, "utf8");
  const result = validatePackContents(packDocument, { allowlist, readmeContent });
  if (!result.ok) {
    console.error(result.errors.join("\n"));
    return 1;
  }
  console.log(`pack-contents ok (${result.packedCount} packed files)`);
  return 0;
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--pack-json") options.packJsonPath = argv[(index += 1)];
    else if (arg === "--readme") options.readmePath = argv[(index += 1)];
    else if (arg === "--root") options.root = argv[(index += 1)];
  }
  return options;
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  process.exitCode = runCheckPackContents(parseArgs(process.argv.slice(2)));
}
