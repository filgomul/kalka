## Shape

```
browser ──► Cloudflare Access, Worker-level ("Protect this Worker"), e-mail code, allow-list
              │
              ▼
            Worker kalka-<env> ── static assets (dist/, built with --mode api)
              │                ── /api/* (run_worker_first), identity from the Access token
              ▼
            D1 kalka-<env> (jurisdiction eu): table files
```

Infrastructure (D1, Access app and policy, login method) is Terraform in `infra/`; the
Worker's code, migrations and seed go out with `wrangler`. Both run from the release
workflow.

## Client: one seam

`src/storage.ts` keeps all parsing, normalising, duplicate marking and broken-file
reporting. Only the raw access moves behind a `Store`:

```ts
export type Store = {
  /** Shown in the header: folder name, "Wersja demo", or the signed-in e-mail. */
  name: string
  /** Creates what must exist before reading (the four folders); folder only. */
  init?(): Promise<void>
  /** Every `*.json` directly in `dir` (`projekty`, `zadania`, `urlopy`, `spotkania`). */
  list(dir: string): Promise<{ file: string; text: string }[]>
  /** Text of `path` (`kalka.json` or `<dir>/<file>`), or null when missing. */
  read(path: string): Promise<string | null>
  /** Writes `text`; ConflictError unless the stored `updatedAt` is `expected` ('' = missing or none). */
  write(path: string, text: string, expected: string): Promise<void>
  /** Removes `path`; ConflictError when its `updatedAt` is not `expected` or it is gone. */
  remove(path: string, expected: string): Promise<void>
}
```

- `folderStore(dir: FileSystemDirectoryHandle)`: today's code moved as is (folders created
  in `init`, check-then-write, `'unreadable'` for a broken file). Used by the folder
  version, the demo and the tests.
- `apiStore()`: `fetch` to relative `api/...` URLs, `redirect: 'manual'`, header
  `X-Requested-With: XMLHttpRequest` (Access then answers 401 on an expired session
  instead of redirecting). 409 is `ConflictError`; 401, 403, an opaque redirect or a
  network `TypeError` is `SessionExpiredError`; anything else an `Error` with the status.
- Exports keep their names and take a `Store` (`openFolder(store)`, `readProjects(store)`,
  `saveTask(store, ...)`, ...). `Data.dir` becomes `Data.store`.
- `openFolder` writes the default `kalka.json` only through a store with `init` (the
  folder). On the server a missing `kalka.json` reads as no architects; the seed writes it.
- `checkedWrite` keeps computing the new `updatedAt` on the client and passes the loaded
  one as `expected`; the store does the check.
- Session expired while a form is open: the form stays as it is and shows the message
  with a link "Zaloguj się w nowej karcie" (opens the app in a new tab, where Access asks
  for a code); after signing in there, "Zapisz" in the old tab works again. Nothing typed
  is lost. On start-up the same message shows with "Odśwież stronę".

Version chosen at build time: `vite build --mode api` (server) or `vite build` (folder,
GitHub Pages). `base: './'` serves both from any path. `?demo` stays in memory in both.

## API (Worker)

All under `/api/`. Identity: `await ctx.access?.getIdentity()` when present, else Access's
signed token (`Cf-Access-Jwt-Assertion` header or `CF_Authorization` cookie) checked with
WebCrypto against the team's public keys, issuer `ACCESS_TEAM`, audience `ACCESS_AUD`
(Terraform output `access_aud`) and expiry. Cloudflare does not pass `ctx.access` to a
Worker with static assets, so on `acc`/`prod` the token is what counts. No identity or no
e-mail: 401, nothing read. Responses carry `Cache-Control: no-store`; no CORS headers, no `OPTIONS`.

| Method and path | Result |
| --- | --- |
| `GET /api/me` | `{ email, env }` (`env` = `acc` / `prod` / `local`) |
| `GET /api/files/<dir>/` | `[{ file, text }]`, live rows of that dir, any order |
| `GET /api/files/<path>` | the text, `content-type: application/json`; 404 when missing or deleted |
| `PUT /api/files/<path>` | body = text; header `x-kalka-expected`; 204, 409 on conflict, 400 when not a JSON object or over 1 MB (counted while reading) |
| `DELETE /api/files/<path>` | header `x-kalka-expected`; 204, 409 when changed or gone |

`<path>` matches `kalka.json` or `(projekty|zadania|urlopy|spotkania)/[A-Za-z0-9._-]+\.json`;
anything else is 404. `<dir>` is one of the four folders. Listing uses a range on `path`
(`path >= 'projekty/' AND path < 'projekty0'`), not `LIKE`.

Table (`migrations/0001_files.sql`):

```sql
CREATE TABLE files (
  path TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT '',   -- the body's updatedAt, '' when it has none
  deleted_at TEXT                        -- set by DELETE, row kept
);
```

Conflicts are detected with `RETURNING path` (no row back means 409):

- Write, `expected` = '': `INSERT ... ON CONFLICT(path) DO UPDATE SET body, updated_at,
  deleted_at = NULL WHERE files.deleted_at IS NOT NULL OR files.updated_at = ''`. Same as
  the folder: a record without `updatedAt` (older files) can be saved; a live record with
  one cannot be overwritten blind.
