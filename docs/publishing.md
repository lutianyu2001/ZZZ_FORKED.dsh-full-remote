# Publishing

The package is published to npm as `@tianyulu/dsh-full-remote` by the `Release` workflow
(`.github/workflows/release.yml`), through npm's trusted publishing: npm accepts a publish
from that workflow in `lutianyu2001/dsh-full-remote` without a token and attaches
provenance to the version. A release goes out in this order:

1. **Version.** Set `version` in `package.json`, move the `Unreleased` entries of
   `CHANGELOG.md` under the new version, and commit that alone as
   `chore(release): release v<VERSION>`.
2. **Try the tarball** in a scratch Harness home before the tag is pushed, since a version
   cannot be published twice. In a clean checkout of the release commit:

   ```sh
   scripts/pack-release.sh
   DSH_HOME=<SCRATCH_DIR> dsh plugin --profile web add "$PWD"/release/tianyulu-dsh-full-remote-<VERSION>.tgz
   DSH_HOME=<SCRATCH_DIR> dsh --profile web --port <PORT>
   ```

   `scripts/pack-release.sh` installs from `pnpm-lock.yaml`, runs `pnpm run check:ci`
   (lint, typecheck, unit and client tests, build) and writes
   `release/tianyulu-dsh-full-remote-<VERSION>.tgz`. Open the printed address, start the
   proxy in **Settings → Reverse proxy** and sign in through it.
3. **Tag** the release commit, and no other, and push the commit and the tag:

   ```sh
   git tag -s v<VERSION> <COMMIT> -m v<VERSION>
   git push origin main v<VERSION>
   ```

   The tag starts the workflow. It runs CI, checks that the tag matches `package.json`,
   packs the tagged commit with `scripts/pack-release.sh`, publishes the tarball with
   `scripts/publish-npm.sh` under the dist-tag `latest`, and creates the GitHub release
   with the tarball attached and notes generated from the commits. A pre-release tag
   (`v<VERSION>-rc.<N>`, likewise `-alpha`, `-beta`, `-pre`, `-preview`, `-dev`) is packed
   with that version and gets a GitHub pre-release only, never an npm version.
4. **Check** that `npm view @tianyulu/dsh-full-remote version` prints the new version. A
   package's page can answer 404 for some minutes after a new version;
   `https://registry.npmjs.org/@tianyulu/dsh-full-remote/<VERSION>` answers at once.

### Trusted publisher

npm trusts the workflow through a trusted publisher set on the package:

```sh
npm trust list @tianyulu/dsh-full-remote
```

shows it, and the owner of the `@tianyulu` scope sets it, signed in with `npm login`, with

```sh
npm trust github @tianyulu/dsh-full-remote --file release.yml --repo lutianyu2001/dsh-full-remote --env npm --allow-publish
```

`npm trust` needs npm 11.15.0 or later. The publishing job runs in the GitHub environment
`npm`, which the trusted publisher names; the workflow's Node 24 ships npm 11.5.1 or later,
which trusted publishing needs.

### Publishing by hand

`scripts/publish-npm.sh` also publishes from this machine, signed in with `npm login`:

```sh
scripts/publish-npm.sh release/tianyulu-dsh-full-remote-<VERSION>.tgz
```

It does nothing when npm already has that version, so the workflow run for the same tag
then only creates the GitHub release. `npm_config_dry_run=true scripts/publish-npm.sh
<TARBALL>` shows what would be sent without publishing.

## What the package carries

`package.json`'s `files` lists what goes into the tarball: the built `lib/`, the patch
manifest `cordis.patch.yml`, and the documents named there. `pnpm pack` runs the `prepare`
build, so the tarball never holds a stale `lib/`.

## Harness versions

The plugin is verified against the `@deepseek-ai/dsh` version its dev dependencies pin (see
[compatibility](./compatibility.md)). `dsh plugin add` forwards to pnpm in the profile's
directory, so a scoped package name installs like any other, and the Harness loads the
plugin by the `name` in `cordis.patch.yml`.
