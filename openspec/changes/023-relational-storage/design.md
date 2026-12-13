# Design

## Context

Change 022 (archived, `design.md` there) put the app behind a Worker with one table,
`files(path, body, updated_at, deleted_at)`, and an API of file paths: `GET <dir>/`
lists `[{ file, text }]`, `PUT`/`DELETE <path>` with `x-kalka-expected` for the
conflict check, `GET kalka.json`. All of it lives in one `worker/index.ts`. The app
(`src/storage.ts`) parses every text with the same parsers as the folder version:
`normalize` (projects), `normalizeTask`, `parseLeave`, `parseMeeting`, and the architect
loop in `openFolder`. Those parsers are the real schema.

What the parsers do not do matters here: `normalize` and `normalizeTask` spread the raw
object, so unknown keys pass through and known text fields are not type-checked
(`"title": null` survives); `normalize` drops milestones without a string `id`/`style`
and converts the older seven-milestone format; `parseLeave` and `parseMeeting` build
their result field by field. Architects are names everywhere in the app (16 files in
`src/`, the URL filter `a=` included).

Facts from the Cloudflare D1 docs that shape the approach (checked 2026-12-13):

- `batch()` runs its statements in order in one transaction; if one fails none take
  effect. A batch counts as one query against the 50-queries-per-invocation limit (free).
- 100 bound parameters per statement, 100 KB per statement, 2 MB per row.
- Foreign keys are always enforced (`ON DELETE CASCADE` / `SET NULL` work); a violation
  fails with `FOREIGN KEY constraint failed` (D1 may prefix it, e.g. `D1_ERROR:`).
- `wrangler d1 migrations apply` rolls back a failing migration. Whether
  `wrangler d1 execute --file` is atomic is not documented; D1 rejects `BEGIN`/`COMMIT`.
- `wrangler d1 export --remote --output <file>` dumps schema and data as SQL.
- Not documented: `RETURNING` results inside `batch()`. Checked in `wrangler dev`
  (task 2.2) before relying on it.

## Goals / Non-Goals

**Goals:**

- Every link enforced by the database, architects included, with stable architect ids.
- One mapping from JSON to rows and back: the Worker's. The seed goes through it.
- Every save that touches several rows is one `batch()`: atomic, one query.
- A Worker grouped by feature, so the later resource-shaped API grows slice by slice.
- Nothing in the repo or the deployed app that exists only for the migration.

**Non-Goals:**

- Ids in the app's JSON, resource-shaped endpoints, user-to-architect links (the change
  after the cut-over).
- A settings view or architect renames in the app.
- A data migration from `files`.
- Running the real import (the cut-over does that, with the workspace tool).

## Decisions

### Schema (`migrations/0002_tables.sql`)

```sql
CREATE TABLE architects (
  id TEXT PRIMARY KEY,                    -- random UUID, set by the seed / import
  name TEXT NOT NULL UNIQUE,
  initials TEXT, color TEXT,              -- NULL: not set
  position INTEGER UNIQUE                 -- order in kalka.json; NULL: used in records, not listed
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  lp INTEGER,                             -- NULL: none
  title TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL,
  city TEXT NOT NULL, address TEXT NOT NULL,
  lead_architect_id TEXT REFERENCES architects(id),   -- NULL: none
  notes TEXT NOT NULL,
  konstrukcja TEXT NOT NULL, sanitarna TEXT NOT NULL, elektryczna TEXT NOT NULL,
  drogowa TEXT NOT NULL, ppoz TEXT NOT NULL, bhp_sanepid TEXT NOT NULL,
  investor TEXT NOT NULL, investor_phone TEXT NOT NULL, investor_email TEXT NOT NULL,
  plot TEXT NOT NULL, office_contact TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT '',
  save_token TEXT,                        -- set by the Worker on every save; guards the milestones
  deleted_at TEXT
);
CREATE TABLE milestones (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  id TEXT NOT NULL,                       -- not unique: older hand-edited files may repeat one
  style TEXT NOT NULL,
  title TEXT, date TEXT,                  -- NULL: absent
  confirmed INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, position)
);
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,  -- NULL: no project ('' in JSON)
  title TEXT NOT NULL, description TEXT NOT NULL, due TEXT,
  assignee_id TEXT REFERENCES architects(id), reviewer_id TEXT REFERENCES architects(id),
  review_note TEXT NOT NULL, status TEXT NOT NULL,
  sort_order REAL, urgent INTEGER NOT NULL DEFAULT 0, done_at TEXT,
  updated_at TEXT NOT NULL DEFAULT '', deleted_at TEXT
);
CREATE TABLE meetings (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL, date TEXT NOT NULL, start_time TEXT, end_time TEXT,
  architect_id TEXT REFERENCES architects(id),
  type TEXT NOT NULL, note TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT '', deleted_at TEXT
);
CREATE TABLE leaves (
  id TEXT PRIMARY KEY,
  architect_id TEXT NOT NULL REFERENCES architects(id),
  from_day TEXT NOT NULL, to_day TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT '', deleted_at TEXT
);
DROP TABLE files;
```

