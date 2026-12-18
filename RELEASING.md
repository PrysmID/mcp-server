# Releasing `@prysmid/mcp`

Publication runs through GitHub Actions on tag push. There is no manual `npm publish` step — every release goes through the workflow so the provenance attestation is signed by GitHub's OIDC identity.

## TL;DR

```bash
git checkout main && git pull
npm version <patch|minor|major> --no-git-tag-version
NEW=$(node -p "require('./package.json').version")
git add package.json package-lock.json
git commit -m "release: v$NEW — <one-line summary of what changed>"
git tag -a "v$NEW" -m "v$NEW"
git push origin main "v$NEW"
gh run watch -R PrysmID/mcp-server "$(gh run list -R PrysmID/mcp-server --workflow publish.yml -L 1 --json databaseId -q '.[0].databaseId')" --exit-status
npm view @prysmid/mcp version   # should equal $NEW
```

## Versioning

We follow semver against the **tool surface** the MCP exposes, not against internal refactors:

- **patch** — bug fix in an existing tool, doc/runtime polish, transitive dependency bump.
- **minor** — new tool, new optional argument, new env var, new check inside `prysmid_setup_check`.
- **major** — removed tool, renamed tool, removed required argument, breaking change in the wire format the server speaks.

Pre-1.0 we treat breaking changes as **minor** bumps (semver pre-1.0 convention). After 1.0 we'll switch to strict major-on-break.

## The workflow

`.github/workflows/publish.yml` triggers on `push` of tags matching `v*.*.*` and runs, in order:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. `npm run build`
5. `npm publish --access public` (authenticated by OIDC; provenance is automatic)

`id-token: write` lets npm obtain the OIDC credential and publish a sigstore attestation linking the package to the GitHub commit + workflow run that built it. Consumers can verify it with `npm audit signatures` or `npm view @prysmid/mcp --json | jq .dist.attestations`.

Publishing uses **npm Trusted Publishing (OIDC)** — there is **no npm token**. The workflow asks GitHub for an OIDC token (`id-token: write`) and npm exchanges it for a short-lived publish credential that only works for this repo and this workflow file. Provenance is attached automatically. Nothing to rotate, nothing that expires silently (the old `NPM_TOKEN` setup broke twice with a misleading `404 PUT`).

## One-time setup on npmjs.com (owner of the `@prysmid` scope)

1. Sign in to npmjs.com with the account that owns the `prysmid` organization.
2. Open the package page → **Settings** → **Trusted Publisher** → **GitHub Actions**.
3. Fill in: Organization or user **`PrysmID`**, Repository **`mcp-server`**, Workflow filename **`publish.yml`**, Environment **(empty)**.
4. Save. Optionally, under **Publishing access**, choose *Require two-factor authentication and disallow tokens* so only the trusted publisher can publish.
5. Revoke the old granular token (`NPM_PRYSMID_TOKEN_ALL_PACKAGES`) once a release has gone out through the trusted publisher, and delete the repo secret `NPM_TOKEN`.

The job upgrades npm to `^11.5.1` because Node 22 ships an older npm without trusted-publishing support.

## Known gotchas

### `404 Not Found - PUT /@prysmid%2fmcp`

npm answers 404 (not 401/403) whenever it can't authenticate the publish. With trusted publishing that means the Trusted Publisher on npmjs.com doesn't match this run: check organization `PrysmID`, repository `mcp-server` and workflow filename `publish.yml` (exact, case-sensitive), and that the job has `id-token: write` and npm >= 11.5.1. (Under the old token setup it meant an expired token — observed 2026-05-20 and 2026-12-17.)

### Provenance attestation appears in sigstore even when `npm publish` fails

The workflow signs and publishes the provenance attestation **before** the registry upload. If the registry rejects the upload, the attestation is already in the transparency log (search.sigstore.dev). This is harmless — the package version it points to does not exist on npm, so nothing resolves to it — but it means the sigstore index will show a "ghost" entry for the failed attempt. On the successful retry, a new attestation is published; both remain in the immutable log forever.

### `npm version` mutates `package-lock.json` too

Commit both files. The publish workflow uses `npm ci` which fails if the lockfile and `package.json` disagree.

## Quick verification after release

```bash
npm view @prysmid/mcp version                # should match the new tag
npm view @prysmid/mcp dist-tags.latest       # idem
npm view @prysmid/mcp --json | jq '.dist.attestations'   # provenance present
```

For end-to-end verification of a new tool added in the release, invoke it from a fresh agent:

```bash
npx -y @prysmid/mcp@<version> --help          # smoke
```
