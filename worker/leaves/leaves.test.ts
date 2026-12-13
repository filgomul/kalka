import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setup } from '../test-helpers.ts'
import { parse } from './leaves.ts'

const L = 'urlopy/l1.json'
const leave = (over: object = {}) => JSON.stringify({ id: 'l1', architect: 'Jan Nowak', from: '2026-12-21', to: '2026-12-24', updatedAt: 't1', ...over })

test('leave save, update and delete', async () => {
  const { call, read } = setup()
  assert.equal((await call('PUT', L, leave({ kolor: 'zielony' }), '')).status, 204)
  assert.deepEqual(await read('urlopy'), { 'l1.json': JSON.parse(leave()) })
  assert.equal((await call('PUT', L, leave({ to: '2026-12-31', updatedAt: 't2' }), 't1')).status, 204)
  assert.equal((await call('PUT', L, leave({ updatedAt: 't3' }), 't1')).status, 409)
  assert.equal((await read('urlopy'))['l1.json'].to, '2026-12-31')
  assert.equal((await call('DELETE', L, undefined, 't2')).status, 204)
  assert.deepEqual(await read('urlopy'), {})
})

test('leave of an architect no longer listed is kept', async () => {
  const { call, read } = setup(['Jan Nowak'], ['Adam Dawny'])
  assert.equal((await call('PUT', L, leave({ architect: 'Adam Dawny' }), '')).status, 204)
  assert.equal((await read('urlopy'))['l1.json'].architect, 'Adam Dawny')
})

test('leave without an architect, with bad dates or an unknown architect is refused', async () => {
  const { call, count } = setup()
  const cases: [object, RegExp | null, string][] = [
    [{ architect: '' }, /architekta/, ''],
    [{ architect: 'Zofia Nieznana' }, null, ''],
    [{ from: '2026-12-32' }, /data/, '2026'],
    [{ from: '2026-12-25' }, /przed/, '2026'],
    [{ from: 20261221 }, /^from/, '20261221'],
    [{ architect: 'Jan\u0000Nowak' }, /^architect/, 'Nowak'],
  ]
  for (const [over, reason, value] of cases) {
    assert.equal((await call('PUT', L, leave(over), '')).status, 400, JSON.stringify(over))
    if (reason) assert.throws(() => parse(leave(over), 'l1.json'), (e: Error) => reason.test(e.message) && (!value || !e.message.includes(value)))
  }
  assert.equal(count('leaves'), 0)
})
