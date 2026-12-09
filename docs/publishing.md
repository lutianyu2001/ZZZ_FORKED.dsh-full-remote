# Publishing

The package is published to npm as `@tianyulu/dsh-full-remote`, by hand, from the commit
that the release's tag then points at. A release goes out in this order:

1. **Version.** Set `version` in `package.json`, move the `Unreleased` entries of
   `CHANGELOG.md` under the new version, and commit that alone as
   `chore(release): release v<VERSION>`.
2. **Pack.** In a clean checkout of that commit:

   ```sh
   scripts/pack-release.sh
   ```

   It installs from `pnpm-lock.yaml`, runs `pnpm run check:ci` (lint, typecheck, unit and
   client tests, build) and writes `release/tianyulu-dsh-full-remote-<VERSION>.tgz`. It
   refuses a checkout with uncommitted changes.
3. **Try the tarball** in a scratch Harness home before it is published, since a version
   cannot be published twice:

   ```sh
   DSH_HOME=<SCRATCH_DIR> dsh plugin --profile web add "$PWD"/release/tianyulu-dsh-full-remote-<VERSION>.tgz
   DSH_HOME=<SCRATCH_DIR> dsh --profile web --port <PORT>
   ```

   Open the printed address, start the proxy in **Settings → Reverse proxy** and sign in
   through it.
4. **Publish**, signed in to npm as the owner of the `@tianyulu` scope (`npm login`):

   ```sh
   scripts/publish-npm.sh release/tianyulu-dsh-full-remote-<VERSION>.tgz
   ```

   It publishes under the dist-tag `latest` and does nothing when npm already has that
   version. `npm_config_dry_run=true scripts/publish-npm.sh <TARBALL>` shows what would be
   sent without publishing.
5. **Tag** the commit the tarball was built from, and no other, then push the tag and
   create the GitHub release with the tarball attached:

   ```sh
   git tag -s v<VERSION> <COMMIT>
   git push origin v<VERSION>
   gh release create v<VERSION> release/tianyulu-dsh-full-remote-<VERSION>.tgz --title v<VERSION> --notes-file <NOTES_FILE>
   ```
6. **Check** that `npm view @tianyulu/dsh-full-remote version` prints the new version. A new
   package's page can answer 404 for some minutes after its first version;
   `https://registry.npmjs.org/@tianyulu/dsh-full-remote/<VERSION>` answers at once.

## What the package carries

`package.json`'s `files` lists what goes into the tarball: the built `lib/`, the patch
manifest `cordis.patch.yml`, and the documents named there. `pnpm pack` runs the `prepare`
build, so the tarball never holds a stale `lib/`.

## Harness versions

The plugin is verified against the `@deepseek-ai/dsh` version its dev dependencies pin (see
[compatibility](./compatibility.md)). `dsh plugin add` forwards to pnpm in the profile's
directory, so a scoped package name installs like any other, and the Harness loads the
plugin by the `name` in `cordis.patch.yml`.
