# AWS part of the plugin store

Last updated: 2026-12-26

What the plugin store needs on AWS, as one CloudFormation template. The website in `apps/web` is the only thing that uses it. No server runs here.

## How it works

`store.yml` creates:

- **A private S3 bucket** with the list of plugins (`store.json`) and the plugin files. It keeps earlier copies of `store.json`, which is the way back after a bad write.
- **A role for the website.** Vercel proves who it is with a short-lived identity (OIDC), so no AWS key is stored anywhere. Only this one Vercel project, in production, may use it.
- **A search function** (`search/index.py`, a Lambda) with a small DynamoDB table.

When someone searches, the website sends the function the public plugin descriptions and a general topic, never the person's own words. The function turns them into numbers with a Gemini model, remembers the result in the table, and returns how well each plugin fits. It makes at most 512 model calls a day. If it fails, the website still searches by text.

## Deploy

The commands are in [docs/plugin-store.md](../docs/plugin-store.md#release-and-deployment). GitHub does not deploy this: a person does, after review.

There is no automatic test for this folder. `./scripts/store-e2e.sh` tests the store without AWS.

## Settings

The template's parameters name the Vercel team and project, the secret that holds the Gemini key, and an existing Vercel identity provider if the AWS account already has one.

## Things that surprise people

- An AWS account can have only one identity provider per Vercel team. If another stack made it, deleting that stack also cuts this store off.
- Deleting the stack keeps the bucket. That is on purpose: it holds everyone's published plugins.
