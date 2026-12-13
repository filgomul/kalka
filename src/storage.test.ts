import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyProject, withTimeline } from './model.ts'
import { emptyTask } from './tasks.ts'
import { emptyLeave } from './leaves.ts'
import { emptyMeeting } from './meetings.ts'
import { apiStore, ConflictError, deleteLeave, deleteMeeting, deleteTask, openFolder, readLeaves, readMeetings, readProjects, readTasks, saveLeave, saveMeeting, saveProject, saveTask, folderStore, SessionExpiredError, withTimeout } from './storage.ts'
import { memoryFolder, type Tree } from './demo.ts'

const dirHandle = (root: Tree) => folderStore(memoryFolder(root))

const json = (v: unknown) => JSON.stringify(v)
const projectsOf = (root: Tree) => root.get('projekty') as Tree
const tasksOf = (root: Tree) => root.get('zadania') as Tree
const leavesOf = (root: Tree) => root.get('urlopy') as Tree
const meetingsOf = (root: Tree) => root.get('spotkania') as Tree

test('storage: Empty folder chosen', async () => {
  const root: Tree = new Map()
  const settings = await openFolder(dirHandle(root))
  assert.deepEqual(settings, { schema: 1, architects: [], badges: {} })
  assert.deepEqual(JSON.parse(root.get('kalka.json') as string), { schema: 1, architects: [] })
  assert.equal(projectsOf(root).size, 0)
  assert.equal(tasksOf(root).size, 0)
  assert.equal(leavesOf(root).size, 0)
  assert.equal(meetingsOf(root).size, 0)
})

test('storage: Folder from before tasks', async () => {
  const project = json({ id: 'a', title: 'Dom' })
  const root: Tree = new Map<string, string | Tree>([['kalka.json', json({ schema: 1, architects: ['Anna Nowak'] })], ['projekty', new Map([['a.json', project]])]])
  await openFolder(dirHandle(root))
  assert.equal(tasksOf(root).size, 0)
  assert.equal(projectsOf(root).get('a.json'), project)
  assert.deepEqual(JSON.parse(root.get('kalka.json') as string).architects, ['Anna Nowak'])
})

test('storage: One broken task file', async () => {
  const root: Tree = new Map([
    ['zadania', new Map([
      ['t1.json', json({ id: 't1', projectId: 'a', title: 'Rysunki' })],
      ['t2.json', '{ nie json'],
      ['t3.json', json({ id: 't3', title: 'Bez projektu' })],
    ])],
  ])
  const { tasks, broken } = await readProjects(dirHandle(root))
  assert.deepEqual(tasks.map((l) => l.task.title).sort(), ['Bez projektu', 'Rysunki'])
  assert.deepEqual(broken.map((b) => b.file), ['zadania/t2.json'])
})

test('storage: Task without a project', async () => {
  const root: Tree = new Map([['zadania', new Map([['t3.json', json({ id: 't3', title: 'Zamówić próbki' })], ['t4.json', json({ title: 'Bez id' })]])]])
  const { tasks, broken } = await readProjects(dirHandle(root))
  assert.deepEqual(tasks.map((l) => [l.task.title, l.task.projectId]), [['Zamówić próbki', '']])
  assert.deepEqual(broken.map((b) => b.file), ['zadania/t4.json'])
})

test('storage: kalka.json architects are read', async () => {
  const root: Tree = new Map([['kalka.json', json({ schema: 1, architects: ['Anna Nowak', 3] })]])
  assert.deepEqual((await openFolder(dirHandle(root))).architects, ['Anna Nowak'])
})

test('projects: Entries with initials and colour', async () => {
  const architects = [{ name: 'Anna Nowak', initials: 'AN', color: '#697662' }, 'Jan Kowalski']
  const root: Tree = new Map([['kalka.json', json({ schema: 1, architects })]])
  const settings = await openFolder(dirHandle(root))
  assert.deepEqual(settings.architects, ['Anna Nowak', 'Jan Kowalski'])
  assert.deepEqual(settings.badges, { 'Anna Nowak': { initials: 'AN', color: '#697662' } })
})

