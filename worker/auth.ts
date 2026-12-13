// Who is calling: Worker-level Access (ctx.access), else the token Access puts on the request.

import type { Env } from './http.ts'

export type Ctx = { access?: { getIdentity(): Promise<{ email?: string } | undefined | null> } }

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

/** The signed-in e-mail; either check failing counts as not signed in. */
export async function identity(request: Request, env: Env, ctx: Ctx): Promise<string | undefined> {
  return (
    (await ctx.access?.getIdentity().then((i) => i?.email, () => undefined)) ??
    (await tokenEmail(request, env).catch(() => undefined))
  )
}
