import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { demoTree, type Tree } from '../src/demo.ts'
import { parseArgs, toSql, treeRows } from './seed.ts'

// Same as migrations/0001_files.sql (design.md, "API (Worker)").
const SCHEMA = `CREATE TABLE files (path TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '', deleted_at TEXT);`

const db = () => {
  const d = new DatabaseSync(':memory:')
  d.exec(SCHEMA)
  return d
}
const tree = (files: Record<string, string>): Tree =>
  new Map<string, string | Tree>([['projekty', new Map(Object.entries(files))]])

test('seed: demo gives one live row per demo file', () => {
  const t = demoTree('2026-06-15')
  let n = 1 // kalka.json
  for (const v of t.values()) if (v instanceof Map) n += v.size
  const d = db()
  d.exec(toSql(treeRows(t), { demo: true, replace: true }))
  const r = d.prepare('SELECT count(*) AS c FROM files WHERE deleted_at IS NULL').get() as { c: number }
  assert.equal(r.c, n)
  assert.ok(n > 5)
})

test('seed: demo run again revives a deleted row and restores the body', () => {
  const sql = toSql(treeRows(demoTree('2026-06-15')), { demo: true, replace: false })
  const d = db()
  d.exec(sql)
  d.exec(`UPDATE files SET deleted_at = 'x', body = '{}' WHERE path = 'kalka.json'`)
  d.exec(sql)
  const r = d.prepare(`SELECT body, deleted_at FROM files WHERE path = 'kalka.json'`).get() as { body: string; deleted_at: string | null }
  assert.equal(r.deleted_at, null)
  assert.notEqual(r.body, '{}')
})

test('seed: single quotes and newlines round-trip, updatedAt is taken from the file', () => {
  const v = { id: 'a', name: "O'Brien's\nhouse", updatedAt: '2026-01-02T03:04:05.000Z' }
  const d = db()
  d.exec(toSql(treeRows(tree({ 'a.json': JSON.stringify(v, null, 2) })), { demo: false, replace: false }))
  const r = d.prepare(`SELECT body, updated_at FROM files WHERE path = 'projekty/a.json'`).get() as { body: string; updated_at: string }
  assert.deepEqual(JSON.parse(r.body), v)
  assert.equal(r.updated_at, v.updatedAt)
})

test('seed: folder mode run twice does not overwrite a changed row', () => {
  const sql = toSql(treeRows(tree({ 'a.json': '{"id":"a"}' })), { demo: false, replace: false })
  const d = db()
  d.exec(sql)
  d.exec(`UPDATE files SET body = '{"id":"edited"}' WHERE path = 'projekty/a.json'`)
  d.exec(sql)
  const r = d.prepare(`SELECT body FROM files WHERE path = 'projekty/a.json'`).get() as { body: string }
  assert.equal(r.body, '{"id":"edited"}')
})

test('seed: bad file names and non-JSON fail, listing every offender', () => {
  assert.throws(
    () => treeRows(tree({ "x'; DROP TABLE files;--.json": '{}', 'ok.json': '{}', 'b.json': 'nope', 'c.txt': '{}' })),
    (e: Error) => /DROP TABLE.*bad file name/.test(e.message) && /b\.json: not JSON/.test(e.message) && /c\.txt/.test(e.message) && !/ok\.json/.test(e.message),
  )
})

test('seed: --replace without --demo is rejected', () => {
  assert.throws(() => parseArgs(['somefolder', '--replace', '--out', 'x.sql']), /--replace/)
  assert.throws(() => parseArgs(['--demo']), /--out/)
  assert.throws(() => parseArgs(['--demo', 'folder', '--out', 'x.sql']), /either/)
  assert.deepEqual(parseArgs(['--demo', '--replace', '--out', 'x.sql']), { demo: true, replace: true, folder: undefined, out: 'x.sql' })
})
