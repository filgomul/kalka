// Meetings: spotkania/<id>.json <-> a `meetings` row.

import { parseMeeting, type Meeting } from '../../src/meetings.ts'
import { architectIds } from '../architects/architects.ts'
import type { D1Database } from '../http.ts'
import { bad, list as listRows, rawRecord, remove as removeRow, save, writeRow, type Row } from '../record.ts'

const TEXT = ['title', 'date', 'start', 'end', 'architect', 'projectId', 'type', 'note', 'updatedAt']
const TYPES = Object.fromEntries(TEXT.map((k) => [k, 'string' as const]))

/** A meeting file as the app reads it; throws naming the field. */
export const parse = (text: string, file: string): Meeting => parseMeeting(rawRecord(text, file, TYPES))

const toJson = (r: Row): Meeting => ({
  id: r.id,
  title: r.title,
  date: r.date,
  ...(r.start_time !== null && { start: r.start_time }),
  ...(r.end_time !== null && { end: r.end_time }),
  architect: r.architect ?? '',
  ...(r.project_id !== null && { projectId: r.project_id }),
  type: r.type,
  note: r.note,
  updatedAt: r.updated_at,
})

export const list = (db: D1Database) =>
  listRows(
    db,
    `SELECT m.*, a.name AS architect FROM meetings m LEFT JOIN architects a ON a.id = m.architect_id
     WHERE m.deleted_at IS NULL ORDER BY m.id`,
    toJson,
  )

export async function put(db: D1Database, file: string, text: string, expected: string): Promise<Response> {
  let m: Meeting
  try {
    m = parse(text, file)
  } catch {
    return bad()
  }
  const ids = await architectIds(db, [m.architect])
  if (!ids) return bad()
  const row = {
    id: m.id,
    project_id: m.projectId ?? null,
    title: m.title,
    date: m.date,
    start_time: m.start ?? null,
    end_time: m.end ?? null,
    architect_id: ids[0],
    type: m.type,
    note: m.note,
    updated_at: m.updatedAt,
  }
  return save(db, [writeRow(db, 'meetings', row, expected)])
}

export const remove = (db: D1Database, file: string, expected: string) => removeRow(db, 'meetings', file, expected)
