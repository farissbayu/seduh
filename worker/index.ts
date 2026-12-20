import { OpenAPIHono, createRoute } from '@hono/zod-openapi'
import { swaggerUI } from '@hono/swagger-ui'
import { APP_NAME } from '@shared'
import { healthResponseSchema } from '@shared/schemas/health'

const app = new OpenAPIHono()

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

app.doc('/api/openapi.json', {
  openapi: '3.0.0',
  info: { title: `${APP_NAME} API`, version: '1.0.0' },
})
app.get('/api/docs', swaggerUI({ url: '/api/openapi.json' }))

export default app
