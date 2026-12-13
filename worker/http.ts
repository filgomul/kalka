// Shared by the slices: responses, the request body, and the D1 types the Worker uses.

/** What a statement binds: never undefined or booleans; flags are 0/1. */
export type Value = string | number | null
export type D1Result<T = Record<string, unknown>> = { results: T[]; meta: { changes: number } }
export type D1Statement = {
  bind(...values: Value[]): D1Statement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}
/** `batch` runs its statements in order in one transaction; one failing undoes them all. */
export type D1Database = {
  prepare(sql: string): D1Statement
  batch<T = Record<string, unknown>>(statements: D1Statement[]): Promise<D1Result<T>[]>
}
// ACCESS_TEAM: https://<team>.cloudflareaccess.com; ACCESS_AUD: the Access app's audience tag. Both public.
export type Env = { DB: D1Database; ENV: string; ACCESS_TEAM?: string; ACCESS_AUD?: string }

const MAX_BODY = 1024 * 1024

export const json = (data: unknown, status = 200) =>
  new Response(typeof data === 'string' ? data : JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
export const empty = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })
export const err = (status: number, error: string) => json({ error }, status)

/** Body text, counted while reading; null when over the limit or not UTF-8. */
export async function readBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > MAX_BODY) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    return null
  }
}
