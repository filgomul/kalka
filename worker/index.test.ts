import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import worker from './index.ts'

// Minimal D1 over node:sqlite: positional and numbered (?1) parameters both work.
function d1(db: DatabaseSync) {
  const stmt = (sql: string, values: unknown[] = []) => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    first: async () => (db.prepare(sql).get(...(values as never[])) as never) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(values as never[])) as never[] }),
    run: async () => db.prepare(sql).run(...(values as never[])),
  })
  return { prepare: (sql: string) => stmt(sql) }
}

function setup() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../migrations/0001_files.sql', import.meta.url), 'utf8'))
  const env = { DB: d1(db) as never, ENV: 'local' }
  const signedIn = { access: { getIdentity: async () => ({ email: 'anna@example.com' }) } }
  const call = (method: string, path: string, body?: string | ReadableStream, expected?: string, ctx: object = signedIn) =>
    worker.fetch(
      new Request(`https://kalka.example${path}`, {
        method,
        body,
        headers: expected === undefined ? {} : { 'x-kalka-expected': expected },
        ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
      } as RequestInit),
      env,
      ctx,
    )
  const rows = () => db.prepare('SELECT path, updated_at, deleted_at FROM files ORDER BY path').all()
  return { call, rows }
}

const doc = (updatedAt?: string, extra = 'x') => JSON.stringify({ id: 'p1', name: extra, ...(updatedAt ? { updatedAt } : {}) })
const P = '/api/files/projekty/p1.json'

test('storage: Normal save', async () => {
  const { call } = setup()
  assert.equal((await call('PUT', P, doc('t1'), '')).status, 204)
  assert.equal((await call('PUT', P, doc('t2', 'y'), 't1')).status, 204)
  const res = await call('GET', P)
  assert.equal(res.headers.get('content-type'), 'application/json')
  assert.equal(await res.text(), doc('t2', 'y'))
})

test('storage: Two saves at once', async () => {
  const { call } = setup()
  await call('PUT', P, doc('t1'), '')
  const [a, b] = await Promise.all([call('PUT', P, doc('t2', 'a'), 't1'), call('PUT', P, doc('t3', 'b'), 't1')])
  assert.deepEqual([a.status, b.status].sort(), [204, 409])
})

test('storage: Delete', async () => {
  const { call, rows } = setup()
  await call('PUT', P, doc('t1'), '')
  assert.equal((await call('DELETE', P, undefined, 'wrong')).status, 409)
  assert.equal((await call('DELETE', P, undefined, 't1')).status, 204)
  assert.equal((await call('GET', P)).status, 404)
  assert.deepEqual(await (await call('GET', '/api/files/projekty/')).json(), [])
  assert.equal(rows().length, 1) // row kept
  assert.ok(rows()[0]!.deleted_at)
  assert.equal((await call('DELETE', P, undefined, 't1')).status, 409) // already gone
})

test('storage: API without sign-in', async () => {
  const { call, rows } = setup()
  await call('PUT', P, doc('t1'), '')
  for (const ctx of [{}, { access: { getIdentity: async () => ({}) } }, { access: { getIdentity: async () => undefined } }]) {
    for (const [m, p] of [['GET', '/api/files/projekty/'], ['GET', P], ['GET', '/api/me'], ['PUT', P], ['DELETE', P]] as const) {
      const res = await call(m, p, m === 'PUT' ? doc('t9') : undefined, 't1', ctx)
      assert.equal(res.status, 401)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      assert.doesNotMatch(await res.text(), /Anna|p1/)
    }
  }
  assert.equal(rows()[0]!.updated_at, 't1')
})

test('GET /api/me returns email and env', async () => {
  const res = await setup().call('GET', '/api/me')
  assert.deepEqual(await res.json(), { email: 'anna@example.com', env: 'local' })
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('access-control-allow-origin'), null)
})

test('listing returns only live rows of that dir', async () => {
  const { call } = setup()
  await call('PUT', P, doc('t1'), '')
  await call('PUT', '/api/files/projekty/p2.json', doc('t1'), '')
  await call('PUT', '/api/files/zadania/z1.json', doc('t1'), '')
  await call('PUT', '/api/files/kalka.json', JSON.stringify({ architects: ['Anna'] }), '')
  await call('DELETE', '/api/files/projekty/p2.json', undefined, 't1')
  const list = (await (await call('GET', '/api/files/projekty/')).json()) as { file: string; text: string }[]
  assert.deepEqual(list, [{ file: 'p1.json', text: doc('t1') }])
  assert.equal((await call('GET', '/api/files/kalka.json')).status, 200)
  assert.equal((await call('GET', '/api/files/nope/')).status, 404)
})

