## Why

The data lives as JSON files in a synced folder. Anyone with the folder reads every
investor's contact details and can delete or hand-edit any file, and the conflict check is
read-then-write. The studio wants sign-in and a store only the app writes to, on free
plans, with the data in the EU.

## What Changes

- A **server version** of Kalka: the same app served by a Cloudflare Worker, behind
  Cloudflare Access, keeping its data in a D1 database (jurisdiction `eu`) through a small
  JSON API. No folder picker, no permission prompts, works in any current browser.
- **Sign-in** is Cloudflare Access with one-time codes sent by e-mail, for an allow-list of
  addresses kept in Cloudflare (never in the repo). Everyone signed in sees and edits
  everything, as with the folder today.
- **Two environments**: `acc` (staging, made-up data from the demo, re-seeded on every
  release) and `prod` (real data, later). A merge to `main` releases `acc`; `prod` is
  released by approving the waiting job in GitHub.
- **Saves are checked atomically** on the server: a save or delete whose record changed
  since it was read is refused, as today, but without the read-then-write gap.
- **Deletes are soft** on the server: a deleted record disappears from the app but stays in
  the database.
- The header shows the signed-in e-mail and "Wyloguj"; `acc` shows a banner saying the data
  is made up.
- The **folder version stays** on GitHub Pages, unchanged, until the studio's data moves to
  `prod` (a later change). Dropping it now would leave the studio without its tool.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `storage`: ADDED requirements for the server version (sign-in, reading, saving with the
  conflict check, deleting, session expiry, environment banner). The folder requirements
  stay, scoped to the folder version.

## Impact

- Specs: `storage` (ADDED)
- Code: `src/storage.ts` (folder access behind a small `Store`: `folderStore`, `apiStore`),
  `src/main.tsx` (server mode), views (`data.dir` becomes `data.store`), `src/demo.ts`
  (`demoTree`), `src/pl.ts`, `vite.config.ts` (`base: './'`, `--mode api`)
- New: `worker/` (Worker: API, identity from Worker-level Access, D1), `migrations/` (D1
  schema), `infra/` (Terraform: D1, Access app and policy, login method; state in R2),
  `scripts/seed.ts` (SQL from demo data or a folder), `wrangler.jsonc`,
  `.github/workflows/deploy.yml`
- Dependencies: `wrangler` (dev: deploy, D1, local server). Terraform in CI and locally,
  not an npm package.
- Docs: `AGENTS.md`, `README.md`, `CONTRIBUTING.md` (two versions, environments, release flow)
- Cost: 0 (Workers, D1, Access free plans)

## Decisions

Settled with the engineer on 2026-12-13:

1. Cloudflare Workers + D1 + Access, free plans; backups are D1 Time Travel (7 days).
2. Sign-in by e-mail code; first allow-list entry is the engineer only. Accounts, roles,
   invites from the app: later changes.
3. As-is port: no per-person rights.
4. `workers.dev` addresses; the studio domain later, optional.
5. Soft delete only; erasure on request by hand.
6. `acc` on merge to `main`, `prod` after approval by the engineer.
7. GitHub Pages is dropped, at the cut-over to `prod` (not in this change; see above).

Assumed (defaults, to confirm in review):

8. Records keep their file names (`projekty/<id>.json`) as keys on the server, so links
   like `#/projekt/<file>` and the import from a folder need no mapping.
9. The server stores each record's JSON as sent; reading, normalising and reporting broken
   records stays in the app, shared by both versions.
10. Access session length: Cloudflare's default (24 hours).
11. Infrastructure as Terraform in `infra/`, applied by the release workflow (asked by
    the engineer on 2026-12-13); state in an R2 bucket in the EU.
12. Identity from Worker-level Access: `ctx.access` when Cloudflare passes it, else the
    Access token verified with WebCrypto (it is not passed to a Worker with static assets).
    No JWT library.
