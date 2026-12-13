# Proposal

## Why

The server version keeps each record as an opaque JSON text in one `files` table. Nothing
in the database knows what a project, a milestone, a task or an architect is: a bad record
can be stored, a task can name a project or an architect that does not exist, and a GDPR
request means reading and editing JSON by hand. Before the studio's real data moves to
`prod`, the data should sit in proper tables with enforced links, architects included, so
that users can later be linked to their architect entry.

## What Changes

- The server keeps its data in **relational tables** instead of `files`: `architects`
  (stable id, unique name, initials, colour, place in the list), `projects` (one column
  per field, the "Dane projektu" personal data included), `milestones` (one row per
  milestone, in order), `tasks`, `meetings` and `leaves`. Every link is a foreign key: a
  task, meeting or project to its project, and a project's lead architect, a task's
  assignee and reviewer, a meeting's and a leave's architect to an `architects` row.
- The **app does not change**. The API keeps its file-style paths and JSON shapes, and
  architects stay names in the JSON; the Worker maps names to ids on save and back on
  read. Records come back in their normalised form, so a field the app does not know is
  not kept.
- **Saves are checked on the server**: a record the app could not read back (missing id,
  id not matching its file name, a field of the wrong type, a leave with bad dates, a
  link to a project or an architect the server does not have) is refused instead of
  stored. The conflict check stays atomic and per record; a project save replaces its
  milestones in the same transaction.
- The **Worker is organised by feature** (vertical slices): one module per kind of record
  holding its routes, validation and table mapping, plus a thin entry point and a few
  shared helpers.
- `kalka.json` is read-only through the API, as today in practice: the server version
  never wrote it.
- **BREAKING (server data)**: a migration replaces the `files` table with the new tables
  and drops it. Only `acc` has data, and it is demo data re-seeded on every release;
  `prod` has no database yet. Local `wrangler dev` databases need a re-seed.
- **Not in the repo**: the one-off tool that turns the studio's folder into SQL for
  `prod`. It lives in a folder outside every checkout on the engineer's machine, uses the
  committed seed's engine, and is deleted after the cut-over. The app gets no import endpoint and no code that
  exists only for the migration.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `storage`: the server's reading changes (normalised records, a broken record can no
  longer exist on the server); ADDED requirements for refusing a record the server
  cannot store, architect links, saving a project with its milestones in one step,
  and deleting a project.

## Impact

- Specs: `storage` (ADDED, MODIFIED)
- Code: `worker/` reorganised by feature (`projects/`, `tasks/`, `meetings/`, `leaves/`,
  `architects/`, shared `auth.ts`, `http.ts`, `record.ts`, `sqlite-d1.ts`), `scripts/seed.ts` (demo only,
  through the Worker's own save path; `--replace` goes since the demo always replaces),
  tests next to each
- New: `migrations/0002_tables.sql` (tables, drops `files`)
- Unchanged: `src/` (the app; its parsers are reused by the Worker), `infra/`, the
  release workflow (only `--replace` drops from the seed command)
- Dependencies: none new
- Docs: `AGENTS.md` (storage paragraph, seed command, Worker layout)
- Workspace only, never committed: the folder-to-SQL migration tool and its checks

## Decisions

Given by the engineer on 2026-12-13: full normalisation into the tables above; lists as
child tables with a position; the app and its file-style API unchanged; the conflict
check on each top-level row's `updated_at`; soft delete; real data only in `prod`, `acc`
re-seeded with demo data; architects with stable ids in the database, names unique; the
Worker in vertical slices; the migration tool kept out of the repo and checked against
demo data only (the engineer's old folder holds real personal data); no migration-only
endpoint left in the app.

Settled in explore (recommended, to confirm in review):

1. **Ids in the database, names in the JSON, for now.** The app and the folder version
   identify architects by name in 16 files; switching the JSON to ids belongs to the
   change after the cut-over, which makes the API resource-shaped once the folder
   version is gone. Then the Worker's name mapping is deleted.
2. **Architects used but no longer listed** in `kalka.json` (the app keeps offering
   them) get a row with no place in the list, so every link has a target.
3. **Fields the schema does not know are dropped**; the migration tool lists them by key
   name before anything is written.
4. **No data migration from `files`**: its only content is `acc`'s demo data.
5. **Deleting a project** soft-deletes only the project, as in the folder: its tasks and
   meetings stay and show without a project. A purge (GDPR, by hand) deletes the project
   row; its milestones go with it and its tasks and meetings lose the link.
6. **Release**: `acc` migrates and re-seeds from demo data; `prod` only migrates and is
   never seeded. The real import is a one-off at the cut-over, run with `wrangler d1
   execute` from the engineer's machine.
7. **Vertical slices now, resource API later**: this change rewrites the Worker anyway,
   so it is written by feature now; new endpoint shapes wait for the change after the
   cut-over.

Two Sonnet reviews (2026-12-13) led to: a per-save token guarding the milestone
statements instead of the body's `updatedAt`; type checks on the raw record, before the
app's parsers coerce it; the migration tool's round trip run through the app's own read
code; reports that never print values; the seed deriving unlisted architects itself
(no migration-only parameter); line breaks written as hex literals in the SQL; the
migration tool kept outside every checkout, as a worktree removal would delete it.
