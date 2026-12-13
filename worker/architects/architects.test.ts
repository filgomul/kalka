import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migratedDb, sqliteD1 } from '../sqlite-d1.ts'
import { architectIds, settings } from './architects.ts'

function db(rows: [string, string, string | null, string | null, number | null][]) {
  const d = migratedDb()
  const add = d.prepare('INSERT INTO architects (id, name, initials, color, position) VALUES (?, ?, ?, ?, ?)')
  for (const r of rows) add.run(...r)
  return sqliteD1(d)
}
const kalka = async (d: ReturnType<typeof db>) => (await settings(d, 'GET')).json()

test('kalka.json lists architects in their order, with initials and colour when set', async () => {
  const d = db([
    ['a3', 'Piotr Zieliński', null, null, 3],
    ['a1', 'Ewa Kowalska', 'EK', '#b5523b', 1],
    ['a2', 'Jan Nowak', 'JN', null, 2],
    ['a4', 'Marta Lis', null, '#4f8a3c', 4],
    ['a9', 'Adam Dawny', 'AD', '#000000', null],
  ])
  assert.deepEqual(await kalka(d), {
    schema: 1,
    architects: [
      { name: 'Ewa Kowalska', initials: 'EK', color: '#b5523b' },
      { name: 'Jan Nowak', initials: 'JN' },
      'Piotr Zieliński',
      { name: 'Marta Lis', color: '#4f8a3c' },
    ],
  })
})

test('kalka.json with no architects', async () => {
  assert.deepEqual(await kalka(db([])), { schema: 1, architects: [] })
  assert.deepEqual(await kalka(db([['a9', 'Adam Dawny', null, null, null]])), { schema: 1, architects: [] })
})

test('kalka.json is read only', async () => {
  for (const m of ['PUT', 'DELETE']) assert.equal((await settings(db([]), m)).status, 405)
})

test('names to ids: nobody is null, unlisted ones known, an unknown name rejects all', async () => {
  const d = db([
    ['a1', 'Jan Nowak', null, null, 0],
    ['a9', 'Adam Dawny', null, null, null],
  ])
  assert.deepEqual(await architectIds(d, ['Jan Nowak', '', 'Adam Dawny']), ['a1', null, 'a9'])
  assert.equal(await architectIds(d, ['Jan Nowak', 'Zofia Nieznana']), null)
  assert.equal(await architectIds(d, ['jan nowak']), null)
})
