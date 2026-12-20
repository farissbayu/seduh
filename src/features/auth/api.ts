import { apiFetch, ApiError } from '@/lib/api'
import type { AuthResponse, AuthUser } from '@shared/schemas/auth'

export async function loginGoogle(idToken: string): Promise<AuthUser> {
  const data = await apiFetch<AuthResponse>('/auth/google', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  })
  return data.user
}

export async function fetchMe(): Promise<AuthUser | null> {
  try {
    const data = await apiFetch<AuthResponse>('/auth/me')
    return data.user
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null
    throw err
  }
}

export async function logout(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' })
}
