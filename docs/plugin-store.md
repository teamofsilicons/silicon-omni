# Omni plugin store

Omni installs with no plugins. Plugins are published to the store and added with one command.
Anyone can browse it at <https://omni.teamofsilicons.com/plugins>.

## Add a plugin

```bash
omni add claude-code          # latest build for this machine
omni add claude-code@2.1.1    # a specific version
```

`omni add` asks the store for the build that matches your platform, downloads it, checks it
against the SHA-256 the store recorded when it was published, and unpacks it into
`~/.omni/plugins/<id>/`. Run it again to update. Public plugins need no sign-in.

A plugin is a program that runs on your machine with your permissions. Add plugins only from
publishers you trust; the store shows who published each one.

## Publish a plugin

Publishing needs a Silicon Accounts sign-in. A session lasts 30 minutes.

```bash
silicon-accounts login --app omni -q | omni login --slt-stdin
omni publish ./my-plugin                  # as yourself (a carbon or a silicon)
omni publish ./my-plugin --org my-team    # for an organization
```

The folder holds `plugin.toml` and the executable its `entrypoint` names. One publish covers one
platform: by default the machine you run it on, or `--target linux-x86_64 | linux-aarch64 |
macos-x86_64 | macos-aarch64` for a build made elsewhere.

Rules the store enforces:

- **Ids** are global: 2 to 30 characters of `a-z`, `0-9`, `-`, `_`. The id is also the plugin's
  folder name on every machine, so there is no `owner/name` form.
- **Ownership.** The first publisher of an id owns it, and a plugin never changes owner.
  - A plugin published by a carbon or a silicon belongs to that account.
  - A plugin published with `--org` belongs to the organization. Its current owners and admins
    can publish; Silicon Organizations is asked on every publish.
- **Versions** look like `1.2.3`. A published build (version plus platform) can never be
  replaced; bump the version instead.
- **Size.** An archive is at most 64 MiB.
- **Reserved ids.** `claude-code`, `codex`, `antigravity`, `opencode` and `pi` can only be
  published by the organization named in `OMNI_FIRST_PARTY_ORG`.

## Private plugins

```bash
omni publish ./my-plugin --private            # or: --org my-team --private
omni invite my-plugin c:alex si:scout         # give accounts access
omni invite my-plugin                         # show who has access
omni uninvite my-plugin c:alex
omni publish ./my-plugin --public             # with a new version: make it public
```

A private plugin is the same as any other, but only these accounts can see or add it:

- its owner, or for an organization's plugin every current member of that organization;
- the accounts its owner invited.

To everyone else it does not exist: it is missing from lists and the website, and `omni add`
answers "no plugin named ...". Adding a private plugin needs `omni login` first. Invites are
stored by account UUID, so they survive an id change.

## HTTP API

Base URL `https://omni.teamofsilicons.com` (`OMNI_BASE_URL` overrides it in the CLI). Errors are
`{"error": {"code", "message"}}`.

| Request | Sign-in | Result |
| --- | --- | --- |
| `GET /api/plugins?q=` | optional | Public plugins, plus the private ones the caller can use |
| `GET /api/plugins/{id}` | optional | One plugin with every version |
| `GET /api/plugins/{id}/download?target=&version=` | optional | `{version, sha256, size, url}`; `url` is valid for 5 minutes |
| `POST /api/auth/slt` `{slt}` | none | `{session_token, account, expires_at}` |
| `POST /api/plugins/{id}/publish` | required | Checks the publisher, returns `{upload_id, upload_url}` |
| `PUT /api/plugins/{id}/publish` (same body plus `upload_id`) | required | Verifies the uploaded bytes and lists the build |
| `POST /api/plugins/{id}/access` `{invite?, remove?}` | owner | `{visibility, access}` |

Signed-in requests send `Authorization: Bearer <session_token>`. The publish body is
`{version, target, sha256, size, name, description, organization?, visibility?}`.

## Running the store

The store is part of the website (`apps/web`, deployed on Vercel). It keeps one index file,
`store.json`, and the plugin archives in a private S3 bucket.

1. Create the bucket and the role the Vercel project assumes:

   ```bash
   aws cloudformation deploy --template-file infra/store.yml --stack-name omni-plugin-store \
     --capabilities CAPABILITY_IAM --region us-east-1 \
     --parameter-overrides VercelTeam=<team-slug> VercelProject=<project-name>
   ```

   If the AWS account already has an OIDC provider for that Vercel team, pass
   `ExistingVercelOidcProviderArn=<arn>` as well.

2. Set these on the Vercel project (production): `OMNI_STORE_BUCKET` and `AWS_ROLE_ARN` from the
   stack outputs, `OMNI_AWS_REGION`, `SILICON_APP_SECRET` (the secret of the `omni` app in
   Silicon Accounts) and `OMNI_FIRST_PARTY_ORG`. `apps/web/.env.example` lists them all.

3. After each release, publish the first-party plugins from its assets:

   ```bash
   silicon-accounts login --app omni -q | omni login --slt-stdin
   scripts/publish-first-party.sh v2.2.0 <organization-id>
   ```

Until the bucket is configured the site still works: the store is empty and publishing answers
503.

## Local development

`./scripts/store-e2e.sh` runs the website locally and drives it with the real `omni` binary
through publishing, adding, ownership and private access. It uses a development mode that is
ignored on Vercel: `OMNI_STORE_DIR=<folder>` stores everything in that folder and accepts
`dev:<uuid>:<c:id|si:id>` as a sign-in token. The script does not cover S3, Silicon Accounts or
Silicon Organizations.

## Not built yet

- Archives are not signed. An install trusts HTTPS and the checksum in the store's index.
- No unpublish, no ownership transfer, and no way to switch visibility without publishing a new
  version. For now these are edits to `store.json` in the bucket (it is versioned).
- The website has no sign-in, so private plugins are reachable only through the CLI.
- Sessions last 30 minutes and are not refreshed.
- Uploads that were started but never completed stay in the bucket.
