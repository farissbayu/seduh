import { OpenAPIHono, createRoute } from '@hono/zod-openapi'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { authResponseSchema, googleLoginRequestSchema, okResponseSchema } from '@shared/schemas/auth'
import { errorResponseSchema } from '@shared/errors'
import type { AppEnv } from '../../env'
import { verifyGoogleIdToken } from '../../lib/google'
import { ApiError } from '../../lib/http'
import { getDb } from '../../lib/db'
import {
  assertGoogleConfigured,
  getUserById,
  loginWithGoogle,
  logout,
} from './service'
import { SESSION_COOKIE } from '../../middleware/session'

export const authRoutes = new OpenAPIHono<AppEnv>()

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'Lax' as const,
  path: '/',
}

const errorContent = {
  'application/json': { schema: errorResponseSchema },
}

const googleLogin = createRoute({
  method: 'post',
  path: '/api/auth/google',
  request: {
    body: {
      content: { 'application/json': { schema: googleLoginRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Logged in',
      content: { 'application/json': { schema: authResponseSchema } },
    },
    400: { description: 'Invalid request', content: errorContent },
    401: { description: 'Invalid token', content: errorContent },
  },
})

authRoutes.openapi(googleLogin, async (c) => {
  const { idToken } = c.req.valid('json')
  const clientId = assertGoogleConfigured(c.env)
  const claims = await verifyGoogleIdToken(idToken, { clientId })
  const { user, token, maxAgeSec } = await loginWithGoogle(getDb(c.env.DB), c.env, claims)
  setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: maxAgeSec })
  return c.json({ user }, 200)
})

const logoutRoute = createRoute({
  method: 'post',
  path: '/api/auth/logout',
  responses: {
    200: {
      description: 'Logged out',
      content: { 'application/json': { schema: okResponseSchema } },
    },
  },
})

authRoutes.openapi(logoutRoute, async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  await logout(getDb(c.env.DB), token)
  deleteCookie(c, SESSION_COOKIE, cookieOptions)
  return c.json({ ok: true }, 200)
})

const meRoute = createRoute({
  method: 'get',
  path: '/api/auth/me',
  responses: {
    200: {
      description: 'Current user',
      content: { 'application/json': { schema: authResponseSchema } },
    },
    401: { description: 'Unauthenticated', content: errorContent },
  },
})

authRoutes.openapi(meRoute, async (c) => {
  const db = getDb(c.env.DB)
  const user = await getUserById(db, c.get('userId'))
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required')
  return c.json({ user }, 200)
})
