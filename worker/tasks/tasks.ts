// Tasks: zadania/<id>.json <-> a `tasks` row. No project is '' in the JSON, NULL in the row.

import { normalizeTask, type Task } from '../../src/tasks.ts'
import { architectIds } from '../architects/architects.ts'
import type { D1Database } from '../http.ts'
import { bad, list as listRows, rawRecord, remove as removeRow, save, writeRow, type Row } from '../record.ts'

const TEXT = ['projectId', 'title', 'description', 'due', 'assignee', 'reviewer', 'reviewNote', 'status', 'doneAt', 'updatedAt']
const TYPES = { ...Object.fromEntries(TEXT.map((k) => [k, 'string' as const])), order: 'number', urgent: 'boolean' } as const

/** A task file as the app reads it; throws naming the field. */
export const parse = (text: string, file: string): Task => normalizeTask(rawRecord(text, file, TYPES) as Task)

const toJson = (r: Row): Task => ({
  id: r.id,
  projectId: r.project_id ?? '',
  title: r.title,
  description: r.description,
  ...(r.due !== null && { due: r.due }),
  assignee: r.assignee ?? '',
  reviewer: r.reviewer ?? '',
  reviewNote: r.review_note,
  status: r.status,
  ...(r.sort_order !== null && { order: r.sort_order }),
  ...(r.urgent ? { urgent: true as const } : {}),
  ...(r.done_at !== null && { doneAt: r.done_at }),
  updatedAt: r.updated_at,
})

export const list = (db: D1Database) =>
  listRows(
    db,
    `SELECT t.*, a.name AS assignee, r.name AS reviewer FROM tasks t
     LEFT JOIN architects a ON a.id = t.assignee_id LEFT JOIN architects r ON r.id = t.reviewer_id
     WHERE t.deleted_at IS NULL ORDER BY t.id`,
    toJson,
  )

export async function put(db: D1Database, file: string, text: string, expected: string): Promise<Response> {
  let t: Task
  try {
    t = parse(text, file)
  } catch {
    return bad()
  }
  const ids = await architectIds(db, [t.assignee, t.reviewer])
  if (!ids) return bad()
  const row = {
    id: t.id,
    project_id: t.projectId || null,
    title: t.title,
    description: t.description,
    due: t.due ?? null,
    assignee_id: ids[0],
    reviewer_id: ids[1],
    review_note: t.reviewNote,
    status: t.status,
    sort_order: t.order ?? null,
    urgent: t.urgent ? 1 : 0,
    done_at: t.doneAt ?? null,
    updated_at: t.updatedAt,
  }
  return save(db, [writeRow(db, 'tasks', row, expected)])
}

export const remove = (db: D1Database, file: string, expected: string) => removeRow(db, 'tasks', file, expected)
