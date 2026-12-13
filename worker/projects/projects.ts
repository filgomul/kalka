// Projects: projekty/<id>.json <-> a `projects` row and its `milestones` rows in order.

import { BRANCHES, normalize, type Milestone, type Project } from '../../src/model.ts'
import { architectIds } from '../architects/architects.ts'
import type { D1Database } from '../http.ts'
import { bad, checkTypes, listed, rawRecord, remove as removeRow, save, writeRow, type Row } from '../record.ts'

const TEXT = ['title', 'type', 'status', 'leadArchitect', 'notes', 'investor', 'investorPhone', 'investorEmail', 'plot', 'officeContact', 'updatedAt']
const TYPES = { ...Object.fromEntries(TEXT.map((k) => [k, 'string' as const])), lp: 'int', location: 'object', branches: 'object', timeline: 'array' } as const
const MILESTONE = { title: 'string', date: 'string', done: 'boolean', confirmed: 'boolean' } as const

/** A project file as the app reads it (older files converted); throws naming the field. */
export function parse(text: string, file: string): Project {
  const raw = rawRecord(text, file, TYPES)
  if (raw.location) checkTypes(raw.location, { city: 'string', address: 'string' }, 'location.')
  if (raw.branches) checkTypes(raw.branches, Object.fromEntries(BRANCHES.map((b) => [b, 'string' as const])), 'branches.')
  raw.timeline?.forEach((m: unknown, i: number) => {
    if (typeof m === 'object' && m !== null) checkTypes(m, MILESTONE, `timeline[${i}].`)
  })
  return normalize(raw as Parameters<typeof normalize>[0])
}

const milestone = (m: Row): Milestone => ({
  id: m.id,
  style: m.style,
  ...(m.title !== null && { title: m.title }),
  ...(m.date !== null && { date: m.date }),
  ...(m.done ? { done: true } : {}),
  ...(m.confirmed ? { confirmed: true } : {}),
})

function toJson(r: Row, milestones: Row[]): Project {
  const p: Project = {
    id: r.id,
    title: r.title,
    type: r.type,
    location: { city: r.city, address: r.address },
    leadArchitect: r.lead ?? '',
    status: r.status,
    timeline: milestones.map(milestone),
    branches: {
      konstrukcja: r.konstrukcja,
      sanitarna: r.sanitarna,
      elektryczna: r.elektryczna,
      drogowa: r.drogowa,
      ppoz: r.ppoz,
      bhpSanepid: r.bhp_sanepid,
    },
    notes: r.notes,
    investor: r.investor,
    investorPhone: r.investor_phone,
    investorEmail: r.investor_email,
    plot: r.plot,
    officeContact: r.office_contact,
    updatedAt: r.updated_at,
  }
  if (r.lp !== null) p.lp = r.lp
  return p
}

/** Projects and milestones in one batch, so a save in between cannot pair new milestones with an old `updatedAt`. */
export async function list(db: D1Database): Promise<Response> {
  const [projects, milestones] = await db.batch<Row>([
    db.prepare(
      `SELECT p.*, a.name AS lead FROM projects p LEFT JOIN architects a ON a.id = p.lead_architect_id
       WHERE p.deleted_at IS NULL ORDER BY p.id`,
    ),
    db.prepare(
      `SELECT m.* FROM milestones m JOIN projects p ON p.id = m.project_id
       WHERE p.deleted_at IS NULL ORDER BY m.project_id, m.position`,
    ),
  ])
  const byProject = new Map<string, Row[]>()
  for (const m of milestones.results) byProject.set(m.project_id, [...(byProject.get(m.project_id) ?? []), m])
  return listed(projects.results.map((r) => toJson(r, byProject.get(r.id) ?? [])))
}

// Statements 2+ do nothing unless statement 1 wrote this request's token.
const GUARD = 'EXISTS (SELECT 1 FROM projects WHERE id = ?1 AND save_token = ?2)'

/** The project row and its whole milestone list in one batch; a refused save changes neither. */
export async function put(db: D1Database, file: string, text: string, expected: string): Promise<Response> {
  let p: Project
  try {
    p = parse(text, file)
  } catch {
    return bad()
  }
  const ids = await architectIds(db, [p.leadArchitect])
  if (!ids) return bad()
  const token = crypto.randomUUID()
  const row = {
    id: p.id,
    lp: p.lp ?? null,
    title: p.title,
    type: p.type,
    status: p.status,
    city: p.location.city,
    address: p.location.address,
    lead_architect_id: ids[0],
    notes: p.notes,
    konstrukcja: p.branches.konstrukcja,
    sanitarna: p.branches.sanitarna,
    elektryczna: p.branches.elektryczna,
    drogowa: p.branches.drogowa,
    ppoz: p.branches.ppoz,
    bhp_sanepid: p.branches.bhpSanepid,
    investor: p.investor,
    investor_phone: p.investorPhone,
    investor_email: p.investorEmail,
    plot: p.plot,
    office_contact: p.officeContact,
    updated_at: p.updatedAt,
    save_token: token,
  }
  return save(db, [
    writeRow(db, 'projects', row, expected),
    db.prepare(`DELETE FROM milestones WHERE project_id = ?1 AND ${GUARD}`).bind(p.id, token),
    ...p.timeline.map((m, i) =>
      db
        .prepare(
          `INSERT INTO milestones (project_id, position, id, style, title, date, confirmed, done)
           SELECT ?1, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE ${GUARD}`,
        )
        .bind(p.id, token, i, m.id, m.style, m.title ?? null, m.date ?? null, m.confirmed ? 1 : 0, m.done ? 1 : 0),
    ),
  ])
}

export const remove = (db: D1Database, file: string, expected: string) => removeRow(db, 'projects', file, expected)
