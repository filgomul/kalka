// Turns the demo data into SQL for the D1 tables, by running every record through the Worker.
// node scripts/seed.ts --demo --out <file>
// Then: wrangler d1 execute <db> --file <file>. Bodies are never printed.

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DatabaseSync } from 'node:sqlite'
import { demoTree, memoryFolder, type Tree } from '../src/demo.ts'
import { todayIso } from '../src/model.ts'
import { folderStore, openFolder } from '../src/storage.ts'
import worker from '../worker/index.ts'
import { migratedDb, sqliteD1 } from '../worker/sqlite-d1.ts'
import { parse as parseProject } from '../worker/projects/projects.ts'
import { parse as parseTask } from '../worker/tasks/tasks.ts'
import { parse as parseLeave } from '../worker/leaves/leaves.ts'
import { parse as parseMeeting } from '../worker/meetings/meetings.ts'

// The seed writes as a signed-in user; the Worker only needs an e-mail.
const signedIn = { access: { getIdentity: async () => ({ email: 'seed@example.com' }) } }

// FK order; `seedFile` empties them in reverse (the milestones go with their projects, listed anyway).
const TABLES = ['architects', 'projects', 'milestones', 'tasks', 'meetings', 'leaves']
const MAX_STATEMENT = 100_000 // bytes, D1's limit per statement

// Per folder: the slice's parser and the architect names a record uses.
const KINDS: [string, (text: string, file: string) => any, (r: any) => string[]][] = [
  ['projekty', parseProject, (p) => [p.leadArchitect]],
  ['zadania', parseTask, (t) => [t.assignee, t.reviewer]],
  ['spotkania', parseMeeting, (m) => [m.architect]],
  ['urlopy', parseLeave, (l) => [l.architect]],
]

const files = (tree: Tree, dir: string) => {
  const sub = tree.get(dir)
  return sub instanceof Map ? [...sub].filter((e): e is [string, string] => typeof e[1] === 'string') : []
}

const CONTROL = new RegExp(`[\\0-\\x1f\\x7f${String.fromCharCode(0x2028, 0x2029)}]`)
/** NULL, a number, `'...'`, or for a string with a control character or line separator a hex literal (no raw line break in the file). */
function literal(v: unknown): string {
  if (v === null) return 'NULL'
  if (typeof v === 'number') return String(v)
  const s = String(v)
  return CONTROL.test(s) ? `CAST(X'${Buffer.from(s).toString('hex')}' AS TEXT)` : `'${s.replaceAll("'", "''")}'`
}

/** The INSERT statements that give the database the records of `tree`, run through the Worker. */
export async function seedSql(tree: Tree): Promise<string> {
  const db: DatabaseSync = migratedDb()
  const env = { DB: sqliteD1(db), ENV: 'local' }

  // architects: the listed ones in order, then every other name the records use, without a position
  const settings = await openFolder(folderStore(memoryFolder(new Map(tree)))) // a copy: openFolder may create folders
  const add = db.prepare('INSERT INTO architects (id, name, initials, color, position) VALUES (?, ?, ?, ?, ?)')
  const known = new Set<string>()
  settings.architects.forEach((name, i) => {
    const b = settings.badges[name]
    add.run(crypto.randomUUID(), name, b?.initials ?? null, b?.color ?? null, i)
    known.add(name)
  })
  for (const [dir, parse, names] of KINDS)
    for (const [file, text] of files(tree, dir)) {
      let rec
      try {
        rec = parse(text, file)
      } catch {
        continue // the PUT below refuses it, naming the file
      }
      for (const name of names(rec).filter((n) => n && !known.has(n))) {
        add.run(crypto.randomUUID(), name, null, null, null)
        known.add(name)
      }
    }

  // records, projects first so the links of tasks and meetings hold
  for (const [dir] of KINDS)
    for (const [file, text] of files(tree, dir)) {
      const res = await worker.fetch(
        new Request(`https://kalka.example/api/files/${dir}/${file}`, { method: 'PUT', body: text, headers: { 'x-kalka-expected': '' } }),
        env,
        signedIn,
      )
      if (res.status !== 204) throw new Error(`${dir}/${file}: HTTP ${res.status}`)
    }

  const out: string[] = []
  for (const table of TABLES)
    for (const row of db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()) {
      const cols = Object.keys(row)
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => literal(row[c])).join(', ')});`
      if (Buffer.byteLength(sql) > MAX_STATEMENT) throw new Error(`${table} ${row.id ?? row.project_id}: statement over ${MAX_STATEMENT} bytes`)
      out.push(sql)
    }
  return out.join('\n') + '\n'
}

/** `seedSql` after emptying every table, so the demo always replaces what is there. */
export async function seedFile(tree: Tree): Promise<string> {
  return [...[...TABLES].reverse().map((t) => `DELETE FROM ${t};`), await seedSql(tree)].join('\n')
}

export function parseArgs(argv: string[]): { out: string } {
  let demo = false
  let out = ''
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--demo') demo = true
    else if (argv[i] === '--out') out = argv[++i] ?? ''
    else throw new Error(`unknown option ${argv[i]}`)
  }
  if (!demo) throw new Error('--demo is required')
  if (!out) throw new Error('--out <file> is required')
  return { out }
}

async function main() {
  try {
    const { out } = parseArgs(process.argv.slice(2))
    const sql = await seedFile(demoTree(todayIso()))
    writeFileSync(out, sql)
    const n = (t: string) => sql.split('\n').filter((l) => l.startsWith(`INSERT INTO ${t} `)).length
    console.error(TABLES.map((t) => `${t} ${n(t)}`).join(', ') + ` -> ${out}`)
  } catch (e) {
    console.error((e as Error).message)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
