import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProject, fromTemplate, moveMilestone, type Milestone } from '../../src/model.ts'
import { setup } from '../test-helpers.ts'
import { parse } from './projects.ts'

const P = 'projekty/p1.json'
const timeline: Milestone[] = fromTemplate('budowlany').map((m, i) =>
  i === 0 ? { ...m, date: '2026-11-02', done: true, confirmed: true } : i < 4 ? { ...m, date: `2027-0${i}` } : m,
)
const project = (over: object = {}) =>
  JSON.stringify({ ...emptyProject(), id: 'p1', title: 'Dom pod Lipami', leadArchitect: 'Jan Nowak', timeline, updatedAt: 't1', ...over })
const task = (id: string, over: object = {}) =>
  JSON.stringify({ id, projectId: 'p1', title: 'Rzut', description: '', assignee: '', reviewer: '', reviewNote: '', status: 'todo', updatedAt: 't1', ...over })
const meeting = (over: object = {}) =>
  JSON.stringify({ id: 'm1', title: 'Narada', date: '2026-12-15', architect: '', projectId: 'p1', type: 'online', note: '', updatedAt: 't1', ...over })

test('storage: Normal save', async () => {
  const { call, read } = setup()
  assert.equal((await call('PUT', P, project(), '')).status, 204)
  assert.equal((await call('PUT', P, project({ updatedAt: 't2', title: 'Dom nad Stawem' }), 't1')).status, 204)
  assert.deepEqual((await read('projekty'))['p1.json'], JSON.parse(project({ updatedAt: 't2', title: 'Dom nad Stawem' })))
})

test('storage: Two saves at once', async () => {
  const { call, read } = setup()
  await call('PUT', P, project(), '')
  const [a, b] = await Promise.all([call('PUT', P, project({ updatedAt: 't2', title: 'A' }), 't1'), call('PUT', P, project({ updatedAt: 't3', title: 'B' }), 't1')])
  assert.deepEqual([a.status, b.status].sort(), [204, 409])
  assert.equal((await read('projekty'))['p1.json'].title, a.status === 204 ? 'A' : 'B')
})

test('storage: Delete', async () => {
  const { call, read, db } = setup()
  await call('PUT', P, project(), '')
  assert.equal((await call('DELETE', P, undefined, 'wrong')).status, 409)
  assert.equal((await call('DELETE', P, undefined, 't1')).status, 204)
  assert.deepEqual(await read('projekty'), {})
  const rows = db.prepare('SELECT deleted_at FROM projects').all()
  assert.equal(rows.length, 1) // row kept
  assert.ok(rows[0]!.deleted_at)
  assert.equal((await call('DELETE', P, undefined, 't1')).status, 409) // already gone
})

test('save of a live record without updatedAt with expected empty works', async () => {
  const { call } = setup()
  await call('PUT', P, project({ updatedAt: undefined }), '')
  assert.equal((await call('PUT', P, project({ updatedAt: 't1' }), '')).status, 204)
})

test('blind overwrite of a live record with updatedAt is refused', async () => {
  const { call, read } = setup()
  await call('PUT', P, project(), '')
  assert.equal((await call('PUT', P, project({ updatedAt: 't2', title: 'X', timeline: [] }), '')).status, 409)
  assert.deepEqual((await read('projekty'))['p1.json'], JSON.parse(project()))
})

test('save with stale expected on a missing record is refused', async () => {
  const { call, count } = setup()
  assert.equal((await call('PUT', P, project({ updatedAt: 't2' }), 't1')).status, 409)
  assert.equal(count('projects') + count('milestones'), 0)
})

test('re-create after delete replaces fields and milestones', async () => {
  const { call, read } = setup()
  await call('PUT', P, project({ lp: 4, notes: 'stare' }), '')
  await call('DELETE', P, undefined, 't1')
  const again = project({ updatedAt: 't2', title: 'Znowu', timeline: timeline.slice(0, 2) })
  assert.equal((await call('PUT', P, again, '')).status, 204)
  assert.deepEqual(await read('projekty'), { 'p1.json': JSON.parse(again) })
})

test('storage: Broken record', async () => {
  const { call, count } = setup()
  for (const body of [project({ title: null }), project({ id: undefined }), project({ id: '' }), project({ timeline: {} }), project({ location: 'x' })])
    assert.equal((await call('PUT', P, body, '')).status, 400, body)
  assert.equal(count('projects'), 0)
})

