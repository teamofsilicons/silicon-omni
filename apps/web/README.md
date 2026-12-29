# Website and plugin store

Last updated: 2026-12-29

The public site `omni.teamofsilicons.com`: the home page, the documentation, and the plugin store that `omni search`, `omni add` and `omni publish` use. Next.js, running on Vercel. Omni has no other server: this is its whole online part.

## How it works

- **Pages** are in `app/`: home (`page.tsx` and `landing/`), `docs/`, `models/`, `power-users/`, `routing/` and `plugins/`. `preview/` holds design studies that search engines are told to skip.
- **Feeds** are fixed data from `lib/omni-data.ts`: `/categories.json` (also `/api/categories`) and `/registry.json`. `/health` answers `ok` while the site is up, and nothing else.
- **`/choose.json`** names the model for a word such as `fast` or `code`. Omni 0.10, which is built into Silicon, asks it at `backend.omni.teamofsilicons.com`. Its list is `models.json`, and `lib/choose.ts` picks from it.
- **The store** is `app/api/`, with the work done in `lib/`:

| Request | What happens |
| --- | --- |
| `GET /api/plugins`, `/api/plugins/{id}`, `/api/plugins/org/{id}` | Lists what the caller may see (`plugin-store.ts`, ranked by `plugin-search.ts`) |
| `GET /api/plugins/{id}/download` | Returns the checksum and a download link that lasts five minutes |
| `POST /api/auth/slt` | Trades a one-time Silicon Accounts token for a store session (`store-auth.ts`) |
| `POST`, then `PUT /api/plugins/{id}/publish` | Gives an upload link, then checks the uploaded file and adds it to the store |
| `POST /api/plugins/{id}/access` | Makes a plugin public or private and changes who is invited |

Every error has a `code`, a `message` and a `hint` that says what to do next. The hints are in `lib/store-auth.ts`.

Every signed-in request asks Silicon Accounts whether the sign-in is still valid. Publishing for a team also asks Silicon Organizations. The full description is in [docs/plugin-store.md](../../docs/plugin-store.md).

## Run and test

```bash
npm ci
npm run dev
npm run check && npm test && npm run build
```

From the main folder, `./scripts/store-e2e.sh` tests the whole store with the real `omni` command and no AWS.

## Settings and addresses

[.env.example](.env.example) lists them all. `SILICON_APP_SECRET` is secret and stays on the server. The Accounts and Organizations addresses are in `lib/store-auth.ts`, and the AWS names in `lib/marketplace-aws.ts`. For production, `OMNI_STORE_REGION`, `OMNI_STORE_BUCKET` and `OMNI_STORE_ROLE_ARN` are set in Vercel and name the store in Mumbai. `vercel.json` runs the server code in Mumbai too.

`OMNI_STORE_DIR` keeps the store in a local folder and accepts made-up sign-ins. It is for your own computer only, and is ignored on Vercel.

## Where data is kept

In a private S3 bucket made by `infra/store.yml`: `store.json` lists all plugins, and `plugins/` holds the files. Sign-ins are not saved: the session is sealed into the token that the command keeps.

## Things that surprise people

- Every merge to `main` puts this site live.
- `store.json` is one file. Each write checks that nobody changed it in between, and earlier copies are kept by S3.
- A published version can never be replaced, only followed by a newer one.
- The categories here and those built into `crates/omni-core/src/routing.rs` are two copies. Change both, with the same revision.
- `/choose.json` looks unused, because nothing in this repository asks it. Without it, a Silicon with a `silicon.yaml` and no saved answer can't start its AI. It was missing from 28 November to 26 December 2026.
- `lib/legacy-catalog.json` is a frozen list of early releases. Nothing updates it.
