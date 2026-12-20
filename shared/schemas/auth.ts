import { z } from 'zod'

export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
})
export type AuthUser = z.infer<typeof authUserSchema>

export const googleLoginRequestSchema = z.object({ idToken: z.string().min(1) })
export const authResponseSchema = z.object({ user: authUserSchema })
export type AuthResponse = z.infer<typeof authResponseSchema>

export const okResponseSchema = z.object({ ok: z.boolean() })
