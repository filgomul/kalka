import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { migratedDb, sqliteD1 } from './sqlite-d1.ts'

test('migrations: 0001 then 0002 load with foreign keys on', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const f of ['0001_files.sql', '0002_tables.sql']) db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'))
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all().map((r) => r.name)
  assert.deepEqual(tables, ['architects', 'leaves', 'meetings', 'milestones', 'projects', 'tasks'])
  assert.throws(() => db.exec(`INSERT INTO tasks (id, project_id, title, description, review_note, status) VALUES ('t1', 'nope', '', '', '', 'todo')`), /FOREIGN KEY constraint failed/)
  assert.throws(() => db.exec(`INSERT INTO leaves (id, architect_id, from_day, to_day) VALUES ('l1', 'nope', '2026-12-01', '2026-12-02')`), /FOREIGN KEY constraint failed/)
  // the same as migratedDb
  assert.equal((migratedDb().prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys, 1)
})

const fresh = () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE p (id TEXT PRIMARY KEY); CREATE TABLE c (pid TEXT NOT NULL REFERENCES p(id), n INTEGER)')
  return { db, d1: sqliteD1(db) }
}

test('sqlite-d1: per-statement results with RETURNING rows and changes', async () => {
  const { d1 } = fresh()
  const out = await d1.batch([
    d1.prepare('INSERT INTO p (id) VALUES (?1), (?2) RETURNING id').bind('a', 'b'),
    d1.prepare('INSERT INTO c (pid, n) VALUES (?, ?)').bind('a', 1),
    d1.prepare('UPDATE p SET id = id WHERE id = ?1 RETURNING id').bind('zzz'),
    d1.prepare('SELECT pid, n FROM c'),
  ])
  assert.deepEqual(out, [
    { results: [{ id: 'a' }, { id: 'b' }], meta: { changes: 2 } },
    { results: [], meta: { changes: 1 } },
    { results: [], meta: { changes: 0 } },
    { results: [{ pid: 'a', n: 1 }], meta: { changes: 0 } },
  ])
  assert.deepEqual(await d1.prepare('SELECT id FROM p WHERE id = ?').bind('b').first(), { id: 'b' })
  assert.equal(await d1.prepare('SELECT id FROM p WHERE id = ?').bind('x').first(), null)
})

test('sqlite-d1: a failing statement rolls the whole batch back', async () => {
  const { db, d1 } = fresh()
  await assert.rejects(
    d1.batch([d1.prepare(`INSERT INTO p (id) VALUES ('a')`), d1.prepare(`INSERT INTO c (pid, n) VALUES ('nope', 1)`)]),
    /FOREIGN KEY constraint failed/,
  )
  assert.equal(db.prepare('SELECT count(*) AS n FROM p').get()!.n, 0)
  assert.equal(db.isTransaction, false)
  // usable afterwards
  await d1.batch([d1.prepare(`INSERT INTO p (id) VALUES ('a')`)])
  assert.equal(db.prepare('SELECT count(*) AS n FROM p').get()!.n, 1)
})

test('sqlite-d1: more than 100 bound parameters throw', async () => {
  const { d1 } = fresh()
  const sql = (n: number) => `SELECT ${Array.from({ length: n }, (_, i) => `?${i + 1}`).join(', ')}`
  await d1.prepare(sql(100)).bind(...Array(100).fill(1)).all()
  await assert.rejects(d1.prepare(sql(101)).bind(...Array(101).fill(1)).all(), /too many/)
  await assert.rejects(d1.batch([d1.prepare(sql(101)).bind(...Array(101).fill(1))]), /too many/)
})
