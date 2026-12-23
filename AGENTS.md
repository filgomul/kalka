# Kalka

Planner for an architectural studio: one record per building project with its milestones
(permit dates and the like), lead architect and the scope handed to branch engineers. It
replaces an Excel sheet. Used by the studio owner and a few employees. Polish UI.

## How it fits together

- **storage**: one code base, two versions behind a small `Store` seam in `src/storage.ts`
  (parsing and normalising stay shared). The **folder version** (`folderStore`, built with
  `pnpm build`) opens the shared data folder (synced to every PC by a file-sync client)
  through the File System Access API: no server, no accounts, whoever has the folder has
  the data. The **server version** (`apiStore`, built with `pnpm build:api`, `--mode api`)
  is a Cloudflare Worker with a D1 database in the EU behind Worker-level Cloudflare Access
  (e-mail codes, allow-list kept in Cloudflare); the Worker keeps the records in relational
  tables (`migrations/`: architects, projects, milestones, tasks, meetings, leaves, every link
  a foreign key, architects by stable id) behind the same file-style paths and JSON, mapping
  architect names to ids and back; it refuses a record the app could not read back,
  soft-deletes, and refuses a stale save atomically. `kalka.json` is read-only there.
  Both use one record per project in `projekty/`, per task in `zadania/`, per leave in
  `urlopy/`, per meeting in `spotkania/`, settings in `kalka.json`. Reading the
  remembered folder (at startup or after "Otwórz folder Kalka") gives up after 5 s
  (`LOAD_TIMEOUT_MS`), as a stuck sync client never answers, and offers picking the folder
  again. The server version has no picker; an expired session keeps an open form and offers
  signing in again in a new tab. The folder version stays until the studio's data moves to
  `prod`.
- **settings**: `kalka.json` lists the architects, each a name or
  `{ "name", "initials", "color" }` (hex); initials and colour fill the task card and
  meeting circles; the colour also marks the architect's leaves and meetings.
- **projects**: list (on `#/projekty`), filter (lead architect, status, type), search,
  sort by any column, create/edit form. The form has a folded "Dane projektu" section
  (investor, contact, plot, office contacts) that holds real people's data, so it lives
  only in the project files. The calendar is the start view and the first tab.
- **tasks**: a board on a saved project's page ("Do zrobienia", "W trakcie",
  "Do weryfikacji", "Wykonane"), cards dragged between and within columns. Each task change is written at
  once to its own file, apart from the project form's "Zapisz" / "Anuluj". The "Zadania"
  tab shows all tasks in the same columns, filtered by assignee (or "nieprzypisane";
  "Do weryfikacji" goes by assignee or reviewer), project status and having a project, ordered by due date ("Do zrobienia" switches to
  groups by day, the choice remembered per browser), with a "wykonane" checkbox,
  done tasks grouped by week (this and last week open, older weeks folded) and the
  week's tenement on the right. It also adds tasks; a task may have no project (then it
  shows only in that tab).
- **calendar**: three modes, "Miesiąc" (month grid), "Przegląd" (blocks of a month range)
  and "Harmonogram" (one row per project over the same range: a bar from its first to
  its last date, circles for days, rounded bands for months), plus the "Terminy" list of
  upcoming and recently passed milestones. Filters: lead architect, status, and
  "Projekty", a multi-select among the projects passing those two (all by default).
  Meetings show as chips before the milestones of their day and among them in the
  overview, narrowed by the architect and project filters. Leaves show as bars in the
  month grid and at the top of overview blocks, for every architect whatever the
  filters; "Pokaż" is a multi-select of milestones, meetings and leaves (not in
  Harmonogram, which shows milestones only).
- **meetings**: a meeting belongs to a project or to none. A saved project's page has a
  "Spotkania" section (cards or list) after "Zadania"; the "Spotkania" tab lists every
  meeting, filtered by architect and by having a project. Clicking a meeting anywhere,
  the calendar included, opens one dialog. Each meeting change is written at once to its
  own file.
- **leaves**: the "Urlopy" tab lists architects' leaves (current and upcoming, then past)
  and adds, edits and deletes them; clicking a leave in the calendar opens the same
  dialog. Each leave change is written at once to its own file.
- **demo**: `?demo` before the hash (or the "Wersja demo" link on the start screen)
  opens made-up data in memory instead of the real data, which is never touched, in both
  versions; changes live until reload. The data is built in `src/demo.ts` from today's
  date; a new feature worth showing adds its data there.
