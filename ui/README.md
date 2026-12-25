# Dashboard page

Last updated: 2026-12-26

The local dashboard people see at `http://127.0.0.1:4242`: accounts, plugins, sessions, routing and requests. React and TypeScript, built with Vite, and packed into the `omni` program. The public website is `apps/web`, not this.

## How it works

1. `src/main.tsx` starts `src/App.tsx`, which holds the state and shows one of the pages in `src/pages/`.
2. `src/acp.ts` opens a WebSocket to `/acp`, introduces itself, and asks for live events with `_omni/subscribe`.
3. Pages send requests such as `session/prompt` or `_omni/routing/update`, and redraw when events arrive.

`src/components/` has the frame, the pop-ups and the folder picker. `src/styles/` has the colors and layout.

## Run and test

Start `omni daemon` first. Then:

```bash
npm ci
npm run dev
```

This opens port 5173 and passes `/acp` on to the daemon at port 4242. There are no automatic tests here. `npm run build` checks the types.

To ship a change, build it and replace the copy that goes into `omni`:

```bash
npm run build
rm -rf ../crates/omni-dashboard/ui-dist
cp -R dist ../crates/omni-dashboard/ui-dist
```

## Settings and data

No settings. It talks only to the address it was opened from, and all data is in the daemon.

## Things that surprise people

- Forgetting the copy step is the usual reason a change does not show up.
- The version in `src/acp.ts` and `package.json` is changed by hand with each release.