- `NULL` means absent in the JSON, nothing else; a value is stored as given (`''` stays
  `''`). An empty architect name (nobody) is `NULL`. `true`-only flags are `0`/`1` and
  appear only when `1`. Task `projectId: ''` is `NULL`.
- Architects are never deleted (no `ON DELETE` on their FKs, so the database refuses
  it). A departed architect stays as an unlisted row, which is what the app already
  shows for names in use but no longer in `kalka.json` (`architectOptions`).
- `branches` (six fixed keys) and `location` (two) are columns; `timeline` is the only
  list, hence the only child table. Column names avoid SQL keywords.
- No `CHECK` constraints on enums (the parsers map unknown values to the default; a
  `CHECK` needs a table rebuild to change). No secondary indexes: a few hundred rows.
- `kalka.json`'s `schema` is not stored; `GET kalka.json` always says `1`.

### Names in the JSON, ids in the database

The Worker translates, in both directions, inside each slice:

- **Save**: one query reads `SELECT id, name FROM architects` (a dozen rows), then every
  architect name in the record maps to its id; `''` maps to `NULL`; an unknown name is
  400 before anything is written. The FK then guarantees the id exists. Architects are
  not written through the API, so the read and the batch cannot disagree.
- **Read**: `LEFT JOIN architects` per architect column gives the name (`''` when
  `NULL`).
- **Settings**: `GET kalka.json` lists architects with a `position`, in order: a plain
  name when initials and colour are both `NULL`, else `{ name, initials?, color? }`, so
  `openFolder` gives exactly what it gives for the folder. No rows: `{ "schema": 1,
  "architects": [] }` (200).

When the app moves to ids (after the cut-over), the JSON carries ids and this
translation is deleted; the tables stay as they are.
*Alternative:* ids in the app's JSON now. Rejected for this change: it touches every view,
the URL filters, the demo, five specs and the folder version, which would have to
convert the studio's live files on read.

### Worker by feature (vertical slices)

