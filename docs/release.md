# Release

This package uses npm Trusted Publishing with GitHub Actions OIDC.

Do not add `NPM_TOKEN` or long-lived npm tokens to GitHub Secrets.

## One-time npm setup

On npmjs.com, configure Trusted Publishing for this package:

- Publisher: GitHub Actions
- Repository: this GitHub repository
- Workflow filename: `publish.yml`

## Publish

```bash
npm version patch
git push
```

On `main`, `.github/workflows/auto-release.yml` checks `package.json` version. If `v<version>` does not exist yet, it creates the tag, creates the GitHub Release, then explicitly dispatches `.github/workflows/publish.yml` for that tag.

Publishing also runs when a GitHub Release is published, and can be run manually from GitHub Actions with `workflow_dispatch`.

`publish.yml` intentionally has **no** `push` trigger. A version-bump push to `main` used to fire publish directly *and* via the `auto-release.yml` dispatch, which caused a TOCTOU race (DOT-881 / `docs/investigations/2026-07-07-duplicate-publish-guard-e403.md`). The single handoff path is `auto-release.yml` → `workflow_dispatch`.

The workflow skips `name@version` if that exact package version already exists on npm. The skip step uses the **public registry HTTP API** (`curl`) before `setup-node` configures OIDC — authenticated `npm view` after OIDC can mis-report `404` and cause duplicate publish failures (see pi-extension-template `docs/publish-rerun-rollout.md`).

## Workflow guardrail

Do not ship a new Pi OSS package or version bump with only `package.json` changes.
The repository must include the release workflow pair:

- `.github/workflows/auto-release.yml` creates `v<version>` tags and GitHub Releases from `main` version bumps.
- `.github/workflows/publish.yml` publishes to npm through Trusted Publishing.

Important: tags or releases created by `GITHUB_TOKEN` do not reliably fan out into another workflow through normal `push.tags` or `release.published` triggers. The template keeps publishing reliable by having `auto-release.yml` explicitly dispatch `publish.yml` after creating the tag/release. If you change the release flow, keep one explicit handoff path: `workflow_dispatch` from auto-release, `repository_dispatch`, or `workflow_run` on the auto-release workflow.

## GitHub Actions requirements

- `permissions: id-token: write`
- `permissions: actions: write` on auto-release so it can dispatch `publish.yml`
- `auto-release.yml` must call `gh workflow run publish.yml --ref "$TAG" -f ref="$TAG"`, or `publish.yml` must have an equivalent explicit handoff trigger such as `workflow_run`
- GitHub-hosted runner
- Node.js 24, so the release job uses a current npm CLI for Trusted Publishing
- No `NPM_TOKEN`
- `npm publish` from the configured workflow file

## First release checklist

- [ ] `package.json` name is final
- [ ] `repository.url` points to the real GitHub repository
- [ ] npm Trusted Publisher is configured
- [ ] `npm run ci` passes
- [ ] `npm run check:pack-contents` passes, so the tarball holds only documented shipped paths
- [ ] CHANGELOG.md has the release date

`npm run check:pack-contents` (also part of `npm run ci`) runs `scripts/check-pack-contents.mjs`, which compares the `npm pack --dry-run --json` file list with `SHIPPED_PATH_ALLOWLIST` and with the README `## Package contents` table. It fails the build by path, reporting `documented shipped path missing from npm pack output` and `packed path is not documented in SHIPPED_PATH_ALLOWLIST`, so the tarball check no longer needs a manual list comparison. The check stays offline: no network, no publish.

