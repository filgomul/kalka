import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProject, fromTemplate } from '../src/model.ts'
import { emptyTask } from '../src/tasks.ts'
import { emptyMeeting } from '../src/meetings.ts'
import { apiStore, openFolder, readProjects, saveLeave, saveMeeting, saveProject, saveTask } from '../src/storage.ts'
import worker from './index.ts'
import { setup } from './test-helpers.ts'

const project = (updatedAt = 't1') => JSON.stringify({ ...emptyProject(), id: 'p1', title: 'Dom pod Lipami', updatedAt })
const P = 'projekty/p1.json'

test('storage: Normal read', async () => {
  const { db, fetcher } = setup(['Jan Nowak'])
  db.exec(`INSERT INTO architects (id, name, initials, color, position) VALUES ('a-ewa', 'Ewa Kowalska', 'EK', '#b5523b', 1)`)
  const store = await apiStore(fetcher)
  const timeline = fromTemplate('budowlany').map((m, i) => (i < 2 ? { ...m, date: '2026-12-0' + (i + 1), confirmed: true as const } : m))
  const p = await saveProject(store, { ...emptyProject(), id: 'p1', title: 'Dom pod Lipami', leadArchitect: 'Jan Nowak', lp: 7, timeline }, 'p1.json', '')
  const t = await saveTask(store, { ...emptyTask('p1'), id: 't1', title: 'Rzut parteru', assignee: 'Ewa Kowalska', urgent: true }, 't1.json', '')
  const l = await saveLeave(store, { id: 'l1', architect: 'Jan Nowak', from: '2026-12-21', to: '2026-12-24', updatedAt: '' }, 'l1.json', '')
  const m = await saveMeeting(store, { ...emptyMeeting('p1', 'Ewa Kowalska'), id: 'm1', title: 'Narada', date: '2026-12-15', start: '10:00' }, 'm1.json', '')

  assert.deepEqual(await openFolder(store), {
    schema: 1,
    architects: ['Jan Nowak', 'Ewa Kowalska'],
    badges: { 'Ewa Kowalska': { initials: 'EK', color: '#b5523b' } },
  })
  const read = await readProjects(store)
  assert.deepEqual(read.broken, [])
  assert.deepEqual(read.projects, [{ project: p, file: 'p1.json', duplicate: false }])
  assert.deepEqual(read.tasks, [{ task: t, file: 't1.json', duplicate: false }])
  assert.deepEqual(read.leaves, [{ leave: l, file: 'l1.json', duplicate: false }])
  assert.deepEqual(read.meetings, [{ meeting: m, file: 'm1.json', duplicate: false }])
})

test('storage: API without sign-in', async () => {
  const { call, read } = setup()
  await call('PUT', P, project(), '')
  for (const ctx of [{}, { access: { getIdentity: async () => ({}) } }, { access: { getIdentity: async () => undefined } }]) {
    for (const [m, p] of [['GET', 'projekty/'], ['GET', 'kalka.json'], ['GET', '/api/me'], ['PUT', P], ['DELETE', P]] as const) {
      const res = await call(m, p, m === 'PUT' ? project('t9') : undefined, 't1', ctx)
      assert.equal(res.status, 401)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      assert.doesNotMatch(await res.text(), /Lipami|p1|Nowak/)
    }
  }
  assert.equal((await read('projekty'))['p1.json'].updatedAt, 't1')
})

test('GET /api/me returns email and env', async () => {
  const res = await setup().call('GET', '/api/me')
  assert.deepEqual(await res.json(), { email: 'anna@example.com', env: 'local' })
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('access-control-allow-origin'), null)
})

test('GET of one record is 404, an unknown dir too; kalka.json is read only', async () => {
  const { call, count } = setup()
  await call('PUT', P, project(), '')
  assert.equal((await call('GET', P)).status, 404)
  assert.equal((await call('GET', 'nope/')).status, 404)
  assert.equal((await call('PUT', 'projekty/', project(), '')).status, 404)
  assert.equal((await call('PUT', 'kalka.json', JSON.stringify({ schema: 1, architects: ['Zofia Nieznana'] }), '')).status, 405)
  assert.equal((await call('DELETE', 'kalka.json', undefined, '')).status, 405)
  assert.equal(count('architects'), 2)
  const res = await call('GET', 'kalka.json')
  assert.equal(res.headers.get('content-type'), 'application/json')
  assert.deepEqual(await res.json(), { schema: 1, architects: ['Jan Nowak', 'Ewa Kowalska'] })
})

test('path outside the list is 404', async () => {
  const { call, count } = setup()
  for (const p of [
    '/api/files/other/p1.json',
    '/api/files/projekty/p1.txt',
    '/api/files/projekty/a/b.json',
    '/api/files/projekty/%2e%2e.json',
    '/api/files/projekty/sp ace.json',
    '/api/files/projekty',
    '/api/files/constructor/p1.json',
    '/api/files/kalka.json/x',
    '/api/files/',
    '/api/other',
  ]) {
    assert.equal((await call('PUT', p, project(), '')).status, 404, p)
  }
  assert.equal(count('projects'), 0)
})

test('non-JSON body is 400', async () => {
  const { call, count } = setup()
  for (const body of ['not json', '[1]', '"s"', 'null', '']) {
    assert.equal((await call('PUT', P, body, '')).status, 400, body)
  }
  assert.equal(count('projects'), 0)
})

test('body over 1 MB is 400, counted while reading', async () => {
  const { call, count } = setup()
  const big = JSON.stringify({ ...emptyProject(), id: 'p1', notes: 'x'.repeat(1024 * 1024) })
  assert.equal((await call('PUT', P, big, '')).status, 400)
  // chunked stream: no Content-Length to trust
  const chunk = new TextEncoder().encode('x'.repeat(64 * 1024))
  let sent = 0
  const stream = new ReadableStream({
    pull(c) {
      if (sent++ < 40) c.enqueue(chunk)
      else c.close()
    },
  })
  assert.equal((await call('PUT', P, stream, '')).status, 400)
  assert.equal(count('projects'), 0)
})

test('database error is a generic 500', async () => {
  const env = { DB: { prepare: () => { throw new Error('SQLITE secret detail') } } as never, ENV: 'acc' }
  const ctx = { access: { getIdentity: async () => ({ email: 'anna@example.com' }) } }
  for (const path of ['projekty/', 'zadania/', 'kalka.json']) {
    const res = await worker.fetch(new Request(`https://kalka.example/api/files/${path}`), env, ctx)
    assert.equal(res.status, 500)
    assert.deepEqual(await res.json(), { error: 'server error' })
  }
})
