# Releasing Omni

Last updated: 2027-01-01

A release has five parts. Each can be done only once per version, so check before you go on to the next.

1. **Version.** Set the same number in `Cargo.toml` (the workspace and its four `omni-*` dependencies), in every `plugins/*/plugin.toml`, in `apps.yaml`, in `package.json` and `package-lock.json` of `apps/web` and `ui`, in `ui/src/acp.ts` and in `apps/web/app/docs/docs.tsx`. Run `cargo check` so that `Cargo.lock` follows, and build the dashboard again ([ui](../ui/README.md)). Give `Unreleased` in `CHANGELOG.md` the number and the date. Merge to `staging`, then `staging` to `main`. The merge to `main` puts the website live.
2. **GitHub.** Push the tag `v<version>` on `main`. `.github/workflows/release.yml` builds for four systems and makes a draft. Download its files and check them with `scripts/verify-release.py`, then publish the draft. From then on `install.sh` installs this version.
3. **Plugins.** An owner or admin of the organization runs the checked `publish-plugins.sh`. The commands are in [plugin-store.md](plugin-store.md#release-and-deployment).
4. **crates.io.** Publish the crates in this order, because each needs the ones before it:

   ```bash
   for crate in omni-protocol omni-plugin-sdk omni-core omni-dashboard silicon-omni-cli; do
     cargo publish --locked -p "$crate"
   done
   ```

   The plugins are not on crates.io.
5. **Silicon Apps.** Build a package for each system with `scripts/package-apps.py` and release it as an author of the app.

The TypeScript SDK in `sdk/ts` has its own version and is not on npm.

A person who updates runs `omni service restart` afterwards. It waits for running turns.
