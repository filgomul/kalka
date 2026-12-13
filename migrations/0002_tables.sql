-- One table per kind of record, every link a foreign key; replaces `files` (023-relational-storage).
-- NULL means absent in the JSON. Architects are never deleted (their FKs have no ON DELETE).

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