Vertical Slice Architecture (Jimmy Bogard): code grouped by feature, coupling kept inside
a slice, only cross-cutting concerns shared. On Workers the common form is one route
group per feature module (as in Hono's guide for larger apps); with five features a small
dispatcher does the routing, so no router dependency.

```
worker/
  index.ts                 entry: identity -> slice by path -> generic 500
  auth.ts                  Access identity and token check (moved as is)
  http.ts                  json / err / empty, body read with the 1 MB limit, D1 types
  record.ts                shared by the record slices: conditional insert/update with
                           RETURNING, soft delete, live listing, FK error -> 400
  sqlite-d1.ts             D1 over node:sqlite: the slices' tests and the seed
  architects/architects.ts GET kalka.json; names <-> ids for the other slices
  projects/projects.ts     validation, rows <-> JSON, milestones in the save batch
  tasks/tasks.ts
  meetings/meetings.ts
  leaves/leaves.ts
```

Each slice owns its paths (`projekty/...`, `zadania/...`, ...), its validation (the
app's parser plus type checks), its table mapping and its SQL, with `<slice>.test.ts`
next to it. A slice does not import another slice, except the `architects` lookup.
`index.ts` keeps the routes' contract from 022: listing, `PUT`, `DELETE`, `GET
kalka.json`; `PUT`/`DELETE kalka.json` 405; `GET <dir>/<file>` 404 (the app reads single
files only for `kalka.json`). Listing projects reads the projects and their milestones
in one `batch()`, so a save landing in between cannot pair new milestones with an old
`updatedAt`.

### Validation in each slice

`parse(text, file)`: `JSON.parse`; `id` a non-empty string and the file `<id>.json`;
type checks on the **raw** object, before the app's parser (which coerces some fields,
e.g. `normalizeTask` turns a `null` title into `''`): every known field that is present
has its type (text fields strings, `lp` a safe integer, `order` finite, `urgent`/`done`/
`confirmed` booleans, `location`/`branches` objects of strings, `timeline` an array),
no `NUL` character in any string; then the app's parser. It throws an `Error` naming the
field path, never a value. The Worker answers a bare 400; tests (and the workspace
migration tool) read the reason by calling `parse` directly. Keys the slice does not map
are simply not stored.

### Saving

`PUT <dir>/<file>`: parse, map names to ids, then one `batch()`:

1. The conditional write of the top row, same conditions as 022 on the slice's table:
   `expected` empty → `INSERT ... ON CONFLICT(id) DO UPDATE ... WHERE deleted_at IS NOT
   NULL OR updated_at = '' RETURNING id`; `expected` set → `UPDATE ... WHERE id = ? AND
   updated_at = ? AND deleted_at IS NULL RETURNING id`. Projects also set `save_token`
   to a fresh `crypto.randomUUID()`.
2. Projects only: `DELETE FROM milestones WHERE project_id = ?1 AND EXISTS (SELECT 1
   FROM projects WHERE id = ?1 AND save_token = ?2)`, then one
   `INSERT INTO milestones (...) SELECT ... WHERE EXISTS (same guard)` per milestone.

No row from statement 1 (`results[0].results`, else `meta.changes`, whichever
`wrangler dev` shows to work) is 409. The token is unique per request, so statements 2+
do nothing unless statement 1 wrote: a refused save leaves the old milestones whatever
`updatedAt` its body carries. A FK failure (`/FOREIGN KEY constraint failed/`: a
`projectId` no project row has, deleted or not) rolls the batch back and is 400.
Parameters: about 24 for a project upsert, 9 per milestone; under 100. Values bound
are strings, numbers or `null` (never `undefined`), flags `0`/`1`.
*Alternatives:* a guard on the body's `updatedAt` (a stale save carrying the stored value
would pass); `json_each` over one parameter; a trigger. Rejected for plain statements.

`DELETE <dir>/<file>`: `UPDATE ... SET deleted_at = ? WHERE id = ? AND updated_at = ?
AND deleted_at IS NULL RETURNING id`, as today. Children are not touched: a soft-deleted
project's milestones stay (a re-create replaces them); its tasks and meetings keep their
`project_id`, and the app, which no longer lists the project, shows them without one.

Purge on a GDPR request, by hand: `DELETE FROM projects WHERE id = ?` (milestones
cascade, tasks' and meetings' `project_id` become `NULL`); the same for a task, meeting
or leave. Time Travel keeps old data for 7 days.

### Seed: through the Worker (`scripts/seed.ts`)

`node scripts/seed.ts --demo --out <file>`. The engine, `seedSql(tree)`:

1. A fresh in-memory `node:sqlite` with the migrations applied (`PRAGMA foreign_keys = ON`).
2. Architects inserted directly, each with a new UUID: the listed ones from `kalka.json`
   (read with the app's `openFolder`) with their `position`, then every other non-empty
   name the records use, without one (what the app shows for a departed architect).
   There is no API for this, on purpose.
3. Every record `PUT` through the real `worker.fetch` (fake D1, signed-in `ctx`, `expected`
   ''); anything but 204 throws, naming the path and status.
4. The tables dumped as plain `INSERT` statements in FK order (architects, projects,
   milestones, tasks, meetings, leaves), no `BEGIN`/`COMMIT`. A string with a control
   character or U+2028/U+2029 is written as `CAST(X'<utf-8 hex>' AS TEXT)`, so no raw
   line break sits inside a literal; others as `'...'` with `''` for a quote. A
   statement over 100,000 bytes throws, naming the row's table and id.

`seedFile(tree)` is `DELETE FROM` every table (children first) followed by `seedSql`:
the demo always replaces, so `--replace` and the folder mode leave the committed script. A test
reads the seeded database through the app's `openFolder` + `readProjects` over `apiStore`
(fetcher calling the Worker) and compares with the same functions over the demo folder.

### Migration tool: workspace only

`migrate.ts` and `migrate.test.ts` in `D:/PersonalRepos/kalka-local/`, a folder outside
every checkout (a removed worktree would take ignored files with it), never committed,
deleted after the cut-over. It imports the committed `seedSql`, `parse` of each slice, the
Worker and the app's storage code from the main checkout (`D:/PersonalRepos/kalka`), so it
runs against whatever that checkout has; the cut-over runs it with `main` checked out. The
deployed app knows nothing of it. If the change moving the JSON to ids landed before the
cut-over, the tool would need updating; the cut-over comes first.

- `node migrate.ts <folder> --out <file>`: read the folder; **refuse** (nothing
  written, all problems listed at once) a bad file name, a file not named `<id>.json`,
  a record the Worker would refuse (the app's reason or the field name), two architects
  with one name; **fix and list** a task's or meeting's link to a project not in the
  folder (cleared), unknown keys (by path, e.g. `kolor`, `branches.x`, `timeline[].x`),
  milestones the app drops, files in the older format, architects used but not listed;
  then `seedSql` (without the `DELETE`s) and the **round trip**:
  `openFolder` + `readProjects` over `folderStore(memoryFolder(tree))` against the same
  over `apiStore` on the generated database, compared by a small comparer that returns
  only `<dir>/<file>: <field path>`, never values.
- `node migrate.ts <folder> --verify <export.sql>`: the same round trip against an
  empty `node:sqlite` loaded from a `wrangler d1 export` (live rows only), for right after
  the import, before anyone edits on `prod`.
- Output: counts per kind and problem lines without values. Checked with the demo tree
  and a made-up messy folder built in its test (older format files, unknown keys, an
  orphan task, an unlisted architect, multi-line notes with quotes and emoji). Never run
  on real data before the cut-over, and then only on the engineer's machine.

### No data migration from `files`

`acc` holds only demo data, re-seeded on every release; `prod` has no database. `0002`
creates the tables and drops `files`; `0001` stays (recorded in `acc`'s
`d1_migrations`). Between the migration and `wrangler deploy` (seconds) the old Worker on
`acc` answers 500; acceptable on staging.

### Release

`acc`: migrations → deploy → `seed --demo` → smoke. `prod`: migrations → deploy, never a
seed. The first `prod` run applies `0001` and `0002` to an empty database.

## Risks / Trade-offs

- [`RETURNING` inside `batch()` is not documented] → checked in `wrangler dev`;
  `meta.changes` of statement 1 is the fallback.
- [The fake D1 is SQLite, not D1] → it enforces FKs and throws above 100 parameters;
  the seed checks statement size; tasks 2.2, 3.1 and 6.2 run the real local D1, 3.1
  with a multi-line note containing quotes and emoji.
- [Names must stay unique] → `UNIQUE` on `architects.name`; true of the studio's data.
  Gone once the JSON carries ids.
- [`execute --file` may not be atomic] → `prod` is empty before the import; a failed
  import is wiped (`DELETE FROM` every table) and run again; plain `INSERT`s make a
  repeated run fail rather than duplicate.
- [Real data on the engineer's machine at the cut-over] → read from a path outside the
  repo, SQL and export in a temporary folder outside the repo, deleted after the check;
  reports name files and fields only; the engineer is warned before each run.
- [Stricter checks than the app's reader] → a folder file with, say, `"lp": "12"` is
  refused and fixed in the folder first.
- [`acc` answers 500 for seconds during its first release with `0002`] → staging only.

## Migration Plan

This change: merge → `acc` migrates, deploys, re-seeds; QA on `acc`. Local:
`wrangler d1 migrations apply DB --local`, then the demo seed.

Cut-over (the next change). Each step reading the studio's folder processes personal
data: warn first.

1. Bootstrap `prod` (`infra/README.md`): migrations applied, Worker deployed, empty database.
2. `node D:/PersonalRepos/kalka-local/migrate.ts <folder> --out <tmp>/import.sql`; fix what it refuses in the
   folder (through the folder version) and repeat until it writes.
3. `wrangler d1 execute DB --env prod --remote --file <tmp>/import.sql`.
4. `wrangler d1 export DB --env prod --remote --output <tmp>/prod.sql`;
   `node D:/PersonalRepos/kalka-local/migrate.ts <folder> --verify <tmp>/prod.sql`;
   delete both files.
5. Rollback before the studio uses `prod`: `DELETE FROM` every table, repeat from 2.
6. After sign-off: delete `D:/PersonalRepos/kalka-local/`; nothing else to remove.

Rollback of this change: revert the merge and add a migration recreating `files`; `acc`
re-seeds.
