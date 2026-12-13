// Architects: kalka.json from the `architects` rows (read only), and names to ids for the
// record slices. Ids back to names are a LEFT JOIN in each slice's listing.

import { err, json, type D1Database } from '../http.ts'

type Architect = { name: string; initials: string | null; color: string | null }

/** GET kalka.json: the listed architects in order, a plain name without initials and colour; nothing else is stored. */
export async function settings(db: D1Database, method: string): Promise<Response> {
  if (method !== 'GET') return err(405, 'method not allowed')
  const { results } = await db
    .prepare('SELECT name, initials, color FROM architects WHERE position IS NOT NULL ORDER BY position')
    .all<Architect>()
  const architects = results.map(({ name, initials, color }) =>
    initials === null && color === null ? name : { name, ...(initials !== null && { initials }), ...(color !== null && { color }) },
  )
  return json({ schema: 1, architects })
}

/** The ids of `names`, in order, '' (nobody) giving null; null when one is unknown, a bad request. */
export async function architectIds(db: D1Database, names: string[]): Promise<(string | null)[] | null> {
  const { results } = await db.prepare('SELECT id, name FROM architects').all<{ id: string; name: string }>()
  const ids = new Map(results.map((r) => [r.name, r.id]))
  const out = names.map((n) => (n === '' ? null : ids.get(n)))
  return out.includes(undefined) ? null : (out as (string | null)[])
}
