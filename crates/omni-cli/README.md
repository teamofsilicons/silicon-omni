# omni-cli

Last updated: 2027-01-01

The `omni` command, published as `silicon-omni-cli`. It is both the program people type and the daemon that keeps running. The work itself happens in `omni-core`.

To install and use Omni, start with the [main README](https://github.com/teamofsilicons/silicon-omni#readme). This page is for people who change the code.

## How it works

`src/main.rs` reads the command and calls the engine:

- `omni daemon` opens `OMNI_HOME/omni.sock`, starts the dashboard and serves clients until it is stopped. `omni service install` keeps it running, with a LaunchAgent on macOS or a systemd user service on Linux. The service runs its own copy of the program. After an update, `omni service restart` replaces that copy with the `omni` you call and keeps the service's options. It first waits until the daemon runs no turn, unless you add `--now`.
- `omni acp` is what an agent app starts. It passes standard input and output on to the daemon, or runs on its own with `--standalone`.
- `plugin`, `account`, `auth`, `models`, `limits`, `route`, `session` and `doctor` manage and inspect Omni.
- `storage` (`src/storage.rs`) shows what Omni keeps on the disk, chooses a profile and cleans up now. It asks the running daemon, and does the work itself if there is none. `session archive`, `session unarchive` and `session delete` work the same way. See [storage](../../docs/storage.md).
- `search`, `add`, `publish`, `invite` and `uninvite` use the plugin store.
- `init` (`src/init.rs`) writes a working Python plugin from the files in `src/starter/`.
- `accounts`, `login` and `logout` (`src/silicon_accounts.rs`) are the Silicon Accounts sign-in, needed only to publish and to add private plugins. `login` trades a one-time token for a 30-minute store session.

## Run and test

```bash
cargo run --locked -p silicon-omni-cli -- --help
cargo test --locked -p silicon-omni-cli
./scripts/store-e2e.sh
```

Set `OMNI_HOME` to an empty folder while you try things, so your real accounts and sessions stay out of it.

## Settings and addresses

`--home` or `OMNI_HOME` picks the data folder. `OMNI_BASE_URL` picks another plugin store, and `ACCOUNTS_URL` changes the Accounts address shown by `omni accounts`. The defaults are in `crates/omni-core/src/plugin_store.rs` and `src/silicon_accounts.rs`. See [omni-core](../omni-core/README.md) for the rest.

## Where data is kept

In `OMNI_HOME`, except the store session: with `SILICON_HOME` set it is `$SILICON_HOME/.omni/silicon-account.json`, otherwise `OMNI_HOME/silicon-account.json`.

## Things that surprise people

- There are two kinds of sign-in. `omni auth` signs in to a model provider such as Claude. `omni login` signs in to Silicon Accounts. Neither replaces the other.
- A second daemon in the same `OMNI_HOME` refuses to start.
- Silicon Apps and the tests here read `omni accounts --json` and `omni login status --json`. Keep `app_id` and `authenticated`.