test('type checks: 400, and parse names the field, never the value', async () => {
  const { call, count } = setup()
  const cases: [object, RegExp, string][] = [
    [{ title: null }, /^title/, 'null'],
    [{ lp: '12' }, /^lp/, '12'],
    [{ lp: 1.5 }, /^lp/, '1.5'],
    [{ notes: 'tajne\u0000haslo' }, /^notes/, 'tajne'],
    [{ branches: { ...emptyProject().branches, ppoz: 42 } }, /^branches\.ppoz/, '42'],
    [{ timeline: [{ id: 'x', style: 'inny', done: 'tak' }] }, /^timeline\[0\]\.done/, 'tak'],
    [{ timeline: [{ id: 'x', style: 'inny', title: 'a\u0000sekret' }] }, /^timeline\[0\]\.title/, 'sekret'],
  ]
  for (const [over, field, value] of cases) {
    assert.equal((await call('PUT', P, project(over), '')).status, 400, field.source)
    assert.throws(() => parse(project(over), 'p1.json'), (e: Error) => field.test(e.message) && !e.message.includes(value))
  }
  assert.throws(() => parse('{"id": "p1", "title": "Dom', 'p1.json'), (e: Error) => !e.message.includes('Dom'))
  assert.equal(count('projects'), 0)
})

test('storage: Field the app does not know', async () => {
  const { call, read } = setup()
  assert.equal((await call('PUT', P, project({ kolor: 'zielony', location: { city: 'Lipno', address: '', x: 1 } }), '')).status, 204)
  const got = (await read('projekty'))['p1.json']
  assert.deepEqual(got, JSON.parse(project({ location: { city: 'Lipno', address: '' } })))
  assert.equal('kolor' in got, false)
})

test('older project file is stored converted', async () => {
  const { call, read } = setup()
  const old = JSON.stringify({ id: 'p1', title: 'Dom pod Lipami', milestones: { koncepcja: '2026-05' }, done: ['koncepcja'], confirmed: [] })
  assert.equal((await call('PUT', P, old, '')).status, 204)
  const got = (await read('projekty'))['p1.json']
  assert.equal(got.timeline.length, 8)
  assert.deepEqual(got.timeline[1], { id: 'koncepcja', style: 'koncepcja', date: '2026-05', done: true })
  assert.equal(got.type, 'inny')
})

test('absent optional fields stay absent, empty text stays empty', async () => {
  const { call, read, db } = setup()
  const list: Milestone[] = [{ id: 'a', style: 'inny' }, { id: 'b', style: 'inny', title: 'Odbiór', date: '' }]
  await call('PUT', P, project({ leadArchitect: '', notes: '', timeline: list }), '')
  const got = (await read('projekty'))['p1.json']
  assert.equal('lp' in got, false)
  assert.equal(got.leadArchitect, '')
  assert.deepEqual(got.timeline, list)
  assert.deepEqual({ ...db.prepare('SELECT lp, lead_architect_id FROM projects').get() }, { lp: null, lead_architect_id: null })
  assert.deepEqual(db.prepare('SELECT title, date, done FROM milestones ORDER BY position').all().map((r) => ({ ...r })), [
    { title: null, date: null, done: 0 },
    { title: 'Odbiór', date: '', done: 0 },
  ])
})

test('storage: Unknown architect leading a project is refused', async () => {
  const { call, count } = setup()
  assert.equal((await call('PUT', P, project({ leadArchitect: 'Zofia Nieznana' }), '')).status, 400)
  assert.equal(count('projects'), 0)
})

test('storage: Architect no longer listed', async () => {
  const { call, read } = setup(['Jan Nowak'], ['Adam Dawny'])
  await call('PUT', P, project({ leadArchitect: 'Adam Dawny' }), '')
  assert.equal((await call('PUT', P, project({ leadArchitect: 'Adam Dawny', title: 'Dom pod Lipami II', updatedAt: 't2' }), 't1')).status, 204)
  const got = (await read('projekty'))['p1.json']
  assert.equal(got.title, 'Dom pod Lipami II')
  assert.equal(got.leadArchitect, 'Adam Dawny')
  assert.deepEqual(await (await call('GET', 'kalka.json')).json(), { schema: 1, architects: ['Jan Nowak'] })
})

