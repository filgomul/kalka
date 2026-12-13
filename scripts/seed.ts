// Turns a data tree (demo data or a real folder) into SQL for the D1 table `files`.
// node scripts/seed.ts --demo [--replace] --out <file>
// node scripts/seed.ts <folder> --out <file>
// Then: wrangler d1 execute <db> --file <file>. Bodies are never printed.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { demoTree, type Tree } from '../src/demo.ts'
import { todayIso } from '../src/model.ts'

export const DIRS = ['projekty', 'zadania', 'urlopy', 'spotkania']
const NAME = /^[A-Za-z0-9._-]+\.json$/

export type Row = { path: string; body: string; updatedAt: string }

/** Flattens a tree to rows; throws one error listing every bad file name or non-JSON file. */
export function treeRows(tree: Tree): Row[] {
  const rows: Row[] = []
  const bad: string[] = []
  const add = (dir: string, name: string, text: string) => {
    const path = dir ? `${dir}/${name}` : name
    if (!NAME.test(name)) return void bad.push(`${path}: bad file name`)
    try {
      const v = JSON.parse(text)
      // Minified: one statement per line, and the same JSON for the client.
      const updatedAt = typeof v?.updatedAt === 'string' ? v.updatedAt : ''
      rows.push({ path, body: JSON.stringify(v), updatedAt })
    } catch {
      bad.push(`${path}: not JSON`)
    }
  }
  const settings = tree.get('kalka.json')
  if (typeof settings === 'string') add('', 'kalka.json', settings)
  for (const dir of DIRS) {
    const sub = tree.get(dir)
    if (sub instanceof Map) for (const [name, text] of sub) if (typeof text === 'string') add(dir, name, text)
  }
  if (bad.length) throw new Error(bad.join('\n'))
  return rows
}

const q = (s: string) => `'${s.replaceAll("'", "''")}'`

/** The SQL file text. Demo upserts (and `replace` empties the table first); a folder only inserts what is missing. */
export function toSql(rows: Row[], opts: { demo: boolean; replace: boolean }): string {
  const lines = opts.replace ? ['DELETE FROM files;'] : []
  for (const r of rows) {
    const values = `(${q(r.path)}, ${q(r.body)}, ${q(r.updatedAt)})`
    lines.push(
      opts.demo
        ? `INSERT INTO files (path, body, updated_at) VALUES ${values} ON CONFLICT(path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at, deleted_at = NULL;`
        : `INSERT OR IGNORE INTO files (path, body, updated_at) VALUES ${values};`,
    )
  }
  return lines.join('\n') + '\n'
}

export type Args = { demo: boolean; replace: boolean; folder?: string; out: string }

export function parseArgs(argv: string[]): Args {
  let demo = false
  let replace = false
  let out = ''
  let folder: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--demo') demo = true
    else if (a === '--replace') replace = true
    else if (a === '--out') out = argv[++i] ?? ''
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`)
    else if (folder === undefined) folder = a
    else throw new Error('only one folder allowed')
  }
  if (!out) throw new Error('--out <file> is required')
  if (replace && !demo) throw new Error('--replace is only allowed with --demo')
  if (demo === (folder !== undefined)) throw new Error('give either --demo or a folder')
  return { demo, replace, folder, out }
}

/** Reads kalka.json and the four folders' *.json; missing ones are skipped. Other files are ignored. */
export function readFolder(dir: string): Tree {
  const tree: Tree = new Map()
  const settings = join(dir, 'kalka.json')
  try {
    tree.set('kalka.json', readFileSync(settings, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  for (const d of DIRS) {
    let names: string[]
    try {
      names = readdirSync(join(dir, d))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw e
    }
    // Every *.json is taken, so that a bad name is reported rather than skipped.
    tree.set(d, new Map(names.filter((n) => n.endsWith('.json')).map((n) => [n, readFileSync(join(dir, d, n), 'utf8')])))
  }
  return tree
}

function main() {
  try {
    const args = parseArgs(process.argv.slice(2))
    const tree = args.demo ? demoTree(todayIso()) : readFolder(args.folder!)
    const rows = treeRows(tree)
    writeFileSync(args.out, toSql(rows, args))
    const count = (p: string) => rows.filter((r) => r.path.startsWith(p)).length
    console.error(
      `${rows.length} files: kalka.json ${count('kalka.json')}, ` + DIRS.map((d) => `${d} ${count(d + '/')}`).join(', ') + ` -> ${args.out}`,
    )
  } catch (e) {
    console.error((e as Error).message)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
