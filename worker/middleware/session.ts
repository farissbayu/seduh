import type { Context, Next } from 'hono'
import { getCookie } from 'hono/cookie'
import type { AppEnv } from '../env'
import { getDb } from '../lib/db'
import { ApiError } from '../lib/http'
import { getSessionUser } from '../features/auth/service'

export const SESSION_COOKIE = 'seduh_session'

const PUBLIC_ROUTES = new Set([
  'GET /api/health',
  'GET /api/openapi.json',
  'GET /api/docs',
  'POST /api/auth/google',
  'POST /api/auth/logout',
])

export async function sessionMiddleware(c: Context<AppEnv>, next: Next) {
  if (PUBLIC_ROUTES.has(`${c.req.method} ${c.req.path}`)) return next()

  const token = getCookie(c, SESSION_COOKIE)
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required')

  const user = await getSessionUser(getDb(c.env.DB), token)
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required')

  c.set('userId', user.id)
  return next()
}