test('projects: Entry without a name', async () => {
  const architects = [{ initials: 'XX' }, { name: 3 }, { name: 'Anna Nowak' }, 'Jan Kowalski']
  const root: Tree = new Map([['kalka.json', json({ schema: 1, architects })]])
  const settings = await openFolder(dirHandle(root))
  assert.deepEqual(settings.architects, ['Anna Nowak', 'Jan Kowalski'])
  assert.deepEqual(settings.badges, { 'Anna Nowak': {} })
})

test('storage: One broken file', async () => {
  const root: Tree = new Map([
    ['projekty', new Map([
      ['a.json', json({ id: 'a', title: 'Dom testowy' })],
      ['b.json', '{ nie json'],
      ['c.json', json({ title: 'Bez id' })],
      ['notatka.txt', 'x'],
    ])],
  ])
  const { projects, broken } = await readProjects(dirHandle(root))
  assert.deepEqual(projects.map((p) => p.project.title), ['Dom testowy'])
  assert.deepEqual(broken.map((b) => b.file), ['b.json', 'c.json'])
})

test('storage: Sync conflict copy', async () => {
  const root: Tree = new Map([
    ['projekty', new Map([
      ['a.json', json({ id: 'a', title: 'Dom' })],
      ['a-LAPTOP.json', json({ id: 'a', title: 'Dom (kopia)' })],
      ['b.json', json({ id: 'b', title: 'Biuro' })],
    ])],
  ])
  const { projects } = await readProjects(dirHandle(root))
  assert.deepEqual(
    projects.map((p) => [p.file, p.duplicate]),
    [['a.json', true], ['a-LAPTOP.json', true], ['b.json', false]],
  )
})

test('storage: Normal save', async () => {
  const root: Tree = new Map([['projekty', new Map([['a.json', json({ id: 'a', title: 'Dom', updatedAt: 't1' })]])]])
  const dir = dirHandle(root)
  const [loaded] = (await readProjects(dir)).projects
  const saved = await saveProject(dir, { ...loaded.project, title: 'Dom 2' }, loaded.file, loaded.project.updatedAt)
  const onDisk = JSON.parse(projectsOf(root).get('a.json') as string)
  assert.equal(onDisk.title, 'Dom 2')
  assert.equal(onDisk.updatedAt, saved.updatedAt)
  assert.notEqual(onDisk.updatedAt, 't1')
})

test('storage: Someone else saved first', async () => {
  const root: Tree = new Map([['projekty', new Map([['a.json', json({ id: 'a', title: 'Dom', updatedAt: 't1' })]])]])
  const dir = dirHandle(root)
  const [loaded] = (await readProjects(dir)).projects
  projectsOf(root).set('a.json', json({ id: 'a', title: 'Dom od kolegi', updatedAt: 't2' }))
  await assert.rejects(saveProject(dir, { ...loaded.project, title: 'Mój' }, loaded.file, 't1'), ConflictError)
  assert.equal(JSON.parse(projectsOf(root).get('a.json') as string).title, 'Dom od kolegi')
})

test('projects: Zapisz after a milestone change', async () => {
  const root: Tree = new Map([['projekty', new Map([['a.json', json({ id: 'a', title: 'Dom', updatedAt: 't1', timeline: [{ id: 'koncepcja', style: 'koncepcja' }] })]])]])
  const dir = dirHandle(root)
  const [loaded] = (await readProjects(dir)).projects
  // the milestone write moves the baseline on
  const base = await saveProject(dir, withTimeline(loaded.project, [{ id: 'koncepcja', style: 'koncepcja', done: true }]), loaded.file, loaded.project.updatedAt)
  // "Zapisz" against the old baseline would be a false conflict; against the new one it goes through
  await assert.rejects(saveProject(dir, { ...base, title: 'Dom 2' }, loaded.file, 't1'), ConflictError)
  await saveProject(dir, { ...base, title: 'Dom 2' }, loaded.file, base.updatedAt)
  const onDisk = JSON.parse(projectsOf(root).get('a.json') as string)
  assert.deepEqual([onDisk.title, onDisk.timeline[0].done], ['Dom 2', true])
})

