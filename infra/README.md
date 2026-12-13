# Infrastructure

Terraform for the server version (change 022). Managed here: the one-time PIN login method
(`account/`), and per environment (`env/`, `acc` and `prod`) the D1 database and the Access
app with its Allow policy. Not managed: the Worker (wrangler deploys it), the Zero Trust
organisation and the `workers.dev` subdomain (one-time dashboard steps), the state bucket.

State lives in a private R2 bucket (`kalka-tfstate`, EU), one key per root: `account.tfstate`,
`acc.tfstate`, `prod.tfstate`. The state holds the allow-list e-mails. The account id and the
e-mails never go in the repo.

## Variables and credentials

- `CLOUDFLARE_API_TOKEN`: token for the provider. Needs D1, Workers Scripts, Access (apps,
  policies, identity providers) and R2 permissions; check the plan output if one is missing.
- `TF_VAR_account_id`: Cloudflare account id.
- `TF_VAR_allowed_emails`: JSON list, e.g. `["someone@example.com"]`. Explicit addresses only.
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`: R2 S3 credentials for the state. Derive them
  from the API token: key id = the token's id, secret = `sha256` of the token value
  (`printf %s "$CLOUDFLARE_API_TOKEN" | sha256sum`).
- `-var env=acc|prod` for `env/`.

## Bootstrap (once per environment)

```bash
# 1. State bucket (once)
pnpm exec wrangler r2 bucket create kalka-tfstate --jurisdiction eu

# 2. Init with a partial backend: bucket, key and endpoint are passed, not stored
init() { # <root> <state key>
  terraform -chdir="$1" init -reconfigure \
    -backend-config="bucket=kalka-tfstate" -backend-config="key=$2" \
    -backend-config="endpoints={s3=\"https://$TF_VAR_account_id.eu.r2.cloudflarestorage.com\"}"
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

## Notes

- `prevent_destroy` guards the D1 database. Changing its id means a new, empty database.
- The Access app needs the Worker's immutable id (its `tag`), found by script name through the
  `cloudflare_workers_scripts` data source, so the Worker must exist before the full apply.
- Never add an account-wide "all Workers" Access policy.