- A project's milestones are an ordered list (`timeline`) seeded from a template
  ("projekt budowlany", "projekt wnętrz", "inny") when the project is created; the
  project keeps the template's id as its type, which can be changed later without
  touching the milestones. Each milestone has a style (name, short label,
  colour) from the built-in list in `src/model.ts`, and can be added, edited (only
  added ones), deleted and reordered per project. Each has day (`YYYY-MM-DD`) or month
  (`YYYY-MM`) precision, is planned or confirmed, and separately done or not. The
  calendar shows only milestones that have a date. Older project files (seven fixed
  milestones) are converted when read. Milestone changes of a saved project are written
  to its file at once (only the milestones), apart from the project form's "Zapisz" /
  "Anuluj", like tasks.
- A save never overwrites a project file that someone else changed after it was read.

Each area has a living spec in `openspec/specs/<area>/spec.md` once a change has touched it.

## Domain terms

| Polish (UI) | Key | Meaning |
| --- | --- | --- |
| l.p. | `lp` | Running number carried over from the old sheet |
| arch. prowadzący | `leadArchitect` | Architect responsible for the project; picked from `architects` in `kalka.json` |
| data rozpoczęcia | `rozpoczecie` | Project start |
| wydanie koncepcji | `koncepcja` | Concept design handed to the client |
| akceptacja koncepcji | `akceptacja` | Client accepted the concept design |
| PB do urzędu | `pbDoUrzedu` | Building-permit design (projekt budowlany) filed with the office |
| uzupełnienie do urzędu | `uzupelnienie` | Supplement requested by the office filed |
| uzyskanie pozwolenia | `pozwolenie` | Building permit granted |
| termin branżystów | `branzysci` | Estimated completion of branch (engineering) designs |
| wydanie projektu | `wydanieProjektu` | Final design handed over (both templates) |
| układy funkcjonalne / akceptacja układów | `uklady` / `akceptacjaUkladow` | Interior layouts handed to the client / accepted |
| pierwsze wizualizacje / akceptacja wizualizacji | `wizualizacje` / `akceptacjaWizualizacji` | First interior visualisations / accepted |
| nadzór autorski | `nadzor` | Author's supervision, a site visit |
| inny | `inny` | Style for any other milestone (black) |
| szablon | template | Ordered list of styles a new project starts with |
| typ projektu | `type` | `budowlany` / `wnetrza` / `inny`, the template ids; a file without it reads as `inny` |
| styl terminu | style | Name, short label and colour of a milestone; the keys above are style ids |
| terminy | `timeline` | A project's milestones in order, each `{ id, style, title?, date?, done?, confirmed? }` |
| branża konstrukcyjna / sanitarna / elektryczna / drogowa | `konstrukcja` / `sanitarna` / `elektryczna` / `drogowa` | Scope text for that engineering branch; empty means "brak" (none) |
| rzeczoznawca ppoż. / BHP i Sanepid | `ppoz` / `bhpSanepid` | Fire-protection and OHS/sanitary expert involvement |
| inwestor / telefon / e-mail | `investor` / `investorPhone` / `investorEmail` | Client and their contact, free text |
| identyfikator działki | `plot` | Land-registry plot id(s), free text |
| kontakt do urzędu | `officeContact` | Free-text notes on people at the office (permit officer, conservator) |
| status | `aktywny` / `wstrzymany` / `zakończony` | Active, on hold, finished |
| planowane / potwierdzone | `confirmed` | Milestone date is a guess until marked confirmed |
| zrealizowane | `done` | Milestone reached |
| zadanie | task | A job inside a project, file `zadania/<id>.json` with `projectId` (empty without a project); `doneAt` is when it last became done; `urgent: true` marks it "pilne"; `reviewer` and `reviewNote` are empty strings when unset |
| osoba | `assignee` | Architect doing a task; any architect, not only the lead one |
| weryfikuje / uwagi z weryfikacji | `reviewer` / `reviewNote` | Architect who checks a task (any, the assignee too), required in "do weryfikacji" and kept after it; free-text findings, one field across rounds |
| do zrobienia / w trakcie / do weryfikacji / wykonane | `todo` / `doing` / `review` / `done` | Task state, one board column each; "do weryfikacji" waits for a check and is not done yet |
| urlop | leave | An architect's absence, file `urlopy/<id>.json` with `{ id, architect, from, to }` (whole days, both included) |
| spotkanie | meeting | File `spotkania/<id>.json` with `{ id, title, date, start?, end?, architect, projectId?, type, note }`; times `HH:MM` |
| stacjonarne / online / na budowie | `type` | Meeting in person, online or on site (`stacjonarne` / `online` / `budowa`; building icon, "@" mark, hard hat) |
| pokaż | `k` | Calendar multi-select of "Terminy", "Spotkania", "Urlopy", all by default; `k` lists the chosen ones, `nic` none; not in Harmonogram |
| projekty | `p` | Calendar and "Terminy" multi-select of projects; absent for all, once per ticked file, `nic` none |

