# Cloudflare Deployment Guide

This repository can run on Cloudflare Workers with D1. It is not a static-only Pages app.

## 1. Cloudflare prerequisites

Use the Cloudflare account in the dashboard URL you provided.

Create a D1 database:

```bash
npx wrangler d1 create mssd_mtl_prod
```

Copy the returned `database_id` into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "mssd_mtl_prod"
database_id = "..."
```

## 2. Apply D1 migrations

For a **new, empty** database only, check the target database name in package.json, install dependencies and run all migrations in order.

    npm ci
    npm run d1:migrate:remote

For existing installations at 0004 or later, the deployment workflow applies missing additive upgrades through 0011. It checks each 0007 and 0008 column independently, creates missing operational indexes and verifies all required tables and columns with zero-row queries. Failed inspection or verification stops deployment. No migration is triggered by a pull request.

To rehearse using an initialized local D1 database, run the following command.

    node scripts/upgrade-d1.mjs --local

The production workflow uses the same script with `--remote` after `npm run check` passes. The database name is `mssd_mtl_prod`. Confirm the target and backup before a manual production upgrade.

Before releasing, follow the [private data migration guide](docs/PRIVATE_DATA.md). The one-time V2.0 cutover carries forward missing resources from the outgoing production tree. Later deployments only ensure the table exists. Merging to main triggers a production deployment.

## 3. Configure secrets and variables

In Cloudflare dashboard, set Worker variables/secrets:

- `MSSD_EDUCATION_MANAGER_EMAIL` is an optional Worker secret for the Education solution manager's corporate address. Without it, the server matches the nominated mailbox against the existing administrator configuration or approved internal accounts. If no address matches, the sender must enter one in the dispatch form. Never grant an administrator role to configure dispatch.
- `MSSD_ADMIN_EMAILS` as a Worker secret with the approved administrator addresses. Verify the existing setting before upgrading. The deployment preserves dashboard variables.
- `MSSD_SITE_URL`
- `RESEND_API_KEY` as a secret
- `RESEND_FROM_EMAIL`
- `RESEND_REPLY_TO`
- `TWILIO_ACCOUNT_SID` if SMS is enabled
- `TWILIO_AUTH_TOKEN` as a secret if SMS is enabled
- `TWILIO_FROM_NUMBER` or `TWILIO_MESSAGING_SERVICE_SID` if SMS is enabled

## 4. Deploy manually

```bash
npm ci
npm run deploy:cloudflare
```

## 5. Deploy from GitHub

Cloudflare Dashboard:

1. Workers & Pages
2. Create
3. Import a repository
4. Select `<your-github-org>/<your-repo>`
5. Build command: `npm ci && npm run build`
6. Deploy command: `npx wrangler deploy --config wrangler.toml`

The Worker uses the `DB` D1 binding and the `ASSETS` static asset binding.

## 6. Login and access control

This code supports OpenAI Sites headers and Cloudflare Access email headers:

- `oai-authenticated-user-email`
- `cf-access-authenticated-user-email`

For production, put the Worker behind Cloudflare Access and allow only approved emails or domains. Without Access, unauthenticated users will be redirected to the legacy sign-in path.
