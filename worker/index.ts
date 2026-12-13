// Kalka API: file-style paths over the D1 tables, one slice per kind of record; identity from Access.

import { identity, type Ctx } from './auth.ts'
import { err, json, readBody, type Env } from './http.ts'
import { settings } from './architects/architects.ts'
import * as projects from './projects/projects.ts'
import * as tasks from './tasks/tasks.ts'
import * as leaves from './leaves/leaves.ts'
import * as meetings from './meetings/meetings.ts'

const SLICES = { projekty: projects, zadania: tasks, urlopy: leaves, spotkania: meetings }
const FILE = /^[A-Za-z0-9._-]+\.json$/

async function route(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const email = await identity(request, env, ctx)
  if (!email) return err(401, 'unauthorized')

  const { pathname } = new URL(request.url)
  const method = request.method
  if (pathname === '/api/me' && method === 'GET') return json({ email, env: env.ENV })
  if (!pathname.startsWith('/api/files/')) return err(404, 'not found')
  const path = pathname.slice('/api/files/'.length)
  if (path === 'kalka.json') return settings(env.DB, method)

  const [dir, file, ...rest] = path.split('/')
  const slice = Object.hasOwn(SLICES, dir) ? SLICES[dir as keyof typeof SLICES] : undefined
  if (!slice || file === undefined || rest.length) return err(404, 'not found')
  if (file === '') return method === 'GET' ? slice.list(env.DB) : err(404, 'not found')
  if (!FILE.test(file)) return err(404, 'not found')
  const expected = request.headers.get('x-kalka-expected') ?? ''

  if (method === 'PUT') {
    const text = await readBody(request)
    return text === null ? err(400, 'bad request') : slice.put(env.DB, file, text, expected)
  }
  if (method === 'DELETE') return slice.remove(env.DB, file, expected)
  return err(404, 'not found') // the app reads single files only for kalka.json
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    try {
      return await route(request, env, ctx)
    } catch {
      return err(500, 'server error') // no detail: bodies and SQL never leave the Worker
    }
  },
}
