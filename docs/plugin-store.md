# Omni plugin marketplace

Omni starts with an empty plugin directory. Use the [marketplace](https://omni.teamofsilicons.com/plugins) or the CLI to choose your first harness.

```bash
omni search                         # browse everything visible to you
omni search "local models"          # filter by capability, name, id or publisher
omni search "ChatGPT" --json        # array of installable plugin summaries
omni add codex                      # latest compatible release
omni add codex@2.2.0                # pin a version
omni plugin list                    # installed plugins
```

Public search and installation work without sign-in. Anonymous visitors see public listings. Requests carrying a valid marketplace session also include private listings that account can access. Click an organization name to see its catalog. JSON includes `id`, `name`, `publisher`, `description`, `version`, `visibility` and the latest version's `targets`. The installer selects the newest build for the current platform.

A plugin runs programs with your permissions, including a health check at installation. Check the publisher before adding one. Omni verifies the download size, SHA-256, manifest identity, protocol, version, executable and declared assets. It rejects unsafe paths, links and special files before replacing a plugin. Repeating `omni add` replaces that plugin's directory. Keep accounts and settings outside it. Upgrading Omni itself leaves `~/.omni` and the explicit `OMNI_PLUGINS_DIR` search path alone. If a previous installation relied on adjacent bundled plugins, add those by id and restart the daemon.

## Create your first plugin

Omni 2.3+ includes an offline starter. Install Python 3.9 or newer on the development and target machines and ensure `python3` is on PATH.

```bash
omni init my-plugin
./my-plugin/omni-plugin --test "Hello"
```

`omni init` uses a validly named empty current directory or creates a new `my-plugin` folder. A named command creates a new folder. It refuses existing paths and never installs, reserves a name or publishes. Add `--json` to return the path, files, runtime and id.

| File | Purpose |
| --- | --- |
| `integration.py` | Replace `respond(prompt, history, api_key)` with your text integration. Return a string. Set `MODEL` and optionally `REQUIRES_API_KEY`. |
| `omni-plugin` | Executable Python runner for health, authentication, model discovery, ACP session handling and a local test. |
| `plugin.toml` | Name, description, ID, version, executable and explicit list of assets. |

For the offline example the third argument is `None`. When key authentication is enabled, users run `omni auth login <account>`. The starter stores each account’s key in a separate file with mode 0600 in its Omni account directory. No credential belongs in the plugin folder. The active session's history contains messages with `role` and `content`. Cancellation suppresses late replies. Use timeouts for remote work. The [authoring guide](https://omni.teamofsilicons.com/docs/plugins) covers custom harnesses.

```bash
(
  export OMNI_HOME="$(mktemp -d)" || exit 1
  omni plugin install ./my-plugin
  omni plugin list
  omni account create demo --plugin my-plugin
  omni models demo
)
```

## Publish as a person or Silicon

Sign in with the Carbon or Silicon account that should own the id. The login token travels over stdin. A marketplace session lasts up to 30 minutes and is scoped to one store URL.

```bash
silicon-accounts login --app omni -q | omni login --slt-stdin
omni login status --json
omni publish ./my-plugin
```

For example, a folder can contain an executable named `my-harness`, a helper file in `bin/`, and this `plugin.toml`.

```toml
id = "my-harness"
name = "My harness"
version = "1.0.0"
description = "A coding harness with a local helper."
entrypoint = "./my-harness"
protocol_version = 1
assets = ["bin/helper"]
```

Build the executable for the platform you publish. The [Rust plugin SDK](../crates/omni-plugin-sdk) implements the control protocol. Publishing includes the manifest, its executable and individual regular files listed in the optional top-level `assets` array. Paths must be relative and inside the folder. Review assets for sensitive data. The compressed limit is 256 MiB, with 512 MiB unpacked and up to 4096 entries.

Each publish covers one platform. The default is the current machine. Use `--target linux-x86_64`, `linux-aarch64`, `macos-x86_64` or `macos-aarch64` for a build made elsewhere. Use `--json` for machine-readable results.

IDs are global and start with a lowercase ASCII letter or digit. They can contain 2–30 lowercase letters, digits, hyphens and underscores. The first publisher owns the id. Choose a new `major.minor.patch` version to replace an existing platform build. The fixture name `mock` and unsafe key `constructor` are unavailable. Existing plugin IDs are protected by ownership.

## Access and organizations

```bash
omni publish ./internal-tool --private
omni invite internal-tool c:alex si:scout
omni invite internal-tool                    # list access
omni uninvite internal-tool c:alex
omni publish ./team-tool --org my-team --private
```

Organization owners and administrators can publish on behalf of their organization. The server takes the handle, display name and logo from Silicon Organizations. Each version retains the submitting account. Platform builds also record their own submitter. Carbon and Silicon publishers retain their respective account IDs. The server checks current membership and permissions. A private listing is visible to its owner, current members for organization-owned listings and invited accounts. Invites use stable account UUIDs. Unauthorized discovery, details and downloads omit the listing. Global id availability may reveal that a name is taken. Revocation stops new downloads. It cannot recall previous downloads or signed links already issued.

Visibility applies to every build of the plugin. A new publish preserves it unless you specify `--public` or `--private`. Making a private plugin public exposes its previous builds too. There is no self-service unpublish or ownership transfer.

## Search and privacy

The CLI and web share one ranking function. An empty query lists visible plugins without an embedding request. An exact id selects that plugin. Other searches combine direct text matches with cosine similarity for recognized [search concepts](../apps/web/lib/search-concepts.json). If embeddings are unavailable, text search still works.

The server sends only public id, name, description, publisher id and public publisher name for document embeddings. It maps terms such as “offline” to fixed public concepts before requesting a query embedding. Private listings use local text matching. Raw queries, private descriptions, access lists, binaries, credentials and account sessions stay out of the embedding service. Avoid secrets in URLs or public descriptions.

The optional AWS Lambda uses Silicon Starter's Gemini Developer API `gemini-embedding-2` integration with standard online text requests and 768 dimensions. Its DynamoDB cache uses a hash of the model, dimension and exact formatted text. Unchanged metadata reuses vectors across platforms and versions. New public listings are indexed on publication. Searches backfill missing vectors. Each cache miss claims a short lease and a daily quota slot, capped at 512 requests per UTC day across the service. No embedding or storage key appears in catalog responses.

## HTTP API

The default origin is `https://omni.teamofsilicons.com`. Use `OMNI_BASE_URL` for another HTTPS store or loopback development server. Signed requests use a bearer session. Errors have an `error` object with a `code` for programs, a `message` for people and a `hint` that says what to do next.

| Request | Sign-in | Result |
| --- | --- | --- |
| GET /api/plugins?q= | Optional | Visible plugin summaries and ranking mode |
| GET /api/plugins/org/{handle} | Optional | Organization profile and visible plugins. Historical repository releases appear separately until an authorized publish. |
| GET /api/plugins/{id} | Optional | Versions, platforms, sizes and checksums |
| GET /api/plugins/{id}/download?target=&version= | Optional | Version, target, SHA-256, size and download URL |
| POST /api/auth/slt | Single-use SLT | Session token, account and expiry |
| POST /api/plugins/{id}/publish | Required | Upload id and signed upload URL |
| PUT /api/plugins/{id}/publish | Required | Verified listing |
| POST /api/plugins/{id}/access | Owner | Visibility and invite list |

Signed-out answers to the first three may be up to a minute old. Signed-in requests and downloads are always current.

Publish requests include `version`, `target`, `sha256`, `size`, `name`, `description` and optionally `organization` and `visibility`. Upload the exact archive with PUT, `If-None-Match: *` and its content length. Complete the publish with the same fields plus `upload_id`. The signed URL fixes the size and refuses to replace an existing upload. On completion the server reads the archive back, checks its SHA-256 and size against the request, and conditionally updates a versioned private index. Signed downloads last five minutes. Abandoned uploads may require administrative cleanup.

## Release and deployment

1. Tag the matching Cargo version. The release workflow stages only the CLI and license, tests a clean home, and produces five independent plugin archives on each of four runners. The Codex plugin includes the matching upstream runtime archive, metadata, license and notice. Native tool smoke tests run before packaging.
2. On the matching checkout, download all draft assets into a fresh folder. Run `scripts/verify-release.py <folder> --stage <new-directory>` with Python 3.11+ and the GitHub CLI. It checks GitHub digests, the checksum manifest, executable bits, native contents, Codex runtime platforms and hashes. Publishing the GitHub release only distributes files. It creates no marketplace listing.
3. Run `./publish-plugins.sh --check` in the staging directory to verify the builds offline. An organization owner or admin signs in to Omni, checks `omni login status --json`, and runs the staged `./publish-plugins.sh <handle>`. It checks staged hashes and calls `omni publish <folder> --target <platform> --org <handle>` for each build. Already published versions are skipped. For the Team of Silicons packages the handle is `tos`.
4. Build Silicon Apps packages with `scripts/package-apps.py --assets <folder> --target <platform> --output <new-file>`. Release through an authorized app author.

Earlier public repository releases are recorded in a frozen migration snapshot. The snapshot only preserves the existing versions and their digest-pinned downloads. The organization profile on an earlier listing identifies the intended successor. A newer version requires the matching organization and current owner or admin access, checked again after upload. Original repository attribution persists for older versions. No release workflow updates this snapshot.

The optional cached public search scores can be refreshed from `apps/web` with `OMNI_EMBED_FUNCTION=omni-plugin-store-embed ./node_modules/.bin/tsx scripts/refresh-release-scores.ts` using the deployment profile in ap-south-1. Changed metadata invalidates stale scores. The live index updates on publication.

Production runs on Vercel with OIDC scoped to one project and environment. Set `SILICON_APP_SECRET` for Silicon Accounts server-side exchange and live introspection. Keep it out of source and preview environments. `OMNI_STORE_REGION`, `OMNI_STORE_BUCKET` and `OMNI_STORE_ROLE_ARN` name the store in Mumbai (ap-south-1) and are set for production in Vercel, because two of them contain the account number. Without them, [marketplace-aws.ts](../apps/web/lib/marketplace-aws.ts) uses the old store in us-east-1. The server code runs next to the store, in `bom1` ([vercel.json](../apps/web/vercel.json)). See [the environment example](../apps/web/.env.example) for overrides.

Use `aws cloudformation package --template-file infra/store.yml --s3-bucket <private-artifact-bucket> --s3-prefix deploy --output-template-file <packaged.yml>`, then `aws cloudformation deploy --template-file <packaged.yml> --stack-name omni-plugin-store --capabilities CAPABILITY_IAM --parameter-overrides VercelTeam=<team> VercelProject=<project> GeminiSecret=<secret-name> ExistingVercelOidcProviderArn=<arn>`. The secret must have a `GEMINI_API_KEY` field. Only the embedding function receives that field. Omit the provider ARN when creating a provider. Use the deployment profile and ap-south-1.

## Local testing

From `apps/web`, run `npm ci`, `npm test` and `npm run dev`. Run `OMNI_BASE_URL=http://127.0.0.1:3000 omni search` against the local website. The release index works without AWS. To test publishing, run `scripts/store-e2e.sh` from the repository root. It starts an isolated loopback server, creates a temporary store, and exercises the real CLI with simulated identities. Never expose `OMNI_STORE_DIR` development mode to a network. It accepts synthetic identities and is disabled on Vercel.