test('storage: Minimal project', async () => {
  const root: Tree = new Map()
  const dir = dirHandle(root)
  await openFolder(dir)
  const p = { ...emptyProject(), title: 'Nowy dom' }
  await saveProject(dir, p, `${p.id}.json`, '')
  const onDisk = JSON.parse(projectsOf(root).get(`${p.id}.json`) as string)
  assert.equal(onDisk.status, 'aktywny')
  assert.deepEqual(onDisk.timeline, [])
  assert.equal(onDisk.branches.sanitarna, '')
  // the same file can't be created twice
  await assert.rejects(saveProject(dir, p, `${p.id}.json`, ''), ConflictError)
})

test('tasks: Add', async () => {
  const root: Tree = new Map()
  const dir = dirHandle(root)
  await openFolder(dir)
  const task = { ...emptyTask('dom-lipowa'), title: 'Rysunki elewacji' }
  await saveTask(dir, task, `${task.id}.json`, '')
  const onDisk = JSON.parse(tasksOf(root).get(`${task.id}.json`) as string)
  assert.deepEqual([onDisk.projectId, onDisk.title, onDisk.status], ['dom-lipowa', 'Rysunki elewacji', 'todo'])
  assert.ok(onDisk.updatedAt)
})

test('tasks: Confirm', async () => {
  const root: Tree = new Map([['zadania', new Map([['t1.json', json({ id: 't1', projectId: 'a', updatedAt: 't1' })]])]])
  await deleteTask(dirHandle(root), 't1.json', 't1')
  assert.equal(tasksOf(root).has('t1.json'), false)
})

test('tasks: Someone else moved the task first', async () => {
  const root: Tree = new Map([['zadania', new Map([['t1.json', json({ id: 't1', projectId: 'a', status: 'todo', updatedAt: 't1' })]])]])
  const dir = dirHandle(root)
  const [loaded] = (await readTasks(dir)).tasks
  const theirs = json({ id: 't1', projectId: 'a', status: 'doing', updatedAt: 't2' })
  tasksOf(root).set('t1.json', theirs)
  await assert.rejects(saveTask(dir, { ...loaded.task, status: 'done' }, loaded.file, 't1'), ConflictError)
  await assert.rejects(deleteTask(dir, loaded.file, 't1'), ConflictError)
  assert.equal(tasksOf(root).get('t1.json'), theirs)
})

test('tasks: Task already deleted', async () => {
  const root: Tree = new Map([['zadania', new Map()]])
  const dir = dirHandle(root)
  const task = { ...emptyTask('a'), id: 't1', title: 'Rysunki', updatedAt: 't1' }
  await assert.rejects(saveTask(dir, task, 't1.json', 't1'), ConflictError)
  await assert.rejects(deleteTask(dir, 't1.json', 't1'), ConflictError)
  assert.equal(tasksOf(root).size, 0)
})

test('tasks: Two copies', async () => {
  const root: Tree = new Map([
    ['zadania', new Map([
      ['t1.json', json({ id: 't1', projectId: 'a', title: 'Rysunki', updatedAt: 'x' })],
      ['t1-LAPTOP.json', json({ id: 't1', projectId: 'a', title: 'Rysunki (kopia)', updatedAt: 'y' })],
    ])],
  ])
  const dir = dirHandle(root)
  const { tasks } = await readTasks(dir)
  assert.deepEqual(tasks.map((l) => [l.file, l.duplicate]), [['t1.json', true], ['t1-LAPTOP.json', true]])
  await deleteTask(dir, 't1-LAPTOP.json', 'y')
  assert.deepEqual((await readTasks(dir)).tasks.map((l) => [l.file, l.duplicate]), [['t1.json', false]])
})

test('storage: Folder from before leaves', async () => {
  const project = json({ id: 'a', title: 'Dom' })
  const task = json({ id: 't1', projectId: 'a' })
  const root: Tree = new Map<string, string | Tree>([
    ['kalka.json', json({ schema: 1, architects: [] })],
    ['projekty', new Map([['a.json', project]])],
    ['zadania', new Map([['t1.json', task]])],
  ])
  await openFolder(dirHandle(root))
  assert.equal(leavesOf(root).size, 0)
  assert.equal(projectsOf(root).get('a.json'), project)
  assert.equal(tasksOf(root).get('t1.json'), task)
})

const leaveFile = (id: string, updatedAt = 'u1', architect = 'Anna Nowak') => json({ id, architect, from: '2026-12-01', to: '2026-12-05', updatedAt })