## Stack and limits

- TypeScript, Vite, Preact. App code in `src/`. No other
  runtime dependency without a stated reason; no router, date, calendar or CSS libraries.
- Server version: Cloudflare Worker (`worker/`, one folder per feature: `projects/`,
  `tasks/`, `meetings/`, `leaves/`, `architects/`, each with its routes, validation, table
  mapping and tests; shared `auth.ts`, `http.ts`, `record.ts`, `sqlite-d1.ts`), D1
  (`migrations/`), Access, all on free plans; `wrangler` is a dev dependency (deploy, D1, local server). Infrastructure is
  Terraform in `infra/` (D1, Access app and policy, login method, Zero Trust settings; state in an EU R2
  bucket), run by CI, not an npm package; see `infra/README.md`. The allow-list e-mails and
  account ids never go in the repo.
- Tests: `node --test` on `*.test.ts` (Node 24 runs TypeScript directly; keep to
  erasable syntax, no enums). Pure logic lives in plain modules so it is testable
  without a browser.
- The folder version runs only in Chrome and Edge (File System Access API) and only
  when served over HTTPS or localhost; browsers reject the API on `file://` pages. Only
  the demo (`?demo`) opens in other browsers. The server version works in any current
  browser.
- Hosting: the folder version on GitHub Pages until the cut-over to `prod`, the server
  version on Cloudflare Workers (`acc` and `prod`). The repo is public, so it must never
  contain project data (addresses, client or contractor names). `*.csv` and `*.xlsx` are
  gitignored.
- Small production tool, built lean. Out of scope for now: per-person accounts and
  rights (everyone signed in sees and edits everything), analytics, offline mode, merging
  concurrent edits.
- Writing: UI strings in Polish, kept in `src/pl.ts`; milestone style and template
  names live in `src/model.ts` as default data. Plain dash instead of em dash in
  every file. No Co-Authored-By lines in commits.

## How to work here

Write specs and tasks by the rules in `openspec/config.yaml`.
The OpenSpec CLI and its `/opsx:*` commands are optional; setup is in `CLAUDE.md`.

1. Read the spec of every area you touch.
2. A behaviour change starts as a change folder, never as code:
   `openspec/changes/<change-id>/` with `proposal.md`, `tasks.md` and delta
   specs under `specs/<area>/spec.md` (`## ADDED / MODIFIED / REMOVED Requirements`).
   Don't edit `openspec/specs/` directly. Stop after the proposal so the
   engineer can review it.
3. Once the engineer approves, work through `tasks.md` in order and tick each
   task off. Spec, code and tests change together, in one branch and one PR.
4. Run the tests, then report what changed and how to verify it. For a quick look
   in the dev server, `http://localhost:5173/?demo` needs no data folder. The server
   version runs locally with `pnpm build:api`, then `wrangler dev` (local D1:
   `wrangler d1 migrations apply DB --local`; seed with
   `node scripts/seed.ts --demo --out <tmp>`, which replaces everything, and
   `wrangler d1 execute DB --local --file <tmp>`).
5. Archive as the last commit of the change's PR (`docs: archive <change-id>`),
   once the engineer has confirmed the behaviour in the running app: fold the
   deltas into `openspec/specs/` and move the folder to
   `openspec/changes/archive/YYYY-MM-DD-<change-id>/`. Merge the PR with a merge
   commit or rebase, not squash, so the change and archive commits stay apart.
   Merging to `main` releases `acc` (staging, made-up data, re-seeded on every release)
   and the Pages folder version. `prod` is released by approving the waiting `prod` job
   in GitHub, after QA on `acc` has passed. So `openspec/specs/` on `main` describes
   `acc`; `prod` follows once approved.

No change folder needed for:

- changes without visible behaviour (refactor, styling, typo);
- bugs where the code doesn't do what the spec says: fix the code and add a test.

## Commands

```bash
pnpm install --ignore-scripts
pnpm dev
pnpm test
pnpm build       # folder version
pnpm build:api   # server version (--mode api)
```
