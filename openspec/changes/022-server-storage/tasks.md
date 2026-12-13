# Tasks

## 1. Client seam

- [x] 1.1 `src/storage.ts`: `Store`, `folderStore`, `apiStore`, `SessionExpiredError`; exports take a `Store`; default `kalka.json` written only through a store with `init`. `src/storage.test.ts` wraps `memoryFolder` in `folderStore`; all current tests green. New tests with a fake `fetch`: a save sends `x-kalka-expected` and `X-Requested-With`, 409 is `ConflictError`, 401 / 403 / opaque redirect / `TypeError` are `SessionExpiredError`, 404 on `read` is null, a missing `kalka.json` on the API reads as no architects and writes nothing. Verify: `pnpm test`
- [x] 1.2 `src/demo.ts`: `demoTree(today)`, used by `demoFolder`. Verify: demo tests green
- [x] 1.3 `src/main.tsx` and views: `data.store`; with `import.meta.env.MODE === 'api'` open `apiStore()` straight away (no picker, no browser check), header shows the e-mail from `api/me` and "Wyloguj" (`/cdn-cgi/access/logout`), `acc` banner, session-expired handling (form kept, "Zaloguj się w nowej karcie"; at start-up "Odśwież stronę"). Strings in `src/pl.ts`. `vite.config.ts`: `base: './'`. Verify: `pnpm build` and `pnpm build:api` green, `?demo` in `pnpm dev` works

## 2. Worker

- [x] 2.1 `migrations/0001_files.sql`, `wrangler.jsonc` (top level `kalka-local` with `workers_dev: false` and `access.dev`; `env.acc`, `env.prod`; assets from `dist`, `run_worker_first: ["/api/*"]`, `preview_urls: false`, observability off). `.gitignore` has `.wrangler/` and `.dev.vars`. Verify: `wrangler d1 migrations apply DB --local` runs
- [x] 2.2 `worker/index.ts`: routes, path check, conditional SQL with `RETURNING`, soft delete, identity from `ctx.access` or the verified Access token, `no-store`, body size counted while reading. `worker/index.test.ts` against `node:sqlite` behind a minimal D1 fake: "storage: Two saves at once", "storage: Delete" (row kept, not listed), "storage: API without sign-in" (no `ctx.access`, no e-mail), save of a live record without `updatedAt` with expected '', blind overwrite of a live record refused, re-create after delete, path outside the list 404, non-JSON body 400, over 1 MB 400. Worker and seed type-checked (own tsconfig or include). Verify: `pnpm test`, type check green

## 3. Seed, infrastructure and release

- [x] 3.1 `scripts/seed.ts` (`--demo [--replace]` or a folder, `--out <file>`); folder mode `INSERT OR IGNORE` only; fails on bad file names or non-JSON before writing. Test: demo output loaded into `node:sqlite` with the migration gives one live row per demo file; a bad file name fails. Verify: `pnpm test`
- [x] 3.2 `infra/account/` and `infra/env/`: provider, R2 `s3` backend (key per root), D1 with `prevent_destroy`, Worker-level Access app with an Allow policy from `var.allowed_emails`, one-time PIN login method; outputs D1 id. Verify: `terraform fmt -check`, `terraform init -backend=false && terraform validate` in both
- [x] 3.3 `.github/workflows/deploy.yml` (checks on PR and `main`; `acc` on `main`; `prod` after approval, same SHA and `dist`; smoke check), actions pinned by SHA. Verify: careful read; first real run after merge
- [ ] 3.4 GitHub environments `acc` and `prod` (deployments from `main` only; `prod` with the engineer as required reviewer) and their secrets (`acc` set; `prod` at the cut-over). Verify: `gh api repos/{owner}/{repo}/environments`

## 4. Bootstrap (acc now, prod at cut-over)

- [x] 4.1 R2 state bucket (jurisdiction eu); `infra/account` applied; `infra/env` for `acc` applied with D1 only, id into `wrangler.jsonc`
- [x] 4.2 Migrations, `wrangler deploy --env acc`, full `infra/env` apply for `acc` (Access with the engineer's e-mail only), seed from demo
- [ ] 4.3 Check from outside: the address without sign-in shows only the Access page; `curl` to `/api/files/projekty/` gets no data; an address not on the list gets no code

## 5. Docs

- [x] 5.1 `AGENTS.md`, `README.md`, `CONTRIBUTING.md`: two versions, environments, `infra/`, release by approval, QA on `acc`, `openspec/specs/` on `main` describes `acc`; `docs/backend-research.md` matches the single `files` table

## 6. Verify

- [ ] 6.1 `pnpm test`, `pnpm build`, `pnpm build:api`, `openspec validate --all --strict` green
- [ ] 6.2 Verify in the running dev environment: `pnpm dev` with `?demo` (folder version unchanged); `wrangler dev` with a local D1 seeded from demo (server version: edit, delete, conflict from a second tab)
- [x] 6.3 The engineer signs in to `acc` with an e-mail code and sees the demo data
