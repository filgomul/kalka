// The Kalka data: the folder synced between the studio's PCs (File System Access API) or the server's API.
// kalka.json holds settings, projekty/<id>.json one project each, zadania/<id>.json one task each,
// urlopy/<id>.json one leave each, spotkania/<id>.json one meeting each.

import { normalize, type Project } from './model.ts'
import { normalizeTask, type Badge, type Task } from './tasks.ts'
import { parseLeave, type Leave } from './leaves.ts'
import { parseMeeting, type Meeting } from './meetings.ts'

/** `architects` are the names; `badges` the initials and colours of entries that define them. */
export type Settings = { schema: number; architects: string[]; badges: Record<string, Badge> }
/** A project and the file it came from; `duplicate` marks ids shared by several files. */
export type Loaded = { project: Project; file: string; duplicate: boolean }
/** A task and the file it came from, like `Loaded`. */
export type LoadedTask = { task: Task; file: string; duplicate: boolean }
/** A leave and the file it came from, like `Loaded`. */
export type LoadedLeave = { leave: Leave; file: string; duplicate: boolean }
/** A meeting and the file it came from, like `Loaded`. */
export type LoadedMeeting = { meeting: Meeting; file: string; duplicate: boolean }
export type ReadResult = {
  projects: Loaded[]
  tasks: LoadedTask[]
  leaves: LoadedLeave[]
  meetings: LoadedMeeting[]
  broken: { file: string; reason: string }[]
}

const SETTINGS = 'kalka.json'
const PROJECTS = 'projekty'
const TASKS = 'zadania'
const LEAVES = 'urlopy'
const MEETINGS = 'spotkania'

export const isSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window

export class ConflictError extends Error {}

// Remembered handle, per computer and browser profile

function handles<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('kalka', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('handles')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      // a throw here would otherwise leave the promise pending forever
      try {
        const req = run(open.result.transaction('handles', mode).objectStore('handles'))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      } catch (e) {
        reject(e)
      }
    }
  })
}

export const rememberedFolder = () =>
  handles<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get('folder'))

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
  const dir = await window.showDirectoryPicker({ id: 'kalka', mode: 'readwrite' })
  // not awaited: a stuck IndexedDB must not keep the picked folder from opening
  handles('readwrite', (s) => s.put(dir, 'folder')).catch(() => {})
  return dir
}

/** True when the browser kept read/write access ("Allow on every visit"); never prompts. */
export async function hasAccess(dir: FileSystemDirectoryHandle): Promise<boolean> {
  return (await dir.queryPermission({ mode: 'readwrite' })) === 'granted'
}

/** Asks for read/write permission again; must run inside a click. */
export async function reopenFolder(dir: FileSystemDirectoryHandle): Promise<void> {
  if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('permission denied')
}

/** How long reading the remembered folder may take before the app offers picking it again. */
export const LOAD_TIMEOUT_MS = 5000

/** Settles like `promise`, or rejects with a `TimeoutError` after `ms`; `promise` itself keeps running. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException('folder did not answer', 'TimeoutError')), ms)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

// Raw access, the only part that differs between the folder and the server

/** Where the data lives: the folder (or the demo's in-memory one) or the server's API. */
export type Store = {
  /** Shown in the header: folder name, "Wersja demo", or the signed-in e-mail. */
  name: string
  /** Creates what must exist before reading (the four folders); folder only. */
  init?(): Promise<void>
  /** Every `*.json` directly in `dir` (`projekty`, `zadania`, `urlopy`, `spotkania`); a file that could not be read has its error as `text`. */
  list(dir: string): Promise<{ file: string; text: string | Error }[]>
  /** Text of `path` (`kalka.json` or `<dir>/<file>`), or null when missing. */
  read(path: string): Promise<string | null>
  /** Writes `text`; ConflictError unless the stored `updatedAt` is `expected` ('' = missing or none). */
  write(path: string, text: string, expected: string): Promise<void>
  /** Removes `path`; ConflictError when its `updatedAt` is not `expected` or it is gone. */
  remove(path: string, expected: string): Promise<void>
}

/** The sign-in ended (or the server can't be reached): sign in again, then repeat. */
export class SessionExpiredError extends Error {}

const notFound = (e: unknown) => (e as Error).name === 'NotFoundError'

