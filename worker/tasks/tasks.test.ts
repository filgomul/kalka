import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProject } from '../../src/model.ts'
import { setup } from '../test-helpers.ts'
import { parse } from './tasks.ts'

const T = 'zadania/t1.json'
const task = (over: object = {}) =>
  JSON.stringify({
    id: 't1',
    projectId: '',
    title: 'Rzut parteru',
    description: '',
    assignee: 'Jan Nowak',
    reviewer: 'Ewa Kowalska',
    reviewNote: '',
    status: 'review',
    updatedAt: 't1',
    ...over,
  })
const withProject = async (call: ReturnType<typeof setup>['call']) =>
  call('PUT', 'projekty/p1.json', JSON.stringify({ ...emptyProject(), id: 'p1', title: 'Dom pod Lipami', updatedAt: 't1' }), '')

test('task save, update and delete', async () => {
  const { call, read } = setup()
  assert.equal((await call('PUT', T, task(), '')).status, 204)
  assert.equal((await call('PUT', T, task({ status: 'done', doneAt: '2026-12-13T10:00:00.000Z', updatedAt: 't2' }), 't1')).status, 204)
  assert.equal((await call('PUT', T, task({ updatedAt: 't3' }), 't1')).status, 409)
  assert.deepEqual((await read('zadania'))['t1.json'], JSON.parse(task({ status: 'done', doneAt: '2026-12-13T10:00:00.000Z', updatedAt: 't2' })))
  assert.equal((await call('DELETE', T, undefined, 't1')).status, 409)
  assert.equal((await call('DELETE', T, undefined, 't2')).status, 204)
  assert.deepEqual(await read('zadania'), {})
})

test('storage: Task pointing at an unknown project', async () => {
  const { call, count } = setup()
  assert.equal((await call('PUT', T, task({ projectId: 'nope' }), '')).status, 400)
  assert.equal(count('tasks'), 0)
})

test('a deleted project still counts as known', async () => {
  const { call, read } = setup()
  await withProject(call)
  await call('DELETE', 'projekty/p1.json', undefined, 't1')
  assert.equal((await call('PUT', T, task({ projectId: 'p1' }), '')).status, 204)
  assert.equal((await read('zadania'))['t1.json'].projectId, 'p1')
})

test('storage: Id does not match the file name', async () => {
  const { call, read } = setup()
  await call('PUT', T, task(), '')
  assert.equal((await call('PUT', T, task({ id: 't2', title: 'Inny', updatedAt: 't2' }), 't1')).status, 400)
  assert.equal((await call('PUT', 'zadania/t2.json', task({ title: 'Inny' }), '')).status, 400)
  assert.deepEqual(await read('zadania'), { 't1.json': JSON.parse(task()) })
  assert.throws(() => parse(task({ id: 't2' }), 't1.json'), /^Error: id$/)
})

test('storage: Unknown architect', async () => {
  const { call, read } = setup()
  await call('PUT', T, task(), '')
  for (const over of [{ assignee: 'Zofia Nieznana' }, { reviewer: 'Zofia Nieznana' }])
    assert.equal((await call('PUT', T, task({ ...over, updatedAt: 't2' }), 't1')).status, 400)
  assert.deepEqual((await read('zadania'))['t1.json'], JSON.parse(task()))
})

test('storage: Nobody assigned', async () => {
  const { call, read, db } = setup()
  assert.equal((await call('PUT', T, task({ assignee: '', reviewer: '', status: 'todo' }), '')).status, 204)
  const got = (await read('zadania'))['t1.json']
  assert.equal(got.assignee, '')
  assert.equal(got.reviewer, '')
  assert.deepEqual({ ...db.prepare('SELECT assignee_id, reviewer_id FROM tasks').get() }, { assignee_id: null, reviewer_id: null })
})

test('absent optional fields stay absent, empty text stays empty', async () => {
  const { call, read, db } = setup()
  await withProject(call)
  await call('PUT', T, task(), '')
  const bare = (await read('zadania'))['t1.json']
  for (const k of ['due', 'order', 'urgent', 'doneAt']) assert.equal(k in bare, false, k)
  assert.equal(bare.projectId, '')
  assert.equal((db.prepare('SELECT project_id FROM tasks').get() as { project_id: unknown }).project_id, null)
  const full = task({ projectId: 'p1', due: '', order: 1.5, urgent: true, doneAt: '', reviewNote: '', updatedAt: 't2' })
  await call('PUT', T, full, 't1')
  assert.deepEqual((await read('zadania'))['t1.json'], JSON.parse(full))
  // urgent false is not stored as a flag
  await call('PUT', T, task({ urgent: false, updatedAt: 't3' }), 't2')
  assert.equal('urgent' in (await read('zadania'))['t1.json'], false)
})

test('type checks: 400, and parse names the field, never the value', async () => {
  const { call, count } = setup()
  const cases: [object, RegExp, string][] = [
    [{ title: null }, /^title/, 'null'],
    [{ order: 'pierwszy' }, /^order/, 'pierwszy'],
    [{ urgent: 1 }, /^urgent/, '1'],
    [{ description: 'tajne\u0000haslo' }, /^description/, 'tajne'],
  ]
  for (const [over, field, value] of cases) {
    assert.equal((await call('PUT', T, task(over), '')).status, 400, field.source)
    assert.throws(() => parse(task(over), 't1.json'), (e: Error) => field.test(e.message) && !e.message.includes(value))
  }
  assert.equal(count('tasks'), 0)
})

test('field the app does not know is not kept', async () => {
  const { call, read } = setup()
  await call('PUT', T, task({ kolor: 'zielony' }), '')
  assert.deepEqual((await read('zadania'))['t1.json'], JSON.parse(task()))
})
