// Shared by the record slices: the raw checks before the app's parser, the conditional write of
// a top row, the save batch, soft delete and listing. Table and column names are never input.

import { empty, err, json, type D1Database, type D1Statement, type Value } from './http.ts'

/** A row as read; its columns are the slice's. */
export type Row = Record<string, any>

type Kind = 'string' | 'boolean' | 'int' | 'number' | 'array' | 'object'
const IS: Record<Kind, (v: unknown) => boolean> = {
  string: (v) => typeof v === 'string',
  boolean: (v) => typeof v === 'boolean',
  int: Number.isSafeInteger,
  number: Number.isFinite,
  array: Array.isArray,
  object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
}

/** Throws naming `<prefix><key>` when a field of `types` is present with another type. */
export function checkTypes(obj: Row, types: Record<string, Kind>, prefix = ''): void {
  for (const [key, kind] of Object.entries(types)) if (obj[key] !== undefined && !IS[kind](obj[key])) throw new Error(`${prefix}${key}: wrong type`)
}

function noNul(v: unknown, path: string): void {
  if (typeof v === 'string') {
    if (v.includes('\0')) throw new Error(`${path}: NUL`)
  } else if (Array.isArray(v)) v.forEach((x, i) => noNul(x, `${path}[${i}]`))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) noNul(x, path ? `${path}.${k}` : k)
}

/**
 * The raw record in `text` for `file`: a JSON object whose `id` names the file (`<id>.json`),
 * the fields of `types` of their type when present, no NUL in any string. Errors name the field, never a value.
 */
export function rawRecord(text: string, file: string, types: Record<string, Kind>): Row {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('not JSON') // JSON.parse's message quotes the text
  }
  if (!IS.object(raw)) throw new Error('not an object')
  const r = raw as Row
  if (typeof r.id !== 'string' || !r.id || file !== `${r.id}.json`) throw new Error('id')
  checkTypes(r, types)
  noNul(r, '')
  return r
}

export const bad = () => err(400, 'bad request')

/**
 * Statement 1 of a save, the 022 conditions: `expected` '' creates, or revives a deleted row or
 * one saved without `updatedAt`; else it updates only a live row still at `expected`. `row` has `id` first.
 */
export function writeRow(db: D1Database, table: string, row: Record<string, Value>, expected: string): D1Statement {
  const cols = Object.keys(row)
  const rest = cols.slice(1)
  if (expected === '')
    return db
      .prepare(
        `INSERT INTO ${table} (${cols.join(', ')}, deleted_at) VALUES (${cols.map((_, i) => `?${i + 1}`).join(', ')}, NULL)
         ON CONFLICT(id) DO UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(', ')}, deleted_at = NULL
         WHERE ${table}.deleted_at IS NOT NULL OR ${table}.updated_at = ''
         RETURNING id`,
      )
      .bind(...Object.values(row))
  return db
    .prepare(
      `UPDATE ${table} SET ${rest.map((c, i) => `${c} = ?${i + 2}`).join(', ')}
       WHERE id = ?1 AND updated_at = ?${cols.length + 1} AND deleted_at IS NULL
       RETURNING id`,
    )
    .bind(...Object.values(row), expected)
}

/** Runs a save's batch: 204 when statement 1 returned its row, else 409; a link to nothing is 400 and writes nothing. */
export async function save(db: D1Database, statements: D1Statement[]): Promise<Response> {
  try {
    const [top] = await db.batch(statements)
    return top.results.length ? empty(204) : err(409, 'conflict')
  } catch (e) {
    if (/FOREIGN KEY constraint failed/.test(String((e as Error)?.message))) return bad()
    throw e
  }
}

/** Soft delete of the live row still at `expected`; its children are not touched. */
export async function remove(db: D1Database, table: string, file: string, expected: string): Promise<Response> {
  const row = await db
    .prepare(`UPDATE ${table} SET deleted_at = ?1 WHERE id = ?2 AND updated_at = ?3 AND deleted_at IS NULL RETURNING id`)
    .bind(new Date().toISOString(), file.slice(0, -'.json'.length), expected)
    .first()
  return row ? empty(204) : err(409, 'conflict')
}

/** The listing answer: each record as `{ file, text }`. */
export const listed = (records: { id: string }[]) => json(records.map((r) => ({ file: `${r.id}.json`, text: JSON.stringify(r) })))

/** Lists the live rows `sql` selects, mapped by `toJson`. */
export async function list(db: D1Database, sql: string, toJson: (r: Row) => { id: string }): Promise<Response> {
  const { results } = await db.prepare(sql).all<Row>()
  return listed(results.map(toJson))
}
