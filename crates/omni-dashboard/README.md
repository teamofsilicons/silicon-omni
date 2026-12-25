# omni-dashboard

Last updated: 2026-12-26

The small web server behind Omni's local dashboard, by default at `http://127.0.0.1:4242`. `omni daemon` runs it, and `omni dashboard` can run it alone. The page itself is written in `ui/`.

## How it works

1. When it is compiled, `build.rs` packs every file from `ui-dist/` into the program, so there is nothing to install next to it.
2. `src/lib.rs` serves those files. An address without a file extension returns `index.html`.
3. `/acp` is a WebSocket. Each line from the browser goes to Omni's socket (`omni.sock`), and each answer comes back.

There is no separate web API: the dashboard speaks the same protocol as every other client.

## Run and test

```bash
cargo test --locked -p omni-dashboard
```

To change the page, build it in `ui/` and replace `ui-dist/`. See [ui/README.md](../../ui/README.md).

## Settings and data

The host and port come from `omni daemon --host --port`, and `--no-dashboard` turns it off. It saves nothing.

## Things that surprise people

- `ui-dist/` is committed. A change in `ui/src` does nothing until the built files are copied here.
- Everyone who can reach the port can use Omni as you. Keep it on this computer, and turn it off on a shared server.