/** The data folder through the File System Access API; also the demo and the tests (`memoryFolder`). */
export function folderStore(dir: FileSystemDirectoryHandle): Store {
  // `<dir>/<file>` or `kalka.json`: the folder holding the file and the file's name
  const split = async (path: string, create: boolean) => {
    const [name, file] = path.includes('/') ? path.split('/') : ['', path]
    return { folder: name ? await dir.getDirectoryHandle(name, { create }) : dir, file }
  }
  async function read(path: string): Promise<string | null> {
    try {
      const { folder, file } = await split(path, false)
      return await (await (await folder.getFileHandle(file)).getFile()).text()
    } catch (e) {
      if (notFound(e)) return null
      throw e
    }
  }
  /** `updatedAt` of the file on disk: '' when it is missing (fine for a new file), 'unreadable' (a conflict) when broken. */
  async function updatedAtOnDisk(path: string): Promise<string> {
    try {
      const text = await read(path)
      return text === null ? '' : (JSON.parse(text).updatedAt ?? '')
    } catch {
      return 'unreadable'
    }
  }
  return {
    name: dir.name,
    async init() {
      for (const name of [PROJECTS, TASKS, LEAVES, MEETINGS]) await dir.getDirectoryHandle(name, { create: true })
    },
    async list(name) {
      const folder = await dir.getDirectoryHandle(name, { create: true })
      const out: { file: string; text: string | Error }[] = []
      for await (const [file, handle] of folder.entries()) {
        if (handle.kind !== 'file' || !file.endsWith('.json')) continue
        // one unreadable file (e.g. cloud-only and offline) is reported as broken, not a failed load
        const text = await (handle as FileSystemFileHandle).getFile().then((f) => f.text(), (e: Error) => e)
        out.push({ file, text })
      }
      return out
    },
    read,
    async write(path, text, expected) {
      if ((await updatedAtOnDisk(path)) !== expected) throw new ConflictError(path)
      // ponytail: check-then-write, not atomic; a save landing between the two is missed. Fine for a few users.
      const { folder, file } = await split(path, true)
      const w = await (await folder.getFileHandle(file, { create: true })).createWritable()
      await w.write(text)
      await w.close()
    },
    async remove(path, expected) {
      if ((await updatedAtOnDisk(path)) !== expected) throw new ConflictError(path)
      try {
        const { folder, file } = await split(path, false)
        await folder.removeEntry(file)
      } catch (e) {
        throw notFound(e) ? new ConflictError(path) : e
      }
    },
  }
}

/**
 * The server's API at relative `api/...` URLs; `name` is the signed-in e-mail, `env` the environment (`acc`, `prod`, `local`).
 * Access answers an expired session with 401 (thanks to `X-Requested-With`) or a redirect; both are `SessionExpiredError`.
 */
export async function apiStore(fetcher: typeof fetch = fetch): Promise<Store & { env: string }> {
  async function call(path: string, { method = 'GET', body, expected, missingOk = false }: { method?: string; body?: string; expected?: string; missingOk?: boolean } = {}) {
    const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' }
    if (expected !== undefined) headers['x-kalka-expected'] = expected
    let res: Response
    try {
      res = await fetcher('api/' + path, { method, body, headers, redirect: 'manual' })
    } catch (e) {
      throw e instanceof TypeError ? new SessionExpiredError(e.message) : e
    }
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) throw new SessionExpiredError(String(res.status))
    if (res.status === 409) throw new ConflictError(path)
    if (missingOk && res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res
  }
  const me = await (await call('me'))!.json()
  return {
    name: me.email,
    env: me.env,
    list: async (dir) => (await call(`files/${dir}/`))!.json(),
    read: async (path) => (await call(`files/${path}`, { missingOk: true }))?.text() ?? null,
    async write(path, text, expected) {
      await call(`files/${path}`, { method: 'PUT', body: text, expected })
    },
    async remove(path, expected) {
      await call(`files/${path}`, { method: 'DELETE', expected })
    },
  }
}

// Data contents

/**
 * Reads kalka.json. A folder gets projekty/, zadania/, urlopy/, spotkania/ and kalka.json created when missing;
 * on the server a missing kalka.json means no architects and nothing is written.
 */
export async function openFolder(store: Store): Promise<Settings> {
  await store.init?.()
  const text = await store.read(SETTINGS)
  if (text === null) {
    if (store.init) await store.write(SETTINGS, json({ schema: 1, architects: [] }), '')
    return { schema: 1, architects: [], badges: {} }
  }
  const raw = JSON.parse(text)
  const architects: string[] = []
  const badges: Record<string, Badge> = {}
  // an entry is a name or { name, initials?, color? }
  for (const a of Array.isArray(raw.architects) ? raw.architects : []) {
    if (typeof a === 'string') architects.push(a)
    else if (typeof a?.name === 'string' && a.name) {
      architects.push(a.name)
      const badge: Badge = {}
      if (typeof a.initials === 'string') badge.initials = a.initials
      if (typeof a.color === 'string') badge.color = a.color
      badges[a.name] = badge
    }
  }
  return { schema: raw.schema ?? 1, architects, badges }
}

