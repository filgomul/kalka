import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker from './index.ts'

// Access token tests: a key pair per team, the certs endpoint faked through fetch. /api/me reads no table.
async function accessSetup(t: { mock: { method: Function } }, team: string) {
  const aud = 'aud-1'
  const pair = async () =>
    (await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair
  const keys = { k1: await pair(), k2: await pair() }
  const served = { kids: ['k1'] as (keyof typeof keys)[], fetches: 0 }
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url !== `${team}/cdn-cgi/access/certs`) return new Response(null, { status: 404 })
    served.fetches++
    const jwks = await Promise.all(served.kids.map(async (kid) => ({ ...(await crypto.subtle.exportKey('jwk', keys[kid].publicKey)), kid })))
    return Response.json({ keys: jwks })
  })
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const sign = async (claims: object, kid: keyof typeof keys | 'unknown' = 'k1', alg = 'RS256') => {
    const head = `${enc({ alg, kid })}.${enc(claims)}`
    const key = keys[kid === 'unknown' ? 'k1' : kid].privateKey
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head))
    return `${head}.${Buffer.from(sig).toString('base64url')}`
  }
  const exp = Math.floor(Date.now() / 1000) + 600
  const good = { iss: team, aud: [aud], exp, email: 'anna@example.com' }
  const env = { DB: {} as never, ENV: 'acc', ACCESS_TEAM: team, ACCESS_AUD: aud }
  const me = async (headers: Record<string, string>, e: object = env, ctx: object = {}) =>
    worker.fetch(new Request('https://kalka.example/api/me', { headers }), e as never, ctx)
  return { sign, good, exp, env, me, served }
}

test('signed in by the Access token when ctx.access is missing', async (t) => {
  const { sign, good, exp, env, me } = await accessSetup(t, 'https://team1.example')
  const ok = await me({ 'cf-access-jwt-assertion': await sign(good) })
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { email: 'anna@example.com', env: 'acc' })
  assert.equal((await me({ cookie: `a=b; CF_Authorization=${await sign(good)}` })).status, 200)
  assert.equal((await me({ 'cf-access-jwt-assertion': await sign({ ...good, aud: 'aud-1' }) })).status, 200, 'aud as a string')
  // ctx.access failing falls back to the token, never to signed in
  const throwing = { access: { getIdentity: async () => Promise.reject(new Error('x')) } }
  assert.equal((await me({ 'cf-access-jwt-assertion': await sign(good) }, env, throwing)).status, 200)
  assert.equal((await me({}, env, throwing)).status, 401)

  const bad = [
    await sign({ ...good, aud: ['other'] }),
    await sign({ ...good, iss: 'https://evil.example' }),
    await sign({ ...good, exp: exp - 1200 }),
    await sign({ ...good, nbf: exp }),
    await sign({ ...good, email: '' }),
    await sign(good, 'unknown'),
    await sign(good, 'k1', 'HS256'),
    `${Buffer.from('{"alg":"none","kid":"k1"}').toString('base64url')}.${Buffer.from(JSON.stringify(good)).toString('base64url')}.`,
    (await sign(good)).slice(0, -4) + 'AAAA',
    'not.a.token',
  ]
  for (const token of bad) assert.equal((await me({ 'cf-access-jwt-assertion': token })).status, 401, token)
  // no team or aud configured: never trusts a token
  assert.equal((await me({ 'cf-access-jwt-assertion': await sign(good) }, { ...env, ACCESS_AUD: undefined })).status, 401)
})

test('Access key rotation: unknown kid refetches the keys at most once a minute', async (t) => {
  const { sign, good, me, served } = await accessSetup(t, 'https://team2.example')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  assert.equal((await me({ 'cf-access-jwt-assertion': await sign(good) })).status, 200)
  assert.equal(served.fetches, 1)
  served.kids = ['k1', 'k2'] // Access rotates in a new key
  const rotated = await sign(good, 'k2')
  assert.equal((await me({ 'cf-access-jwt-assertion': rotated })).status, 401, 'within the minute: no refetch')
  assert.equal(served.fetches, 1)
  t.mock.timers.tick(61 * 1000)
  assert.equal((await me({ 'cf-access-jwt-assertion': rotated })).status, 200)
  assert.equal((await me({ 'cf-access-jwt-assertion': await sign(good, 'unknown') })).status, 401)
  assert.equal(served.fetches, 2, 'forged kids right after a refetch fetch nothing')
})