test('storage: One broken leave file', async () => {
  const root: Tree = new Map([['urlopy', new Map([['l1.json', leaveFile('l1')], ['l2.json', '{ nie json']])]])
  const { leaves, broken } = await readProjects(dirHandle(root))
  assert.deepEqual(leaves.map((l) => l.leave.architect), ['Anna Nowak'])
  assert.deepEqual(broken.map((b) => b.file), ['urlopy/l2.json'])
})

test('leaves: Written file', async () => {
  const root: Tree = new Map()
  const dir = dirHandle(root)
  await openFolder(dir)
  const leave = { ...emptyLeave(), architect: 'Anna Nowak', from: '2026-12-01', to: '2026-12-05' }
  await saveLeave(dir, leave, `${leave.id}.json`, '')
  const onDisk = JSON.parse(leavesOf(root).get(`${leave.id}.json`) as string)
  assert.deepEqual([onDisk.id, onDisk.architect, onDisk.from, onDisk.to], [leave.id, 'Anna Nowak', '2026-12-01', '2026-12-05'])
  assert.ok(onDisk.updatedAt)
})

test('leaves: Confirm', async () => {
  const root: Tree = new Map([['urlopy', new Map([['l1.json', leaveFile('l1')]])]])
  await deleteLeave(dirHandle(root), 'l1.json', 'u1')
  assert.equal(leavesOf(root).has('l1.json'), false)
})

test('leaves: Someone else changed the leave first', async () => {
  const root: Tree = new Map([['urlopy', new Map([['l1.json', leaveFile('l1')]])]])
  const dir = dirHandle(root)
  const [loaded] = (await readLeaves(dir)).leaves
  const theirs = leaveFile('l1', 'u2', 'Jan Kowalski')
  leavesOf(root).set('l1.json', theirs)
  await assert.rejects(saveLeave(dir, { ...loaded.leave, to: '2026-12-08' }, loaded.file, 'u1'), ConflictError)
  await assert.rejects(deleteLeave(dir, loaded.file, 'u1'), ConflictError)
  assert.equal(leavesOf(root).get('l1.json'), theirs)
})

test('leaves: Leave already deleted', async () => {
  const root: Tree = new Map([['urlopy', new Map()]])
  const dir = dirHandle(root)
  const leave = { id: 'l1', architect: 'Anna Nowak', from: '2026-12-01', to: '2026-12-05', updatedAt: 'u1' }
  await assert.rejects(saveLeave(dir, leave, 'l1.json', 'u1'), ConflictError)
  await assert.rejects(deleteLeave(dir, 'l1.json', 'u1'), ConflictError)
  assert.equal(leavesOf(root).size, 0)
})

test('leaves: Two copies', async () => {
  const root: Tree = new Map([['urlopy', new Map([['l1.json', leaveFile('l1', 'x')], ['l1-LAPTOP.json', leaveFile('l1', 'y')]])]])
  const dir = dirHandle(root)
  assert.deepEqual((await readLeaves(dir)).leaves.map((l) => [l.file, l.duplicate]), [['l1.json', true], ['l1-LAPTOP.json', true]])
  await deleteLeave(dir, 'l1-LAPTOP.json', 'y')
  assert.deepEqual((await readLeaves(dir)).leaves.map((l) => [l.file, l.duplicate]), [['l1.json', false]])
})

test('storage: Folder from before meetings', async () => {
  const leave = leaveFile('l1')
  const root: Tree = new Map<string, string | Tree>([
    ['kalka.json', json({ schema: 1, architects: [] })],
    ['projekty', new Map()],
    ['zadania', new Map()],
    ['urlopy', new Map([['l1.json', leave]])],
  ])
  await openFolder(dirHandle(root))
  assert.equal(meetingsOf(root).size, 0)
  assert.equal(leavesOf(root).get('l1.json'), leave)
})

const meetingFile = (id: string, updatedAt = 'u1', title = 'Spotkanie z inwestorem') => json({ id, title, date: '2026-11-14', architect: '', type: 'online', note: '', updatedAt })