test('save of a live record without updatedAt with expected empty works', async () => {
  const { call } = setup()
  await call('PUT', P, doc(), '')
  assert.equal((await call('PUT', P, doc('t1', 'y'), '')).status, 204)
})

test('blind overwrite of a live record with updatedAt is refused', async () => {
  const { call } = setup()
  await call('PUT', P, doc('t1'), '')
  assert.equal((await call('PUT', P, doc('t2', 'y'), '')).status, 409)
  assert.equal(await (await call('GET', P)).text(), doc('t1'))
})

test('save with stale expected on a missing record is refused', async () => {
  assert.equal((await setup().call('PUT', P, doc('t2'), 't1')).status, 409)
})

test('re-create after delete', async () => {
  const { call } = setup()
  await call('PUT', P, doc('t1'), '')
  await call('DELETE', P, undefined, 't1')
  assert.equal((await call('PUT', P, doc('t2', 'again'), '')).status, 204)
  assert.equal(await (await call('GET', P)).text(), doc('t2', 'again'))
  assert.equal((await (await call('GET', '/api/files/projekty/')).json() as unknown[]).length, 1)
})

test('path outside the list is 404', async () => {
  const { call, rows } = setup()
  for (const p of [
    '/api/files/other/p1.json',
    '/api/files/projekty/p1.txt',
    '/api/files/projekty/a/b.json',
    '/api/files/projekty/%2e%2e.json',
    '/api/files/projekty/sp ace.json',
    '/api/files/kalka.json/x',
    '/api/files/',
    '/api/other',
  ]) {
    assert.equal((await call('PUT', p, doc('t1'), '')).status, 404, p)
  }
  assert.equal(rows().length, 0)
})

test('non-JSON body is 400', async () => {
  const { call, rows } = setup()
  for (const body of ['not json', '[1]', '"s"', 'null', '']) {
    assert.equal((await call('PUT', P, body, '')).status, 400, body)
  }
  assert.equal(rows().length, 0)
})

test('body over 1 MB is 400, counted while reading', async () => {
  const { call, rows } = setup()
  const big = JSON.stringify({ updatedAt: 't1', pad: 'x'.repeat(1024 * 1024) })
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
  assert.equal(rows().length, 0)
})

test('signed in by the Access token when ctx.access is missing', async (t) => {
  const team = 'https://team.example'
  const aud = 'aud-1'
  const { publicKey, privateKey } = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' }
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url === `${team}/cdn-cgi/access/certs` ? Response.json({ keys: [jwk] }) : new Response(null, { status: 404 }),
  )
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const sign = async (claims: object, kid = 'k1') => {
    const head = `${enc({ alg: 'RS256', kid })}.${enc(claims)}`
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(head))
    return `${head}.${Buffer.from(sig).toString('base64url')}`
  }
  const exp = Math.floor(Date.now() / 1000) + 600
  const good = { iss: team, aud: [aud], exp, email: 'anna@example.com' }
  const db = new DatabaseSync(':memory:')
  const env = { DB: d1(db) as never, ENV: 'acc', ACCESS_TEAM: team, ACCESS_AUD: aud }
  const me = async (headers: Record<string, string>, e: object = env) =>
    worker.fetch(new Request('https://kalka.example/api/me', { headers }), e as never, {})

  const ok = await me({ 'cf-access-jwt-assertion': await sign(good) })
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { email: 'anna@example.com', env: 'acc' })
  assert.equal((await me({ cookie: `a=b; CF_Authorization=${await sign(good)}` })).status, 200)

  const bad = [
    await sign({ ...good, aud: ['other'] }),
    await sign({ ...good, iss: 'https://evil.example' }),
    await sign({ ...good, exp: exp - 1200 }),
    await sign({ ...good, email: '' }),
    await sign(good, 'unknown'),
    (await sign(good)).slice(0, -4) + 'AAAA',
    'not.a.token',
  ]
  for (const token of bad) assert.equal((await me({ 'cf-access-jwt-assertion': token })).status, 401, token)
  // no team or aud configured: never trusts a token
  assert.equal((await me({ 'cf-access-jwt-assertion': await sign(good) }, { ...env, ACCESS_AUD: undefined })).status, 401)
})
