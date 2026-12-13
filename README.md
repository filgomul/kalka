# Kalka

[![Pages](https://github.com/filgomul/kalka/actions/workflows/pages.yml/badge.svg)](https://github.com/filgomul/kalka/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Planner for an architectural studio: one record per building project with its
milestones (permit dates and the like), lead architect and the scope handed to branch
engineers. Replaces an Excel sheet. Polish UI.

**Live (folder version):** <https://filgomul.github.io/kalka/> - **Try it without data:** <https://filgomul.github.io/kalka/?demo>

## Features

- **Projects:** list with filter, search and sort; create and edit form; status, type
  and per-project milestones seeded from a template (building project, interior, other).
- **Calendar:** month grid, range overview and a per-project schedule ("Harmonogram"),
  plus a list of upcoming and recently passed milestones.
- **Tasks:** a board per project and a tab with everyone's tasks (to do, doing, in
  review, done), assignees, reviewers, urgent flag, done tasks grouped by week.
- **Meetings and leaves:** in the calendar and in their own tabs.
- **Demo mode:** `?demo` opens made-up data in memory; the real data is never touched.

## Prerequisites

- Node 24+
- `pnpm`
- Chrome or Edge for the folder version (the File System Access API is not available in
  Safari or Firefox; only the demo works there)
- For the server version locally: `wrangler` (a dev dependency, installed by `pnpm install`)

## Install and start

```bash
git clone https://github.com/filgomul/kalka.git
cd kalka
pnpm install --ignore-scripts
pnpm dev
```

Open <http://localhost:5173/?demo> for made-up data, or <http://localhost:5173/> and pick
a data folder.

Other commands:

```bash
pnpm test        # node --test
pnpm build       # type-check + folder version into dist/
pnpm build:api   # type-check + server version into dist/
```

The server version runs locally with `pnpm build:api`, then `wrangler dev` against a local
database; the steps are in [AGENTS.md](AGENTS.md).

## How it works

One code base, two versions. The **folder version** has no server and no accounts: static
HTML/JS on GitHub Pages, with all data as JSON files in a folder synced between the
studio's computers, which the browser opens through the File System Access API. Whoever
has the folder has the data. It must be served over HTTPS or from `localhost`. The
**server version** is a Cloudflare Worker with a D1 database in the EU, behind Cloudflare
Access (sign-in by e-mail code, allow-list kept in Cloudflare); it works in any current
browser. It has two environments: `acc` (made-up data, released on every merge to
`main`) and `prod` (released by approving the waiting job in GitHub). The folder version
stays until the studio's data moves to `prod`. In both, a save never overwrites a record
that someone else changed after it was read.

Built with TypeScript, Vite and Preact; no router, date, calendar or CSS libraries.
Infrastructure is Terraform in `infra/` (see its README).
Specs of what the app does live in `openspec/specs/`.

## Limits

Small production tool, built lean. Not included: per-person accounts and rights (everyone
signed in sees and edits everything), analytics, offline mode, merging of concurrent edits.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Never commit project data (addresses, client or
contractor names); see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
