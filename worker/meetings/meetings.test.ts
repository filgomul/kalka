import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProject } from '../../src/model.ts'
import { setup } from '../test-helpers.ts'
import { parse } from './meetings.ts'

const M = 'spotkania/m1.json'
const meeting = (over: object = {}) =>
  JSON.stringify({ id: 'm1', title: 'Narada', date: '2026-12-15', start: '10:00', end: '11:30', architect: 'Jan Nowak', projectId: 'p1', type: 'budowa', note: 'Kask', updatedAt: 't1', ...over })
const withProject = (call: ReturnType<typeof setup>['call']) =>
  call('PUT', 'projekty/p1.json', JSON.stringify({ ...emptyProject(), id: 'p1', title: 'Dom pod Lipami', updatedAt: 't1' }), '')

test('meeting save, update and delete', async () => {
  const { call, read } = setup()
  await withProject(call)
  assert.equal((await call('PUT', M, meeting(), '')).status, 204)
  assert.deepEqual((await read('spotkania'))['m1.json'], JSON.parse(meeting()))
  assert.equal((await call('PUT', M, meeting({ title: 'Odbiór', updatedAt: 't2' }), 't1')).status, 204)
  assert.equal((await call('PUT', M, meeting({ updatedAt: 't3' }), 't1')).status, 409)
  assert.equal((await read('spotkania'))['m1.json'].title, 'Odbiór')
  assert.equal((await call('DELETE', M, undefined, 't2')).status, 204)
  assert.deepEqual(await read('spotkania'), {})
})

test('meeting without project, times or architect reads back without them', async () => {
  const { call, read, db } = setup()
  const bare = { id: 'm1', title: 'Webinar', date: '2026-12-15', architect: '', type: 'online', note: '', updatedAt: 't1' }
  assert.equal((await call('PUT', M, JSON.stringify(bare), '')).status, 204)
  assert.deepEqual((await read('spotkania'))['m1.json'], bare)
  assert.deepEqual({ ...db.prepare('SELECT project_id, start_time, end_time, architect_id FROM meetings').get() }, {
    project_id: null,
    start_time: null,
    end_time: null,
    architect_id: null,
  })
})

test('meeting pointing at an unknown project or architect is refused', async () => {
  const { call, count } = setup()
  assert.equal((await call('PUT', M, meeting({ projectId: 'nope' }), '')).status, 400)
  await withProject(call)
  assert.equal((await call('PUT', M, meeting({ architect: 'Zofia Nieznana' }), '')).status, 400)
  assert.equal(count('meetings'), 0)
})

test('type checks and bad dates: 400, and parse names the field, never the value', async () => {
  const { call, count } = setup()
  await withProject(call)
  const cases: [object, RegExp, string][] = [
    [{ title: null }, /^title/, 'null'],
    [{ start: 1000 }, /^start/, '1000'],
    [{ note: 'tajne\u0000haslo' }, /^note/, 'tajne'],
    [{ date: '2026-02-30' }, /data/, '2026'],
    [{ id: 'm2' }, /^id$/, 'm2'],
  ]
  for (const [over, reason, value] of cases) {
    assert.equal((await call('PUT', M, meeting(over), '')).status, 400, reason.source)
    assert.throws(() => parse(meeting(over), 'm1.json'), (e: Error) => reason.test(e.message) && !e.message.includes(value))
  }
  assert.equal(count('meetings'), 0)
})
