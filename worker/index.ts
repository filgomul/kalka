// Kalka API: one `files` table in D1, identity from Worker-level Access (ctx.access).

type D1Statement = {
  bind(...values: unknown[]): D1Statement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
type D1Database = { prepare(sql: string): D1Statement }
type Ctx = { access?: { getIdentity(): Promise<{ email?: string } | undefined | null> } }
// ACCESS_TEAM: https://<team>.cloudflareaccess.com; ACCESS_AUD: the Access app's audience tag. Both public.
type Env = { DB: D1Database; ENV: string; ACCESS_TEAM?: string; ACCESS_AUD?: string }

const DIRS = ['projekty', 'zadania', 'urlopy', 'spotkania']
const PATH = /^(kalka\.json|(projekty|zadania|urlopy|spotkania)\/[A-Za-z0-9._-]+\.json)$/
const MAX_BODY = 1024 * 1024

const json = (data: unknown, status = 200, type = 'application/json') =>
  new Response(typeof data === 'string' ? data : JSON.stringify(data), {
    status,
    headers: { 'content-type': type, 'cache-control': 'no-store' },
  })
const empty = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })
const err = (status: number, error: string) => json({ error }, status)

/** Body text, counted while reading; null when over the limit or not a JSON object. */
async function readObjectText(request: Request): Promise<{ text: string; updatedAt: string } | null> {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY) {
      await reader.cancel()
      return null
    }
    try {
      text += decoder.decode(value, { stream: true })
    } catch {
      return null
    }
  }
  try {
    text += decoder.decode()
    const data: unknown = JSON.parse(text)
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
    const updatedAt = (data as { updatedAt?: unknown }).updatedAt
    return { text, updatedAt: typeof updatedAt === 'string' ? updatedAt : '' }
  } catch {
    return null
  }
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const part = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)))
type Jwk = JsonWebKey & { kid?: string }
let certs: { team: string; at: number; keys: Jwk[] } | undefined
const KEYS_MAX_AGE_MS = 60 * 60 * 1000 // Access rotates keys every 6 weeks; an hour picks up a forced rotation
const KEYS_MIN_REFETCH_MS = 60 * 1000 // an unknown kid refetches at most once a minute, so forged tokens cannot hammer it

/** Access's public keys, cached per isolate; fetched again when old, or for an unknown kid (rotation). */
async function accessKey(team: string, kid: string, now = Date.now()) {
  const age = certs?.team === team ? now - certs.at : Infinity
  let jwk = age < KEYS_MAX_AGE_MS ? certs?.keys.find((k) => k.kid === kid) : undefined
  if (!jwk && age >= KEYS_MIN_REFETCH_MS) {
    // stamped before fetching, so a failing certs endpoint is throttled too; keys kept until replaced
    certs = { team, at: now, keys: certs?.team === team ? certs.keys : [] }
    const res = await fetch(`${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(3000) })
    if (res.ok) certs.keys = ((await res.json()) as { keys: Jwk[] }).keys
    jwk = certs.keys.find((k) => k.kid === kid)
  }
  return jwk && crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
}

/**
 * E-mail from the token Access puts on every request it lets through (header, else the
 * CF_Authorization cookie). Needed because ctx.access is not passed to a Worker with static assets.
 * Signature, issuer, audience and expiry are all checked; anything off means not signed in.
 */
async function tokenEmail(request: Request, env: Env): Promise<string | undefined> {
  const token =
    request.headers.get('cf-access-jwt-assertion') ??
    /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1]
  if (!token || !env.ACCESS_TEAM || !env.ACCESS_AUD) return undefined
  const [h, p, sig] = token.split('.')
  if (!h || !p || !sig) return undefined
  const header = part(h)
  const claims = part(p)
  const now = Date.now() / 1000
  if (header.alg !== 'RS256' || claims.iss !== env.ACCESS_TEAM) return undefined
  if (![claims.aud].flat().includes(env.ACCESS_AUD) || !(claims.exp > now) || claims.nbf > now + 60) return undefined
  const key = await accessKey(env.ACCESS_TEAM, header.kid)
  if (!key || !(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`))))
    return undefined
  return typeof claims.email === 'string' && claims.email ? claims.email : undefined
}

async function route(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  // either failing counts as not signed in
  const email =
    (await ctx.access?.getIdentity().then((i) => i?.email, () => undefined)) ??
    (await tokenEmail(request, env).catch(() => undefined))
  if (!email) return err(401, 'unauthorized')

  const { pathname } = new URL(request.url)
  const method = request.method
  if (pathname === '/api/me' && method === 'GET') return json({ email, env: env.ENV })
  if (!pathname.startsWith('/api/files/')) return err(404, 'not found')
  const path = pathname.slice('/api/files/'.length)

  if (path.endsWith('/')) {
    const dir = path.slice(0, -1)
    if (method !== 'GET' || !DIRS.includes(dir)) return err(404, 'not found')
    const { results } = await env.DB.prepare(
      'SELECT path, body FROM files WHERE path >= ? AND path < ? AND deleted_at IS NULL',
    )
      .bind(`${dir}/`, `${dir}0`) // '0' is the character after '/'
      .all<{ path: string; body: string }>()
    return json(results.map((r) => ({ file: r.path.slice(dir.length + 1), text: r.body })))
  }

  if (!PATH.test(path)) return err(404, 'not found')
  const expected = request.headers.get('x-kalka-expected') ?? ''

  if (method === 'GET') {
    const row = await env.DB.prepare('SELECT body FROM files WHERE path = ? AND deleted_at IS NULL')
      .bind(path)
      .first<{ body: string }>()
    return row ? json(row.body, 200) : err(404, 'not found')
  }

  if (method === 'PUT') {
    const parsed = await readObjectText(request)
    if (!parsed) return err(400, 'body must be a JSON object up to 1 MB')
    const row =
      expected === ''
        ? await env.DB.prepare(
            `INSERT INTO files (path, body, updated_at, deleted_at) VALUES (?1, ?2, ?3, NULL)
             ON CONFLICT(path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at, deleted_at = NULL
             WHERE files.deleted_at IS NOT NULL OR files.updated_at = ''
             RETURNING path`,
          )
            .bind(path, parsed.text, parsed.updatedAt)
            .first()
        : await env.DB.prepare(
            `UPDATE files SET body = ?1, updated_at = ?2
             WHERE path = ?3 AND updated_at = ?4 AND deleted_at IS NULL
             RETURNING path`,
          )
            .bind(parsed.text, parsed.updatedAt, path, expected)
            .first()
    return row ? empty(204) : err(409, 'conflict')
  }

  if (method === 'DELETE') {
    const row = await env.DB.prepare(
      `UPDATE files SET deleted_at = ?1 WHERE path = ?2 AND updated_at = ?3 AND deleted_at IS NULL RETURNING path`,
    )
      .bind(new Date().toISOString(), path, expected)
      .first()
    return row ? empty(204) : err(409, 'conflict')
  }

  return err(404, 'not found')
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    try {
      return await route(request, env, ctx)
    } catch {
      return err(500, 'server error') // no detail: bodies and SQL never leave the Worker
    }
  },
}