- Write, `expected` set: `UPDATE ... WHERE path = ? AND updated_at = ? AND deleted_at IS
  NULL`.
- Delete: `UPDATE files SET deleted_at = ? WHERE path = ? AND updated_at = ? AND
  deleted_at IS NULL`.

Local `wrangler dev`: `access.dev` in the top-level config simulates a signed-in identity
(Cloudflare's documented way); it has no effect on deployed Workers.

Static files are served by Workers static assets without running the Worker; they hold no
data, and Access protects the whole Worker. Observability (request logs) stays off; bodies
are never logged.

## Infrastructure as code (`infra/`)

Terraform, `cloudflare/cloudflare` provider v5. Managed: the D1 database per environment
(jurisdiction `eu`), the Worker-level Access application and its Allow policy per
environment, the account's one-time PIN login method. Not managed: the Worker script
itself (wrangler deploys code and assets), the Zero Trust organisation and `workers.dev`
subdomain (one-time dashboard steps), the state bucket (bootstrap).

- State in an R2 bucket with jurisdiction `eu`, through the `s3` backend with lock file.
  One state key per root: `account`, `acc`, `prod`. State holds the allow-list e-mails, so
  the bucket stays private.
- Roots: `infra/account/` (the login method) and `infra/env/` (one environment; `var.env`
  and the backend key chosen at `init`).
- The allow-list is a variable (`allowed_emails`), filled from a GitHub environment secret
  (`TF_VAR_allowed_emails`, a JSON list). E-mails never enter the repo. Only explicit
  e-mails, never an "email domain" or "everyone" rule.
- The D1 id is a Terraform output; it is copied once into `wrangler.jsonc` (ids are not
  secret). Changing it later means a new database, so `prevent_destroy` guards the D1
  resource.
- Order on a release: `terraform apply` (account, then env) → D1 migrations →
  `wrangler deploy` → seed (`acc` only) → smoke check. The very first run needs the Worker
  to exist before its Access app: bootstrap does `apply -var protect_worker=false` (D1 only), `wrangler deploy`,
  then a full `apply`. Until that full apply the Worker answers 401 to every API call (no
  identity), so nothing leaks in between. After `apply` the release fails if `ACCESS_AUD` in
  `wrangler.jsonc` differs from the Terraform output `access_aud` (a recreated Access app).

## Environments

`wrangler.jsonc`: top level is `local` (`name: kalka-local`, `workers_dev: false`, so a
bare `wrangler deploy` publishes nothing reachable), `env.acc` and `env.prod`, each with
its own Worker name, D1 binding `DB` (database id), `vars.ENV`, `workers_dev: true`,
`preview_urls: false`. Account id comes from `CLOUDFLARE_ACCOUNT_ID`, not the file.

## Release (`.github/workflows/deploy.yml`)

- `pull_request` and `push` to `main`: install, `pnpm test`, `pnpm build`,
  `pnpm build:api`, `terraform fmt -check` and `terraform validate` (no backend, no
  secrets).
- `push` to `main`, job `acc` (GitHub environment `acc`, `concurrency: acc`, no cancel):
  `pnpm build:api`, upload `dist`, release order above, re-seed from demo data.
- Job `prod` needs `acc`, GitHub environment `prod` (required reviewer: the engineer,
  self-review allowed; `concurrency: prod`, no cancel): same SHA, downloads the same
  `dist`, release order above without the seed. Approve only the newest waiting run.
- Secrets per GitHub environment: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, R2 state
  keys, `TF_VAR_allowed_emails`. Environments accept deployments from `main` only. No
  `pull_request_target`. Third-party actions pinned by commit SHA. Nothing from the
  database or the Terraform plan's sensitive values is printed.
- Smoke check after each deploy: `curl` to `/api/files/projekty/` without a session must
  not return data.
- `pages.yml` keeps deploying the folder version until the cut-over change.

## Seed (`scripts/seed.ts`)

`node scripts/seed.ts --demo --replace` or `node scripts/seed.ts <folder>` writes SQL to a
file given with `--out` (wrangler's `d1 execute --file` takes a file, not stdin):

- `--demo`: `demoTree(today)` from `src/demo.ts`. `--replace` (allowed only with `--demo`)
  starts with `DELETE FROM files;`.
- A folder: read from disk, `INSERT OR IGNORE` only, so a second run never overwrites
  later edits or revives deleted records.
- Fails before writing anything on a file name outside `[A-Za-z0-9._-]+\.json` or a file
  that is not JSON. Summary (counts per folder) to stderr.

## Ceilings (ponytail)

- Shared login and no per-person rights until the accounts change.
- One Cloudflare token reaches both environments: the approval gate protects the release
  workflow, not prod data from someone holding the token.
- Any Access app covering the Worker authenticates its requests: never add account-wide
  "all Workers" policies.
- `terraform apply -auto-approve` with no plan shown before the `prod` approval: approving
  `prod` approves the same commit that already applied to `acc`, including the account-wide
  root (the login method), which `acc` applies first.
- Time Travel lives in the same Cloudflare account as the data.
- `acc` is wiped on every release; QA data lasts until the next merge.
- Whole collections are fetched on every load; fine for hundreds of records.
- Client clocks write `updatedAt`; only equality matters for the conflict check.
- D1 stores the data in the EU; the Worker runs wherever the visitor is nearest.
