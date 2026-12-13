// D1 over node:sqlite, for the Worker's tests and the seed: prepare/bind/first/all/run, and
// batch() as one transaction. Like D1: foreign keys on, at most 100 bound parameters a statement.

import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { D1Database, D1Result, D1Statement, Value } from './http.ts'

const MAX_PARAMS = 100

export function sqliteD1(db: DatabaseSync): D1Database {
  db.exec('PRAGMA foreign_keys = ON')
  const total = db.prepare('SELECT total_changes() AS n')
  const changes = () => (total.get() as { n: number }).n
  // statement -> its synchronous run, so a batch never yields to another request mid-transaction
  const runs = new WeakMap<D1Statement, () => D1Result>()
  const statement = (sql: string, values: Value[]): D1Statement => {
    const run = (): D1Result => {
      if (values.length > MAX_PARAMS) throw new Error('too many SQL variables')
      const before = changes()
      const s = db.prepare(sql)
      const results = s.columns().length ? s.all(...values).map((r) => ({ ...r })) : (s.run(...values), [])
      return { results, meta: { changes: changes() - before } }
    }
    const stmt: D1Statement = {
      bind: (...v) => statement(sql, v),
      first: async () => (run().results[0] ?? null) as never,
      all: async () => run() as never,
      run: async () => run(),
    }
    runs.set(stmt, run)
    return stmt
  }
  return {
    prepare: (sql) => statement(sql, []),
    async batch(statements) {
      db.exec('BEGIN')
      try {
        const out = statements.map((s) => runs.get(s)!())
        db.exec('COMMIT')
        return out as never
      } catch (e) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw e
      }
    },
  }
}

/** A fresh in-memory database with every migration applied, in order. */
export function migratedDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  const dir = new URL('../migrations/', import.meta.url)
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'))
  return db
}
