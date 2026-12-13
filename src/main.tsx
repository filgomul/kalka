import { render, type ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { t } from './pl.ts'
import { parseSort, sortParam, todayIso, type Filter, type Sort } from './model.ts'
import {
  apiStore,
  folderStore,
  hasAccess,
  isSupported,
  LOAD_TIMEOUT_MS,
  openFolder,
  pickFolder,
  readLeaves,
  readMeetings,
  readProjects,
  readTasks,
  rememberedFolder,
  reopenFolder,
  SessionExpiredError,
  type ReadResult,
  type Settings,
  type Store,
  withTimeout,
} from './storage.ts'
import { ProjectList } from './list.tsx'
import { ProjectForm } from './form.tsx'
import { CalendarView } from './calendar-view.tsx'
import { Deadlines } from './deadlines.tsx'
import { LeavesView } from './leaves-view.tsx'
import { MeetingsView } from './meetings-view.tsx'
import { TasksView } from './tasks-view.tsx'
import './style.css'

export type Data = { store: Store; settings: Settings } & ReadResult

// Routes live in the hash: #/kalendarz?a=&s=&p=&k=&m= (the start view), #/projekty?a=&s=&q=&y=&o=, #/terminy?a=&s=&p=,
// #/zadania?a=&s=&n=, #/spotkania?a=&j=, #/urlopy?a=, #/nowy and #/projekt/<file>. The query holds the filters; z= on a form link
// names the view to go back to.

/** The calendar is the start view: an empty path becomes #/kalendarz, keeping the query. */
function startView(hash: string): string {
  const [path, query] = hash.split('?')
  return path === '' || path === '/' ? '/kalendarz' + (query !== undefined ? '?' + query : '') : hash
}

/** The current hash, with an empty path replaced in the address bar by the start view. */
function currentHash(): string {
  const hash = location.hash.slice(1)
  const to = startView(hash)
  if (to !== hash) history.replaceState(null, '', '#' + to)
  return to
}

function useRoute() {
  const [hash, setHash] = useState(currentHash)
  useEffect(() => {
    const on = () => setHash(currentHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const [path, query = ''] = hash.split('?')
  const params = new URLSearchParams(query)
  const filter: Filter = { architect: params.get('a') ?? '', status: params.get('s') ?? '', q: params.get('q') ?? '', type: params.get('y') ?? '' }
  const go = (to: string, replace = false) => {
    to = startView(to)
    if (replace) history.replaceState(null, '', '#' + to)
    else location.hash = to
    setHash(to)
  }
  return { path, query: query ? '?' + query : '', params, filter, go }
}

const qs = (p: URLSearchParams) => (p.size ? '?' + p : '')
const VIEWS = ['kalendarz', 'projekty', 'terminy', 'zadania', 'spotkania', 'urlopy']

// ?demo (before the hash, so routes keep it) opens made-up data in memory instead of the folder
const demo = new URLSearchParams(location.search).has('demo')
// the server version (vite build --mode api): data from the API behind the sign-in, no folder
const api = import.meta.env.MODE === 'api'
const serverError = (e: unknown) => (e instanceof SessionExpiredError ? t.sessionExpired : `${t.serverFailed} (${(e as Error).message})`)
const demoLink = <a class="demo-link" href="?demo">{t.demoLink}</a>

function App() {
  const route = useRoute()
  const [remembered, setRemembered] = useState<FileSystemDirectoryHandle | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // the server's environment (`acc` shows a banner); '' in the folder version and the demo
  const [env, setEnv] = useState('')
  // true until we know whether the remembered folder opens without a click, or the demo or the server data is loaded
  const [checking, setChecking] = useState(() => demo || api || isSupported())
  // set by "Wybierz folder Kalka": a remembered folder that answers after that is ignored
  const picked = useRef(false)

  useEffect(() => {
    if (demo) {
      // a separate chunk, never fetched outside the demo
      import('./demo.ts')
        .then((m) => load(folderStore(m.demoFolder(todayIso()))))
        .catch((e) => setError(`${t.loadFailed} (${(e as Error).message})`))
        .finally(() => setChecking(false))
      return
    }
    if (api) {
      apiStore()
        .then((store) => {
          setEnv(store.env)
          return load(store)
        })
        .catch((e) => setError(serverError(e)))
        .finally(() => setChecking(false))
      return
    }
    if (!isSupported()) return
    ;(async () => {
      // the IndexedDB lookup and the permission check can hang as well, so they get the same limit
      const dir = await withTimeout(rememberedFolder(), LOAD_TIMEOUT_MS)
      if (dir && (await withTimeout(hasAccess(dir), LOAD_TIMEOUT_MS))) await loadRemembered(dir)
      else setRemembered(dir ?? null)
    })()
      .catch(fail)
      .finally(() => setChecking(false))
  }, [])

  if (!isSupported() && !demo && !api) return <Screen><p>{t.unsupported}</p>{demoLink}</Screen>

  async function read(store: Store): Promise<Data> {
    const settings = await openFolder(store)
    return { store, settings, ...(await readProjects(store)) }
  }

  async function load(store: Store) {
    setData(await read(store))
  }

  // a stuck sync client never answers: after the limit offer picking the folder again,
  // but still open with the data if the read finishes before the user clicks
  async function loadRemembered(dir: FileSystemDirectoryHandle) {
    const reading = read(folderStore(dir))
    try {
      setData(await withTimeout(reading, LOAD_TIMEOUT_MS))
    } catch (e) {
      if ((e as Error).name !== 'TimeoutError') throw e
      setError(t.folderNotAnswering)
      setRemembered(null)
      reading.then(
        (late) => {
          if (picked.current) return
          setError('')
          setData(late)
        },
        () => {},
      )
    }
  }

  function fail(e: unknown) {
    // closing the picker is not an error
    if ((e as Error).name === 'AbortError') return
    setError((e as Error).name === 'TimeoutError' ? t.folderNotAnswering : `${t.folderUnavailable} (${(e as Error).message})`)
    setRemembered(null)
  }

  async function open(how: 'pick' | 'reopen') {
    setBusy(true)
    setError('')
    try {
      if (how === 'pick') {
        picked.current = true
        await load(folderStore(await pickFolder()))
      } else {
        await reopenFolder(remembered!)
        await loadRemembered(remembered!)
      }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <Screen>
        {error && <p class="error">{error}</p>}
        {checking ? (
          <p class="muted">{t.loading}</p>
        ) : demo ? null : api ? (
          <button class="primary" onClick={() => location.reload()}>{t.reload}</button>
        ) : remembered ? (
          <button class="primary" disabled={busy} onClick={() => open('reopen')}>{t.openFolder}</button>
        ) : (
          <>
            <p>{t.pickHint}</p>
            <button class="primary" disabled={busy} onClick={() => open('pick')}>{t.pickFolder}</button>
            {demoLink}
          </>
        )}
      </Screen>
    )
  }

  // back to the view the form was opened from, with its filters
  const back = () => {
    const p = new URLSearchParams(route.params)
    const z = p.get('z') ?? ''
    p.delete('z')
    p.delete('t')
    route.go('/' + (VIEWS.includes(z) ? z : 'kalendarz') + qs(p))
  }
  const saved = async () => {
    await load(data.store)
    back()
  }
  // after a milestone change: everything is read again without leaving the form, whose draft lives in its own state
  const reloadProjects = () => load(data.store)
  // after a task change: only zadania/ is read again, so an open project draft is kept
  const reloadTasks = async () => {
    const { tasks, broken } = await readTasks(data.store)
    setData((d) => d && { ...d, tasks, broken: [...d.broken.filter((b) => !b.file.startsWith('zadania/')), ...broken] })
  }
  // after a meeting change: only spotkania/ is read again, so an open project draft is kept
  const reloadMeetings = async () => {
    const { meetings, broken } = await readMeetings(data.store)
    setData((d) => d && { ...d, meetings, broken: [...d.broken.filter((b) => !b.file.startsWith('spotkania/')), ...broken] })
  }
  // after a leave change: only urlopy/ is read again
  const reloadLeaves = async () => {
    const { leaves, broken } = await readLeaves(data.store)
    setData((d) => d && { ...d, leaves, broken: [...d.broken.filter((b) => !b.file.startsWith('urlopy/')), ...broken] })
  }
  // the form keeps the tab of the view it was opened from
  const view = route.path === '/nowy' || route.path.startsWith('/projekt/') ? (route.params.get('z') ?? '') : route.path.slice(1)
  const tabQuery = qs(new URLSearchParams([...route.params].filter(([k]) => k === 'a' || k === 's')))

  let content
  if (route.path === '/nowy') {
    content = <ProjectForm key={'nowy-' + (route.params.get('t') ?? '')} data={data} loaded={null} template={route.params.get('t')} onSaved={saved} onCancel={back} reloadProjects={reloadProjects} reloadTasks={reloadTasks} reloadMeetings={reloadMeetings} />
  } else if (route.path.startsWith('/projekt/')) {
    const file = decodeURIComponent(route.path.slice('/projekt/'.length))
    const loaded = data.projects.find((p) => p.file === file)
    content = loaded ? (
      <ProjectForm key={file} data={data} loaded={loaded} onSaved={saved} onCancel={back} reloadProjects={reloadProjects} reloadTasks={reloadTasks} reloadMeetings={reloadMeetings} />
    ) : (
      <main><p>{t.notFound}</p><a href={'#/projekty' + route.query}>{t.back}</a></main>
    )
  } else if (route.path === '/kalendarz' || route.path === '/terminy' || route.path === '/zadania' || route.path === '/spotkania' || route.path === '/urlopy') {
    const props = { data, params: route.params, onParams: (p: URLSearchParams) => route.go(route.path + qs(p), true) }
    content =
      route.path === '/kalendarz' ? <CalendarView {...props} reloadLeaves={reloadLeaves} reloadMeetings={reloadMeetings} />
      : route.path === '/zadania' ? <TasksView {...props} reloadTasks={reloadTasks} />
      : route.path === '/spotkania' ? <MeetingsView {...props} reloadMeetings={reloadMeetings} />
      : route.path === '/urlopy' ? <LeavesView {...props} reloadLeaves={reloadLeaves} />
      : <Deadlines {...props} />
  } else if (route.path === '/projekty') {
    const sort = parseSort(route.params.get('o'))
    const show = (f: Filter, s: Sort) => {
      const p = new URLSearchParams()
      if (f.architect) p.set('a', f.architect)
      if (f.status) p.set('s', f.status)
      if (f.q) p.set('q', f.q)
      if (f.type) p.set('y', f.type)
      if (sortParam(s)) p.set('o', sortParam(s))
      route.go('/projekty' + qs(p), true)
    }
    content = (
      <ProjectList
        data={data}
        filter={route.filter}
        sort={sort}
        query={route.query}
        onFilter={(f) => show(f, sort)}
        onSort={(s) => show(route.filter, s)}
        onRefresh={() =>
          load(data.store).catch((e) => {
            setData(null)
            setRemembered(null)
            setError(api ? serverError(e) : `${t.folderUnavailable} (${(e as Error).message})`)
          })
        }
      />
    )
  } else {
    content = <main><p>{t.notFound}</p><a href={'#/kalendarz' + tabQuery}>{t.back}</a></main>
  }

  return (
    <>
      <header class="top">
        <a class="brand" href={'#/kalendarz' + tabQuery}>{t.appName}</a>
        <nav class="tabs">
          {[['kalendarz', t.calendar], ['projekty', t.projects], ['terminy', t.deadlines], ['zadania', t.tasks], ['spotkania', t.meetings], ['urlopy', t.leaves]].map(([v, label]) => (
            <a key={v} class="tab" href={`#/${v}${tabQuery}`} aria-current={view === v ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        <span class="folder" title={api && !demo ? t.signedIn : t.folder}>{data.store.name}</span>
        {api && !demo && <a class="logout" href="/cdn-cgi/access/logout">{t.logout}</a>}
      </header>
      {demo && (
        <div class="notice">
          <p class="demo">
            {t.demoBanner} {!isSupported() && !api && t.demoBrowser} <a href={location.pathname}>{t.demoExit}</a>
          </p>
        </div>
      )}
      {env === 'acc' && (
        <div class="notice">
          <p class="demo">{t.accBanner}</p>
        </div>
      )}
      {data.broken.length > 0 && (
        <div class="notice">
          <div class="error">
            {t.brokenFiles}
            <ul>{data.broken.map((b) => <li key={b.file}>{b.file}: {b.reason}</li>)}</ul>
          </div>
        </div>
      )}
      {content}
    </>
  )
}

/** Start, no-folder and unsupported-browser screens. */
function Screen({ children }: { children: ComponentChildren }) {
  return (
    <main class="screen">
      <div class="card">
        <h1 class="brand">{t.appName}</h1>
        <p class="tagline">{t.tagline}</p>
        {children}
      </div>
    </main>
  )
}

render(<App />, document.getElementById('app')!)
