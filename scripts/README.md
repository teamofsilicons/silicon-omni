# Scripts

Last updated: 2026-12-29

Installing, testing and releasing Omni. Run them from the main folder.

| Script | Who runs it | What it does |
| --- | --- | --- |
| `install.sh` | Anyone | Downloads the matching GitHub release of `omni` for macOS or Linux |
| `install-local-plugins.sh <id>` | Developers | Builds plugins from this checkout and installs them. It never replaces an installed one |
| `store-e2e.sh` | GitHub and developers | Starts the website on this computer and tests the plugin store with the real `omni` command |
| `test-init.py` | `store-e2e.sh` and the release | Creates a plugin with `omni init` and runs it |
| `test-codex-tools.py` | The release | Checks that the packaged Codex plugin can use its tools, without an account |
| `bench.py` | Developers | Measures memory and speed with the mock plugin |
| `verify-release.py` | A releaser | Checks the downloaded files of a release, then lays them out for publishing |
| `publish-plugins.sh` | A releaser | Publishes the checked plugins to the store |
| `package-apps.py` | A releaser | Builds the package for Silicon Apps |

## How a release works

1. A version tag starts `.github/workflows/release.yml`. It builds on four systems and makes a draft GitHub release.
2. A person downloads the draft's files. `verify-release.py` checks every one and prepares a folder.
3. A person signs in and runs `publish-plugins.sh`, which skips versions that are already published.
4. `package-apps.py` makes the Silicon Apps package.

All steps with their order, the Rust crates included, are in [docs/release.md](../docs/release.md).

## Settings and data

`store-e2e.sh` uses port 3111 unless `PORT` is set, needs `npm ci` in `apps/web` first, and works in a temporary folder that it removes. The releaser's scripts use your own `gh` and `omni` sign-ins and save none.

## Things that surprise people

- `store-e2e.sh` does not test S3, Silicon Accounts or Silicon Organizations. It uses a local folder and made-up sign-ins.
- Publishing to the plugin store cannot be undone. Run `publish-plugins.sh --check` first.