test('storage: One broken meeting file', async () => {
  const root: Tree = new Map([['spotkania', new Map([['m1.json', meetingFile('m1')], ['m2.json', '{ nie json']])]])
  const { meetings, broken } = await readProjects(dirHandle(root))
  assert.deepEqual(meetings.map((l) => l.meeting.title), ['Spotkanie z inwestorem'])
  assert.deepEqual(broken.map((b) => b.file), ['spotkania/m2.json'])
})

test('meetings: Written file', async () => {
  const root: Tree = new Map()
  const dir = dirHandle(root)
  await openFolder(dir)
  const meeting = { ...emptyMeeting('p-lipowa', 'Anna Nowak'), title: 'Spotkanie z inwestorem', date: '2026-11-14', start: '10:00', end: '11:30', type: 'online' as const }
  await saveMeeting(dir, meeting, `${meeting.id}.json`, '')
  const onDisk = JSON.parse(meetingsOf(root).get(`${meeting.id}.json`) as string)
  assert.deepEqual(
    [onDisk.projectId, onDisk.date, onDisk.start, onDisk.end, onDisk.architect, onDisk.type],
    ['p-lipowa', '2026-11-14', '10:00', '11:30', 'Anna Nowak', 'online'],
  )
  assert.ok(onDisk.updatedAt)
})

test('meetings: Confirm', async () => {
  const root: Tree = new Map([['spotkania', new Map([['m1.json', meetingFile('m1')]])]])
  await deleteMeeting(dirHandle(root), 'm1.json', 'u1')
  assert.equal(meetingsOf(root).has('m1.json'), false)
})

test('meetings: Someone else changed the meeting first', async () => {
  const root: Tree = new Map([['spotkania', new Map([['m1.json', meetingFile('m1')]])]])
  const dir = dirHandle(root)
  const [loaded] = (await readMeetings(dir)).meetings
  const theirs = meetingFile('m1', 'u2', 'Spotkanie przeniesione')
  meetingsOf(root).set('m1.json', theirs)
  await assert.rejects(saveMeeting(dir, { ...loaded.meeting, end: '12:00' }, loaded.file, 'u1'), ConflictError)
  await assert.rejects(deleteMeeting(dir, loaded.file, 'u1'), ConflictError)
  assert.equal(meetingsOf(root).get('m1.json'), theirs)
})

test('meetings: Meeting already deleted', async () => {
  const root: Tree = new Map([['spotkania', new Map()]])
  const dir = dirHandle(root)
  const meeting = { ...emptyMeeting(), id: 'm1', title: 'Spotkanie', date: '2026-11-14', updatedAt: 'u1' }
  await assert.rejects(saveMeeting(dir, meeting, 'm1.json', 'u1'), ConflictError)
  await assert.rejects(deleteMeeting(dir, 'm1.json', 'u1'), ConflictError)
  assert.equal(meetingsOf(root).size, 0)
})

test('meetings: Two copies', async () => {
  const root: Tree = new Map([['spotkania', new Map([['m1.json', meetingFile('m1', 'x')], ['m1-LAPTOP.json', meetingFile('m1', 'y')]])]])
  const dir = dirHandle(root)
  assert.deepEqual((await readMeetings(dir)).meetings.map((l) => [l.file, l.duplicate]), [['m1.json', true], ['m1-LAPTOP.json', true]])
  await deleteMeeting(dir, 'm1-LAPTOP.json', 'y')
  assert.deepEqual((await readMeetings(dir)).meetings.map((l) => [l.file, l.duplicate]), [['m1.json', false]])
})

test('storage: Sync does not answer', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 5), { name: 'TimeoutError' })
})

test('storage: Slow but healthy folder', async () => {
  const later = <T>(v: T, ms: number) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  assert.equal(await withTimeout(later('dane', 5), 200), 'dane')
  await assert.rejects(withTimeout(Promise.reject(new Error('brak zgody')), 200), { message: 'brak zgody' })
})

/** A fake `fetch` that records each request and answers with `answer(url, init)`; `api/me` answers itself. */
function fakeFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return url === 'api/me' ? Response.json({ email: 'anna@example.com', env: 'acc' }) : answer(url, init)
  }) as typeof fetch
  return { calls, fetcher }
}

