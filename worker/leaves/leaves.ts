// Leaves: urlopy/<id>.json <-> a `leaves` row.

import { parseLeave, type Leave } from '../../src/leaves.ts'
import { architectIds } from '../architects/architects.ts'
import type { D1Database } from '../http.ts'
import { bad, list as listRows, rawRecord, remove as removeRow, save, writeRow, type Row } from '../record.ts'

const TYPES = { architect: 'string', from: 'string', to: 'string', updatedAt: 'string' } as const

/** A leave file as the app reads it; throws naming the field (or the app's reason). */
export const parse = (text: string, file: string): Leave => parseLeave(rawRecord(text, file, TYPES))

const toJson = (r: Row): Leave => ({ id: r.id, architect: r.architect, from: r.from_day, to: r.to_day, updatedAt: r.updated_at })

export const list = (db: D1Database) =>
  listRows(
    db,
    `SELECT l.*, a.name AS architect FROM leaves l LEFT JOIN architects a ON a.id = l.architect_id
     WHERE l.deleted_at IS NULL ORDER BY l.id`,
    toJson,
  )

export async function put(db: D1Database, file: string, text: string, expected: string): Promise<Response> {
  let l: Leave
  try {
    l = parse(text, file)
  } catch {
    return bad()
  }
  const ids = await architectIds(db, [l.architect])
  if (!ids) return bad()
  const row = { id: l.id, architect_id: ids[0], from_day: l.from, to_day: l.to, updated_at: l.updatedAt }
  return save(db, [writeRow(db, 'leaves', row, expected)])
}

export const remove = (db: D1Database, file: string, expected: string) => removeRow(db, 'leaves', file, expected)
