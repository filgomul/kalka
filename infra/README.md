# Infrastructure

Terraform for the server version (change 022). Managed here: the one-time PIN login method
and the Zero Trust organisation's settings (`account/`), and per environment (`env/`, `acc`
and `prod`) the D1 database and the Access app with its Allow policy. Not managed: the Worker
(wrangler deploys it), creating the Zero Trust organisation and the `workers.dev` subdomain
(one-time dashboard steps, before the first apply), the state bucket.

State lives in a private R2 bucket (`kalka-tfstate`, EU), one key per root: `account.tfstate`,
`acc.tfstate`, `prod.tfstate`. The state holds the allow-list e-mails. The account id and the
e-mails never go in the repo.

## Variables and credentials

All from environment variables, the names Terraform and its backend read themselves; locally
they live in the repo's `.env` (gitignored, template in `.env.example`).

- `CLOUDFLARE_API_TOKEN`: token for the provider. Needs D1, Workers Scripts, Access (apps,
  policies, organisation, identity providers) and R2 permissions; check the plan output if one
  is missing.
- `TF_VAR_account_id`: Cloudflare account id.
- `TF_VAR_allowed_emails`: JSON list, e.g. `'["someone@example.com"]'` (single quotes in
  `.env`). Explicit addresses only. Keep it equal to the GitHub secret `TF_ALLOWED_EMAILS` of
  the env you apply: every release applies that one.
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`: R2 S3 credentials for the state. Either an R2
  API token (R2 > Manage API tokens, Object Read & Write on `kalka-tfstate`), or derived from
  the API token: key id = the token's id, secret = `sha256` of the token value
  (`printf %s "$CLOUDFLARE_API_TOKEN" | sha256sum`).
- `AWS_ENDPOINT_URL_S3`: `https://<account id>.eu.r2.cloudflarestorage.com`, the state
  bucket's S3 endpoint. Keep the `.eu`: the bucket is in the EU jurisdiction, and the plain
  endpoint answers 403.
- `-var env=acc|prod` for `env/`.

## Local runs

From the repo root, in Git Bash. `init` again whenever you switch env: the state key is what
keeps `acc` and `prod` apart. Values loaded stay in that shell; after editing `.env`, load it
again (a key removed from `.env` stays set until the shell is closed).

```bash
set -a; . ./.env; set +a
terraform -chdir=infra/env init -reconfigure -backend-config=bucket=kalka-tfstate -backend-config=key=prod.tfstate
terraform -chdir=infra/env plan -var env=prod
terraform -chdir=infra/env apply -var env=prod
```

## Bootstrap (once per environment)

```bash
# 1. State bucket (once)
pnpm exec wrangler r2 bucket create kalka-tfstate --jurisdiction eu

# 2. Init with a partial backend: bucket and key are passed, the endpoint comes from
#    AWS_ENDPOINT_URL_S3; none of it is stored in the repo
set -a; . ./.env; set +a
init() { # <root> <state key>
  terraform -chdir="$1" init -reconfigure -backend-config="bucket=kalka-tfstate" -backend-config="key=$2"
}
init infra/account account.tfstate && terraform -chdir=infra/account apply
init infra/env acc.tfstate          # prod.tfstate for prod

# 3. Database only (the Access app needs the Worker, which does not exist yet)
terraform -chdir=infra/env apply -var env=acc -var protect_worker=false
terraform -chdir=infra/env output d1_id   # put into wrangler.jsonc, env.acc.d1_databases[0].database_id

# 4. Worker, then Access
pnpm build:api
pnpm exec wrangler d1 migrations apply DB --env acc --remote
pnpm exec wrangler deploy --env acc
terraform -chdir=infra/env apply -var env=acc
terraform -chdir=infra/env output access_aud   # into wrangler.jsonc, env.acc.vars.ACCESS_AUD; redeploy
```

Until the last step the Worker answers 401 to every API call. Then set the GitHub environment
secrets, `APP_URL` included (see below).

## Releases

`.github/workflows/deploy.yml` runs the same `apply` on every merge to `main` (and stops if
`ACCESS_AUD` in `wrangler.jsonc` no longer matches the output `access_aud`): `acc` first,
then `prod` after approval. Order: `terraform apply` (account, then env) -> D1 migrations ->
`wrangler deploy` -> seed (`acc` only) -> smoke check. Nothing here is run by hand after
bootstrap.

GitHub environment `acc` and `prod`, each with:

- secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
  `R2_SECRET_ACCESS_KEY`, `TF_ALLOWED_EMAILS` (JSON list);
- secret `APP_URL`: the Worker's address, no trailing path. A secret, not a variable, so the
  public Actions logs mask it.

## Sign-in length

A sign-in lasts 7 days. `session_duration` is set twice, keep both the same: per app in
`env/main.tf`, and the organisation's global session in `account/main.tf`.

## Removing someone

1. Take the address out of `TF_ALLOWED_EMAILS` (both GitHub environments) and release.
2. Revoke the person's session, which may otherwise last up to 7 more days: in the
   dashboard (Zero Trust > Users > select > Revoke), or
   `cf zero-trust access users revoke --email <address>`.

A lost or stolen computer needs step 2 only.

## Notes

- `prevent_destroy` guards the D1 database. Changing its id means a new, empty database.
- The Access app needs the Worker's immutable id (its `tag`), found by script name through the
  `cloudflare_workers_scripts` data source, so the Worker must exist before the full apply.
- Never add an account-wide "all Workers" Access policy.