test('storage: API save sends the expected updatedAt', async () => {
  const { calls, fetcher } = fakeFetch(() => new Response(null, { status: 204 }))
  const store = await apiStore(fetcher)
  assert.equal(store.name, 'anna@example.com')
  assert.equal(store.env, 'acc')
  const saved = await saveTask(store, { ...emptyTask('a'), id: 't1', title: 'Rysunki', updatedAt: 'u1' }, 't1.json', 'u1')
  const put = calls.at(-1)!
  assert.equal(put.url, 'api/files/zadania/t1.json')
  assert.equal(put.init.method, 'PUT')
  assert.equal(put.init.redirect, 'manual')
  assert.deepEqual(put.init.headers, { 'X-Requested-With': 'XMLHttpRequest', 'x-kalka-expected': 'u1' })
  assert.equal(JSON.parse(put.init.body as string).updatedAt, saved.updatedAt)
  await deleteTask(store, 't1.json', 'u2')
  assert.equal(calls.at(-1)!.init.method, 'DELETE')
  assert.equal((calls.at(-1)!.init.headers as Record<string, string>)['x-kalka-expected'], 'u2')
})

test('storage: API conflict', async () => {
  const store = await apiStore(fakeFetch(() => new Response(null, { status: 409 })).fetcher)
  await assert.rejects(saveProject(store, emptyProject(), 'a.json', ''), ConflictError)
  await assert.rejects(deleteLeave(store, 'l1.json', 'u1'), ConflictError)
})

test('storage: Session ended during work', async () => {
  const answers: (() => Response)[] = [
    () => new Response(null, { status: 401 }),
    () => new Response(null, { status: 403 }),
    () => Object.defineProperty(new Response(null), 'type', { value: 'opaqueredirect' }),
    () => {
      throw new TypeError('Failed to fetch')
    },
  ]
  for (const answer of answers) {
    const store = await apiStore(fakeFetch(answer).fetcher)
    await assert.rejects(saveTask(store, emptyTask('a'), 't1.json', ''), SessionExpiredError)
  }
  await assert.rejects(apiStore(async () => new Response(null, { status: 401 })), SessionExpiredError)
})

test('storage: API errors and missing records', async () => {
  const store = await apiStore(fakeFetch((url) => (url.endsWith('/') ? Response.json([{ file: 't1.json', text: json({ id: 't1', title: 'Rysunki' }) }, { file: 't2.json', text: '{' }]) : new Response('', { status: url.includes('zadania') ? 500 : 404 }))).fetcher)
  assert.equal(await store.read('projekty/a.json'), null)
  const { tasks, broken } = await readTasks(store)
  assert.deepEqual(tasks.map((l) => l.task.title), ['Rysunki'])
  assert.deepEqual(broken.map((b) => b.file), ['zadania/t2.json'])
  await assert.rejects(saveTask(store, emptyTask('a'), 't1.json', ''), /500/)
})

test('storage: Missing kalka.json on the server', async () => {
  const { calls, fetcher } = fakeFetch(() => new Response('', { status: 404 }))
  const settings = await openFolder(await apiStore(fetcher))
  assert.deepEqual(settings, { schema: 1, architects: [], badges: {} })
  assert.deepEqual(calls.map((c) => c.init.method), ['GET', 'GET'])
})

test('storage: Unreadable file in the folder', async () => {
  const root: Tree = new Map([['projekty', new Map([['a.json', json({ id: 'a', title: 'Dom Lipowa' })], ['b.json', '{}']])]])
  const dir = memoryFolder(root)
  // b.json can't be read at all (e.g. cloud-only while offline)
  const projekty = await dir.getDirectoryHandle('projekty')
  const entries = projekty.entries.bind(projekty)
  projekty.entries = async function* () {
    for await (const [name, h] of entries()) {
      yield [name, name === 'b.json' ? { ...h, kind: 'file', getFile: () => Promise.reject(new Error('offline')) } : h]
    }
  } as typeof projekty.entries
  const store = folderStore({ ...dir, getDirectoryHandle: async (n: string) => (n === 'projekty' ? projekty : dir.getDirectoryHandle(n, { create: true })) } as FileSystemDirectoryHandle)
  const read = await readProjects(store)
  assert.deepEqual(read.projects.map((l) => l.project.title), ['Dom Lipowa'])
  assert.deepEqual(read.broken, [{ file: 'b.json', reason: 'offline' }])
})
