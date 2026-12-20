import { OpenAPIHono, createRoute } from '@hono/zod-openapi'
import { swaggerUI } from '@hono/swagger-ui'
import { APP_NAME } from '@shared'
import { healthResponseSchema } from '@shared/schemas/health'
import type { AppEnv } from './env'
import { ApiError } from './lib/http'
import { sessionMiddleware } from './middleware/session'
import { authRoutes } from './features/auth/routes'

const app = new OpenAPIHono<AppEnv>()

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status)
  }
  console.error(err)
  return c.json({ error: { code: 'INTERNAL', message: 'Internal server error' } }, 500)
})

app.use('/api/*', sessionMiddleware)

const health = createRoute({
  method: 'get',
  path: '/api/health',
  responses: {
    200: {
      description: 'OK',
      content: { 'application/json': { schema: healthResponseSchema } },
    },
  },
})

app.openapi(health, (c) => c.json({ ok: true }, 200))

app.route('/', authRoutes)

app.doc('/api/openapi.json', {
  openapi: '3.0.0',
  info: { title: `${APP_NAME} API`, version: '1.0.0' },
})
app.get('/api/docs', swaggerUI({ url: '/api/openapi.json' }))

export default app