test('storage: Milestones reordered', async () => {
  const { call, read } = setup()
  await call('PUT', P, project(), '')
  const moved = moveMilestone(timeline, 3, 2) // "PB do urzędu" before "akceptacja koncepcji"
  assert.deepEqual(moved.slice(2, 4).map((m) => m.style), ['pbDoUrzedu', 'akceptacja'])
  assert.equal((await call('PUT', P, project({ timeline: moved, updatedAt: 't2' }), 't1')).status, 204)
  assert.deepEqual((await read('projekty'))['p1.json'].timeline, moved)
})

test('storage: Conflicting milestone change', async () => {
  const { call, read } = setup()
  await call('PUT', P, project(), '')
  const mine = timeline.slice(0, 3)
  const theirs = [...timeline].reverse()
  const [a, b] = await Promise.all([
    call('PUT', P, project({ timeline: mine, updatedAt: 't2' }), 't1'),
    call('PUT', P, project({ timeline: theirs, updatedAt: 't3' }), 't1'),
  ])
  assert.deepEqual([a.status, b.status].sort(), [204, 409])
  const kept = a.status === 204 ? mine : theirs
  const stored = (await read('projekty'))['p1.json']
  assert.deepEqual(stored.timeline, kept)
  // a stale save whose body carries the stored updatedAt is refused all the same
  const res = await call('PUT', P, project({ timeline: [{ id: 'x', style: 'inny' }], updatedAt: stored.updatedAt }), 't1')
  assert.equal(res.status, 409)
  assert.deepEqual((await read('projekty'))['p1.json'], stored)
})

test('a save refused mid-batch leaves fields and milestones unchanged', async () => {
  const { call, read, db } = setup()
  await call('PUT', P, project(), '')
  // stands in for a FK failure in a later statement of the batch
  db.exec(`CREATE TRIGGER boom BEFORE INSERT ON milestones WHEN NEW.style = 'boom' BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed'); END`)
  const res = await call('PUT', P, project({ title: 'Nowy', timeline: [...timeline, { id: 'x', style: 'boom' }], updatedAt: 't2' }), 't1')
  assert.equal(res.status, 400)
  assert.deepEqual((await read('projekty'))['p1.json'], JSON.parse(project()))
})

test("a soft-deleted project's milestones are not listed", async () => {
  const { call, read, count } = setup()
  await call('PUT', P, project(), '')
  await call('PUT', 'projekty/p2.json', project({ id: 'p2', timeline: timeline.slice(0, 1) }), '')
  await call('DELETE', P, undefined, 't1')
  const got = await read('projekty')
  assert.deepEqual(Object.keys(got), ['p2.json'])
  assert.deepEqual(got['p2.json'].timeline, timeline.slice(0, 1))
  assert.equal(count('milestones'), timeline.length + 1) // kept until a re-create replaces them
})

test('storage: Project with tasks deleted', async () => {
  const { call, read } = setup()
  await call('PUT', P, project(), '')
  await call('PUT', 'zadania/t1.json', task('t1'), '')
  await call('PUT', 'zadania/t2.json', task('t2'), '')
  await call('PUT', 'spotkania/m1.json', meeting(), '')
  assert.equal((await call('DELETE', P, undefined, 't1')).status, 204)
  assert.deepEqual(await read('projekty'), {})
  const tasks = await read('zadania')
  assert.deepEqual(Object.keys(tasks), ['t1.json', 't2.json'])
  // their project is no longer listed, so the app shows them without one
  assert.deepEqual(Object.values(tasks).map((t) => t.projectId), ['p1', 'p1'])
  assert.equal((await read('spotkania'))['m1.json'].projectId, 'p1')
})

test('purge by hand cascades milestones and clears the links of tasks and meetings', async () => {
  const { call, read, db, count } = setup()
  await call('PUT', P, project(), '')
  await call('PUT', 'zadania/t1.json', task('t1'), '')
  await call('PUT', 'spotkania/m1.json', meeting(), '')
  db.exec(`DELETE FROM projects WHERE id = 'p1'`)
  assert.equal(count('milestones'), 0)
  assert.equal((await read('zadania'))['t1.json'].projectId, '')
  assert.equal('projectId' in (await read('spotkania'))['m1.json'], false)
})
