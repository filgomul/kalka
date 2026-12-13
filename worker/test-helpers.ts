// Setup shared by the Worker's tests: a migrated in-memory database with architects, and the
// Worker called the way the app calls it. Every name here is made up.

import { migratedDb, sqliteD1 } from './sqlite-d1.ts'
import worker from './index.ts'

export const signedIn = { access: { getIdentity: async () => ({ email: 'anna@example.com' }) } }

/** `listed` get a place in kalka.json in order, `unlisted` none. */
export function setup(listed: string[] = ['Jan Nowak', 'Ewa Kowalska'], unlisted: string[] = []) {
  const db = migratedDb()
  const add = db.prepare('INSERT INTO architects (id, name, position) VALUES (?, ?, ?)')
  listed.forEach((name, i) => add.run(crypto.randomUUID(), name, i))
  for (const name of unlisted) add.run(crypto.randomUUID(), name, null)
  const env = { DB: sqliteD1(db), ENV: 'local' }
  /** `path` is under /api/files/ unless it starts with '/'. */
  const call = (method: string, path: string, body?: string | ReadableStream, expected?: string, ctx: object = signedIn) =>
    worker.fetch(
      new Request(`https://kalka.example${path.startsWith('/') ? path : '/api/files/' + path}`, {
        method,
        body,
        headers: expected === undefined ? {} : { 'x-kalka-expected': expected },
        ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
      } as RequestInit),
      env,
      ctx,
    )
  /** The live records of `dir`, parsed, by file name. */
  const read = async (dir: string): Promise<Record<string, any>> => {
    const list = (await (await call('GET', `${dir}/`)).json()) as { file: string; text: string }[]
    return Object.fromEntries(list.map(({ file, text }) => [file, JSON.parse(text)]))
  }
  /** The app's fetch (relative `api/...` URLs), answered by the Worker. */
  const fetcher = ((url: string, init?: RequestInit) => worker.fetch(new Request(`https://kalka.example/${url}`, init), env, signedIn)) as typeof fetch
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  return { db, env, call, read, fetcher, count }
}
