import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoTree, memoryFolder, type Tree } from '../src/demo.ts'
import { emptyProject } from '../src/model.ts'
import { apiStore, folderStore, openFolder, readProjects } from '../src/storage.ts'
import { migratedDb } from '../worker/sqlite-d1.ts'
import { setup } from '../worker/test-helpers.ts'
import { parseArgs, seedFile, seedSql } from './seed.ts'

const DAY = '2026-06-15'
const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n'
const byFile = <T extends { file: string }>(l: T[]) => [...l].sort((a, b) => a.file.localeCompare(b.file))

/** The app's read path over the folder `tree` and over the Worker on a database loaded with `sql`. */
async function bothReads(tree: Tree, sql: string) {
  const { db, fetcher } = setup([])
  db.exec(sql)
  const [a, b] = [folderStore(memoryFolder(new Map(tree))), await apiStore(fetcher)]
  return {
    folder: { settings: await openFolder(a), read: await readProjects(a) },
    api: { settings: await openFolder(b), read: await readProjects(b) },
    db,
  }
}

/** A tree with one project (`notes`, lead `lead`), and optionally one task assigned to `assignee`; kalka.json lists `listed`. */
function tree(notes: string, lead: string, listed: string[], assignee?: string): Tree {
  const p = { ...emptyProject(), id: 'p1', title: 'Dom', notes, leadArchitect: lead, updatedAt: '2026-01-01T00:00:00.000Z' }
  const t = { id: 't1', projectId: 'p1', title: 'Zadanie', description: '', assignee: assignee ?? '', reviewer: '', reviewNote: '', status: 'todo', updatedAt: '2026-01-01T00:00:00.000Z' }
  return new Map<string, string | Tree>([
    ['kalka.json', json({ schema: 1, architects: listed })],
    ['projekty', new Map([['p1.json', json(p)]])],
    ['zadania', new Map(assignee === undefined ? [] : [['t1.json', json(t)]])],
  ])
}

test('seed: the app reads the seeded demo database as it reads the demo folder', async () => {
  const { folder, api } = await bothReads(demoTree(DAY), await seedFile(demoTree(DAY)))
  assert.deepEqual(api.settings, folder.settings) // architects and badges
  const [f, a] = [folder.read, api.read]
  assert.ok(f.projects.length > 3 && f.tasks.length && f.leaves.length && f.meetings.length)
  for (const k of ['projects', 'tasks', 'leaves', 'meetings'] as const) assert.deepEqual(byFile(a[k] as any[]), byFile(f[k] as any[]), k)
  assert.deepEqual(a.broken, [])
})

test('seed: an architect used but not listed gets a row without a position', async () => {
  const t = tree('', 'Ala Nowa', ['Jan Nowak'], 'Ola Stara')
  const { folder, api, db } = await bothReads(t, await seedSql(t))
  const rows = db.prepare('SELECT name, position FROM architects ORDER BY name').all().map((r) => ({ ...r }))
  assert.deepEqual(rows, [
    { name: 'Ala Nowa', position: null },
    { name: 'Jan Nowak', position: 0 },
    { name: 'Ola Stara', position: null },
  ])
  assert.deepEqual(api.settings.architects, ['Jan Nowak'])
  assert.deepEqual(api.read, folder.read)
  assert.equal(api.read.tasks[0].task.assignee, 'Ola Stara')
})

test('seed: quote, newlines, emoji and U+2028 survive the SQL', async () => {
  const LS = String.fromCharCode(0x2028)
  const notes = "O'Brien's\nline\r\ntwo \u{1F3E0} sep" + LS + "end \t tab \x7f del"
  const sql = await seedSql(tree(notes, '', []))
  // no raw line break inside a literal: every line is a statement of its own
  assert.ok(sql.trim().split('\n').every((l) => l.startsWith('INSERT INTO')) && !sql.includes('\r') && !sql.includes(LS))
  const db = migratedDb()
  db.exec(sql)
  assert.equal((db.prepare('SELECT notes FROM projects').get() as { notes: string }).notes, notes)
})

test('seed: a statement over 100 KB throws naming table and id, not the note', async () => {
  const secret = 'SECRETNOTE'
  await assert.rejects(seedSql(tree(secret + 'x'.repeat(100_000), '', [])), (e: Error) => /projects p1/.test(e.message) && !e.message.includes(secret))
})

test('seed: a refused record throws naming the path and status only', async () => {
  const t = tree('', '', [])
  ;(t.get('projekty') as Tree).set('p1.json', '{"id":"p1","title":5}')
  await assert.rejects(seedSql(t), (e: Error) => e.message === 'projekty/p1.json: HTTP 400')
})

test('seed: seedFile run twice leaves the same records', async () => {
  const sql = await seedFile(demoTree(DAY))
  const { db } = setup([])
  const dump = () => ['architects', 'projects', 'milestones', 'tasks', 'meetings', 'leaves'].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())
  db.exec(sql)
  const once = JSON.stringify(dump())
  db.exec(sql)
  assert.equal(JSON.stringify(dump()), once)
  assert.ok(once.length > 1000)
})

test('seed: --demo and --out are required, unknown options fail', () => {
  assert.deepEqual(parseArgs(['--demo', '--out', 'x.sql']), { out: 'x.sql' })
  assert.throws(() => parseArgs(['--demo']), /--out/)
  assert.throws(() => parseArgs(['--out', 'x.sql']), /--demo/)
  assert.throws(() => parseArgs(['--demo', '--replace', '--out', 'x.sql']), /unknown option --replace/)
  assert.throws(() => parseArgs(['folder', '--demo', '--out', 'x.sql']), /unknown option folder/)
})