export async function readProjects(store: Store): Promise<ReadResult> {
  const read = await readFolder(store, PROJECTS, (raw) => {
    if (typeof raw?.id !== 'string' || !raw.id) throw new Error('brak id')
    return normalize(raw)
  })
  const { tasks, broken } = await readTasks(store)
  const leaves = await readLeaves(store)
  const meetings = await readMeetings(store)
  return {
    projects: read.items.map(({ value, ...l }) => ({ project: value, ...l })),
    tasks,
    leaves: leaves.leaves,
    meetings: meetings.meetings,
    broken: [...read.broken, ...broken, ...leaves.broken, ...meetings.broken],
  }
}

/** Reads spotkania/ alone, to refresh the meetings after a meeting change. */
export async function readMeetings(store: Store): Promise<Pick<ReadResult, 'meetings' | 'broken'>> {
  const read = await readFolder(store, MEETINGS, parseMeeting)
  return {
    meetings: read.items.map(({ value, ...l }) => ({ meeting: value, ...l })),
    broken: read.broken.map((b) => ({ ...b, file: `${MEETINGS}/${b.file}` })),
  }
}

/** Reads zadania/ alone, to refresh the boards after a task change. */
export async function readTasks(store: Store): Promise<Pick<ReadResult, 'tasks' | 'broken'>> {
  const read = await readFolder(store, TASKS, (raw) => {
    if (typeof raw?.id !== 'string' || !raw.id) throw new Error('brak id')
    return normalizeTask(raw)
  })
  return {
    tasks: read.items.map(({ value, ...l }) => ({ task: value, ...l })),
    broken: read.broken.map((b) => ({ ...b, file: `${TASKS}/${b.file}` })),
  }
}

/** Reads urlopy/ alone, to refresh the leaves after a leave change. */
export async function readLeaves(store: Store): Promise<Pick<ReadResult, 'leaves' | 'broken'>> {
  const read = await readFolder(store, LEAVES, parseLeave)
  return {
    leaves: read.items.map(({ value, ...l }) => ({ leave: value, ...l })),
    broken: read.broken.map((b) => ({ ...b, file: `${LEAVES}/${b.file}` })),
  }
}

/** Every `*.json` in `name`, parsed by `parse` (which throws on a bad file); ids in several files are marked. */
async function readFolder<T extends { id: string }>(store: Store, name: string, parse: (raw: any) => T) {
  const items: { value: T; file: string; duplicate: boolean }[] = []
  const broken: ReadResult['broken'] = []
  for (const { file, text } of await store.list(name)) {
    try {
      if (text instanceof Error) throw text
      items.push({ value: parse(JSON.parse(text)), file, duplicate: false })
    } catch (e) {
      broken.push({ file, reason: (e as Error).message })
    }
  }
  const count = new Map<string, number>()
  for (const { value } of items) count.set(value.id, (count.get(value.id) ?? 0) + 1)
  for (const l of items) l.duplicate = count.get(l.value.id)! > 1
  return { items, broken }
}

/**
 * Writes `project` to `file` unless the file changed since it was loaded:
 * its `updatedAt` must still be `loadedAt`, and a new project (loadedAt '') must not exist yet.
 */
export const saveProject = (store: Store, project: Project, file: string, loadedAt: string) =>
  checkedWrite(store, PROJECTS, project, file, loadedAt)

/** Same check as `saveProject`, for `zadania/<file>`. */
export const saveTask = (store: Store, task: Task, file: string, loadedAt: string) =>
  checkedWrite(store, TASKS, task, file, loadedAt)

/** Same check as `saveProject`, for `urlopy/<file>`. */
export const saveLeave = (store: Store, leave: Leave, file: string, loadedAt: string) =>
  checkedWrite(store, LEAVES, leave, file, loadedAt)

/** Same check as `saveProject`, for `spotkania/<file>`. */
export const saveMeeting = (store: Store, meeting: Meeting, file: string, loadedAt: string) =>
  checkedWrite(store, MEETINGS, meeting, file, loadedAt)

/** Removes `spotkania/<file>`, with the same check as `deleteTask`. */
export const deleteMeeting = (store: Store, file: string, loadedAt: string) => store.remove(`${MEETINGS}/${file}`, loadedAt)

/** Removes `zadania/<file>` unless it changed since it was loaded or is already gone. */
export const deleteTask = (store: Store, file: string, loadedAt: string) => store.remove(`${TASKS}/${file}`, loadedAt)

/** Removes `urlopy/<file>`, with the same check as `deleteTask`. */
export const deleteLeave = (store: Store, file: string, loadedAt: string) => store.remove(`${LEAVES}/${file}`, loadedAt)

/** Writes `value` with a new `updatedAt`; the store refuses it unless the stored one is still `loadedAt`. */
async function checkedWrite<T extends { updatedAt: string }>(store: Store, name: string, value: T, file: string, loadedAt: string): Promise<T> {
  const saved = { ...value, updatedAt: new Date().toISOString() }
  await store.write(`${name}/${file}`, json(saved), loadedAt)
  return saved
}

const json = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
