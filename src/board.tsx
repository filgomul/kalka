import { render, type ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { formatDate, parseDate, todayIso } from './model.ts'
import { projectIdChoices } from './calendar.ts'
import { t, taskStatusLabels } from './pl.ts'
import { ConflictError, deleteTask, saveTask, SessionExpiredError, type LoadedTask } from './storage.ts'
import { badgeFor, dropNeedsReviewer, emptyTask, needsReviewer, placeAt, prepareTaskForSave, sortTasks, stampDone, doneAtOn, doneDay, TASK_STATUSES, taskState, textOn, type Badge, type Task, type TaskStatus } from './tasks.ts'
import type { Data } from './main.tsx'

type Props = {
  data: Data
  projectId: string
  reloadTasks: () => Promise<void>
}

/** Where a dragged card would land: before the `index`-th other card of the `status` column. */
type DropAt = { status: TaskStatus; index: number }

/**
 * Open-task state, writes and the conflict message, shared by the project board and the "Zadania" tab.
 * `linkTo` gives the dialog a link to the task's project; `pickProject` adds the "projekt" choice (the tab).
 */
export function useTaskEdit(
  data: Data,
  reloadTasks: () => Promise<void>,
  { linkTo, pickProject = false }: { linkTo?: (l: LoadedTask) => { href: string; label: string } | null; pickProject?: boolean } = {},
) {
  // `status` presets the dialog's state (a drop that needs a reviewer); `loaded` stays the task as read
  const [open, setOpen] = useState<{ loaded: LoadedTask; status?: TaskStatus } | null>(null)
  const [error, setError] = useState('')

  /** One column of a project's board, in its order. */
  const column = (projectId: string, s: TaskStatus) => sortTasks(data.tasks.filter((l) => l.task.projectId === projectId && l.task.status === s))

  /** Runs a write; a conflict only shows the message. Tasks are read again either way. */
  async function run(write: () => Promise<unknown>) {
    setError('')
    try {
      await write()
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e
      setError(t.taskConflict)
    } finally {
      await reloadTasks()
    }
  }

  // one file at a time, each with its own check; a conflict stops the rest.
  // doneAt follows the state change against the task as read, whichever view wrote it.
  const persist = (list: LoadedTask[]) =>
    run(async () => {
      const now = new Date().toISOString()
      for (const l of list) {
        const before = data.tasks.find((r) => r.file === l.file)?.task
        await saveTask(data.store, prepareTaskForSave(stampDone(before, l.task, now)), l.file, l.task.updatedAt)
      }
    })

  const failed = (e: unknown) => setError(failMessage(e))

  /** Puts a task at the bottom of `status` on its project's board; nothing when it is already there. */
  function moveTo(l: LoadedTask, status: TaskStatus) {
    if (l.task.status === status) return
    const target = column(l.task.projectId, status)
    persist(placeAt(target, l, target.length, status)).catch(failed)
  }

  /** Saves the dialog; a task that changes column or project (or is new) goes to the bottom of that column. */
  async function saveDialog(before: LoadedTask, task: Task) {
    const isNew = !before.file
    const edited = { ...before, file: before.file || `${task.id}.json`, task }
    if (!isNew && before.task.status === task.status && before.task.projectId === task.projectId) return persist([edited])
    const target = column(task.projectId, task.status).filter((l) => l.file !== before.file)
    return persist(placeAt(target, edited, target.length, task.status))
  }

  return {
    error,
    column,
    persist,
    failed,
    moveTo,
    edit: (loaded: LoadedTask, status?: TaskStatus) => setOpen({ loaded, status }),
    dialog: open && (
      <Portal>
        <TaskDialog
          key={open.loaded.file || open.loaded.task.id}
          loaded={open.loaded}
          status={open.status}
          architects={data.settings.architects}
          link={linkTo?.(open.loaded) ?? null}
          projects={pickProject ? projectIdChoices(data.projects) : null}
          onSave={(task) => saveDialog(open.loaded, task)}
          onRemove={() => run(() => deleteTask(data.store, open.loaded.file, open.loaded.task.updatedAt))}
          // the close event comes a moment later; it must not close a dialog opened since
          onClose={() => setOpen((o) => (o === open ? null : o))}
        />
      </Portal>
    ),
  }
}

/** The "Zadania" section of a saved project. Every change is written at once, apart from the project form. */
export function TaskBoard({ data, projectId, reloadTasks }: Props) {
  const today = todayIso()
  const edit = useTaskEdit(data, reloadTasks)
  const column = (s: TaskStatus) => edit.column(projectId, s)
  const [dragging, setDragging] = useState<LoadedTask | null>(null)
  const [dropAt, setDropAt] = useState<DropAt | null>(null)

  function onDragOver(e: DragEvent, status: TaskStatus) {
    if (!dragging) return
    e.preventDefault()
    // the insertion index among the other cards, from the pointer against each card's middle
    const cards = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.task:not(.dragging)')]
    const i = cards.findIndex((c) => {
      const r = c.getBoundingClientRect()
      return e.clientY < r.top + r.height / 2
    })
    const index = i === -1 ? cards.length : i
    if (dropAt?.status !== status || dropAt.index !== index) setDropAt({ status, index })
  }

  function onDrop(e: DragEvent, status: TaskStatus) {
    e.preventDefault()
    const moved = dragging
    const at = dropAt
    setDragging(null)
    setDropAt(null)
    if (!moved || !at || at.status !== status) return
    if (dropNeedsReviewer(moved.task, status)) return edit.edit(moved, status)
    const list = placeAt(column(status), moved, at.index, status)
    if (list.length) edit.persist(list).catch(edit.failed)
  }

  function onDragLeave(e: DragEvent) {
    const to = e.relatedTarget as Node | null
    if (!to || !(e.currentTarget as HTMLElement).contains(to)) setDropAt(null)
  }

  return (
    <section class="card tasks">
      <div class="section-head">
        <h2>{t.tasks}</h2>
        <span class="muted">{t.tasksHint}</span>
        <button type="button" onClick={() => edit.edit({ task: emptyTask(projectId), file: '', duplicate: false })}>+ {t.addTask}</button>
      </div>
      {edit.error && <ErrorLine text={edit.error} />}
      <div class="board">
        {TASK_STATUSES.map((status) => {
          const cards = column(status)
          const target = dropAt?.status === status ? dropAt.index : -1
          const others = cards.filter((l) => l !== dragging).length
          let k = 0 // index among the cards that are not being dragged
          return (
            <div
              key={status}
              class="col"
              data-status={status}
              data-over={target !== -1 || undefined}
              onDragOver={(e) => onDragOver(e, status)}
              onDragLeave={onDragLeave}
              onDrop={(e) => onDrop(e, status)}
            >
              <h3>{taskStatusLabels[status]} <span class="count">{cards.length}</span></h3>
              {cards.map((l) => {
                const isDragged = l === dragging
                const n = isDragged ? -1 : k++
                // a line above the card the drop lands before, or below the last card for the bottom
                const drop = n === -1 ? undefined : n === target ? 'before' : n === others - 1 && target === others ? 'after' : undefined
                return (
                  <Card
                    key={l.file}
                    loaded={l}
                    data={data}
                    today={today}
                    drop={drop}
                    dragged={isDragged}
                    onOpen={() => edit.edit(l)}
                    onDragStart={() => setDragging(l)}
                    onDragEnd={() => {
                      setDragging(null)
                      setDropAt(null)
                    }}
                  />
                )
              })}
            </div>
          )
        })}
      </div>
      {edit.dialog}
    </section>
  )
}

type CardProps = {
  loaded: LoadedTask
  data: Data
  today: string
  drop?: 'before' | 'after'
  dragged: boolean
  onOpen: () => void
  onDragStart: () => void
  onDragEnd: () => void
}

function Card({ loaded: { task, file, duplicate }, data, today, drop, dragged, onOpen, onDragStart, onDragEnd }: CardProps) {
  const late = taskState(task, today) === 'overdue'
  const urgent = !!task.urgent && task.status !== 'done'
  return (
    <button
      type="button"
      class={'task' + (urgent ? ' urgent' : '') + (dragged ? ' dragging' : '')}
      draggable
      data-drop={drop}
      onClick={onOpen}
      onDragStart={(e) => {
        e.dataTransfer!.setData('text/plain', file)
        e.dataTransfer!.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
    >
      <span class="grip" aria-hidden="true" />
      {task.urgent && <span class="urgent-corner" role="img" aria-label={t.urgent} title={t.urgent} />}
      <span class="task-title">{task.title}</span>
      {duplicate && <span class="badge">{t.syncConflict}: {file}</span>}
      {(task.due || hasPeople(task)) && (
        <span class="task-foot">
          <span class={late ? 'date late' : 'date'}>
            {formatDate(task.due)}
            {late && <> · {t.overdue}</>}
          </span>
          <People task={task} badges={data.settings.badges} />
        </span>
      )}
    </button>
  )
}

/** The reviewer a card shows: only while the task waits for a check. */
const shownReviewer = (task: Task) => (task.status === 'review' ? task.reviewer : '')

export const hasPeople = (task: Task) => !!(task.assignee || shownReviewer(task))

/** The assignee's circle and, in "Do weryfikacji", the reviewer's with a check mark; both hover as the pair. */
export function People({ task, badges }: { task: Task; badges: Record<string, Badge> }) {
  const reviewer = shownReviewer(task)
  const title = reviewer ? t.people(task.assignee, reviewer) : task.assignee
  const circle = (name: string, reviews: boolean) => {
    const b = badgeFor(badges, name)
    return (
      <span class={reviews ? 'avatar reviewer' : 'avatar'} style={{ background: b.color, color: textOn(b.color) }} title={title}>
        {b.initials}
      </span>
    )
  }
  return (
    <>
      {task.assignee && circle(task.assignee, false)}
      {reviewer && circle(reviewer, true)}
    </>
  )
}

type DialogProps = {
  loaded: LoadedTask
  /** the state the draft starts in, when not the task's own */
  status?: TaskStatus
  architects: string[]
  link: { href: string; label: string } | null
  /** project choices ("bez projektu" comes first); null keeps the task's project */
  projects: { id: string; label: string }[] | null
  onSave: (task: Task) => Promise<void>
  onRemove: () => Promise<void>
  onClose: () => void
}

type Precision = 'day' | 'month'

function TaskDialog({ loaded, status, architects, link, projects, onSave, onRemove, onClose }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  // with a project choice, a project that is gone shows (and is saved) as none
  const [draft, setDraft] = useState<Task>(() => ({
    ...loaded.task,
    status: status ?? loaded.task.status,
    ...(projects && !projects.some((p) => p.id === loaded.task.projectId) && { projectId: '' }),
  }))
  const [precision, setPrecision] = useState<Precision>(parseDate(loaded.task.due)?.precision ?? 'day')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const isNew = !loaded.file
  const set = (patch: Partial<Task>) => setDraft((d) => ({ ...d, ...patch }))
  // a person no longer in kalka.json stays selectable for the task that names them
  const choices = (name: string) => (name && !architects.includes(name) ? [...architects, name] : architects)

  useEffect(() => ref.current?.showModal(), [])

  async function act(e: Event | null, action: () => Promise<void>) {
    e?.preventDefault()
    setBusy(true)
    setError('')
    try {
      await action()
      ref.current?.close()
    } catch (err) {
      setError(failMessage(err))
      setBusy(false)
    }
  }

  const save = (e: Event) => {
    if (!draft.title.trim()) {
      e.preventDefault()
      return setError(t.taskTitleRequired)
    }
    if (needsReviewer(draft)) {
      e.preventDefault()
      return setError(t.reviewerRequired)
    }
    act(e, () => onSave(draft))
  }

  const remove = () => {
    if (confirm(t.confirmRemove(loaded.task.title))) act(null, onRemove)
  }

  return (
    <dialog ref={ref} class={draft.urgent ? 'task-dialog flagged' : 'task-dialog'} onClose={onClose}>
      <form onSubmit={save}>
        <div class="dialog-top">
          <h2>{isNew ? t.newTask : t.task}</h2>
          <button type="button" class="flag" aria-pressed={!!draft.urgent} onClick={() => set({ urgent: draft.urgent ? undefined : true })}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 15V2" /><path class="cloth" d="M3 2.5h9l-2 3 2 3H3" /></svg>
            {t.urgent}
          </button>
        </div>
        {link && <p class="dialog-link">{t.project}: <a href={link.href}>{link.label}</a></p>}
        {projects && (
          <label>
            {t.colProject}
            <select value={draft.projectId} onChange={(e) => set({ projectId: e.currentTarget.value })}>
              <option value="">{t.noProject}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
        )}
        <label>
          {t.taskTitle} *
          <input aria-required="true" value={draft.title} onInput={(e) => set({ title: e.currentTarget.value })} />
        </label>
        <label>
          {t.description}
          <textarea rows={4} value={draft.description} onInput={(e) => set({ description: e.currentTarget.value })} />
        </label>
        <label>
          {t.reviewNote}
          <textarea rows={2} value={draft.reviewNote} onInput={(e) => set({ reviewNote: e.currentTarget.value })} />
        </label>
        <div class="dialog-row">
          <fieldset class="milestone">
            <legend>{t.due}</legend>
            <input
              type={precision === 'day' ? 'date' : 'month'}
              aria-label={t.due}
              value={draft.due ?? ''}
              onInput={(e) => set({ due: e.currentTarget.value })}
            />
            <select
              aria-label={`${t.due}: ${t.day} / ${t.month}`}
              value={precision}
              onChange={(e) => {
                const to = e.currentTarget.value as Precision
                setPrecision(to)
                // a month keeps its year and month; a day can't be guessed from a month
                set({ due: to === 'month' ? (draft.due ?? '').slice(0, 7) : '' })
              }}
            >
              <option value="day">{t.day}</option>
              <option value="month">{t.month}</option>
            </select>
          </fieldset>
          <label>
            {t.assignee}
            <select value={draft.assignee} onChange={(e) => set({ assignee: e.currentTarget.value })}>
              <option value=""></option>
              {choices(draft.assignee).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label>
            {t.reviewer}
            <select value={draft.reviewer} onChange={(e) => set({ reviewer: e.currentTarget.value })}>
              <option value=""></option>
              {choices(draft.reviewer).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label>
            {t.taskState}
            <select value={draft.status} onChange={(e) => set({ status: e.currentTarget.value as TaskStatus })}>
              {TASK_STATUSES.map((s) => <option key={s} value={s}>{taskStatusLabels[s]}</option>)}
            </select>
          </label>
        </div>
        {draft.status === 'done' && (
          <label class="done-date">
            {t.doneDate}
            {/* untouched, the completion time stays as read; a task becoming done gets the time of the save */}
            <input
              type="date"
              required
              max={todayIso()}
              value={draft.doneAt || loaded.task.status === 'done' ? doneDay(draft) : todayIso()}
              onInput={(e) => e.currentTarget.value && set({ doneAt: doneAtOn(e.currentTarget.value) })}
            />
          </label>
        )}
        {architects.length === 0 && <small class="hint">{t.noArchitects}</small>}
        <div class="dialog-actions">
          {error && <ErrorLine text={error} />}
          {!isNew && <button type="button" class="danger" disabled={busy} onClick={remove}>{t.remove}</button>}
          <button type="button" onClick={() => ref.current?.close()}>{t.cancel}</button>
          <button class="primary" type="submit" disabled={busy}>{busy ? t.saving : t.save}</button>
        </div>
      </form>
    </dialog>
  )
}

/** Why a write failed: the session message when the sign-in ended, otherwise `t.saveFailed` and the reason. */
export const failMessage = (e: unknown) => (e instanceof SessionExpiredError ? t.sessionExpired : `${t.saveFailed} ${(e as Error).message}`)

/** An error line; the session message links to the app in a new tab, to sign in there and save again here. */
export function ErrorLine({ text }: { text: string }) {
  return (
    <p class="error" role="alert">
      {text}
      {text === t.sessionExpired && <> <a href={location.href.split('#')[0]} target="_blank">{t.loginNewTab}</a></>}
    </p>
  )
}

/** Renders `children` into a div on <body>, so the dialog's form is not nested in the project form. */
export function Portal({ children }: { children: ComponentChildren }) {
  const [el] = useState(() => document.createElement('div'))
  // Layout effects, not effects: Preact runs a still-pending effect at the start of the
  // component's next render, and a nested render() there breaks the outer render's hooks
  // (seen when the form re-renders before the next frame, e.g. after a milestone write).
  useLayoutEffect(() => {
    document.body.append(el)
    // unmounting happens inside the outer render, so the inner one is torn down just after it
    return () => queueMicrotask(() => {
      render(null, el)
      el.remove()
    })
  }, [])
  useLayoutEffect(() => render(children, el))
  return null
}
