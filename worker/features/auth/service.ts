import { and, eq, isNull, lte } from 'drizzle-orm'
import { sessions, users } from '../../db/schema'
import type { Db } from '../../lib/db'
import type { GoogleClaims } from '../../lib/google'
import { ApiError } from '../../lib/http'
import { auditInsert } from '../audit/service'
import { ulid } from '@shared/ulid'

const DEFAULT_TTL_DAYS = 30
const encoder = new TextEncoder()

export type PublicUser = { id: string; email: string; name: string | null }

export type SessionUser = PublicUser & { idSession: string; expiresAt: Date }

export function toPublicUser(row: { id_user: string; email: string; name: string | null }): PublicUser {
  return { id: row.id_user, email: row.email, name: row.name }
}

export function getSessionTtlDays(raw: string | undefined): number {
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TTL_DAYS
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function createSessionToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

type AuthEnv = { GOOGLE_CLIENT_ID?: string; SESSION_TTL_DAYS?: string }

export async function loginWithGoogle(
  db: Db,
  env: AuthEnv,
  claims: GoogleClaims,
): Promise<{ user: PublicUser; token: string; maxAgeSec: number }> {
  const ttlDays = getSessionTtlDays(env.SESSION_TTL_DAYS)
  const maxAgeSec = Math.round(ttlDays * 86400)
  const token = createSessionToken()
  const tokenHash = await hashToken(token)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + maxAgeSec * 1000)

  const attempt = async (): Promise<PublicUser> => {
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.googleSub, claims.sub))
      .limit(1)

    const userId = existing?.id_user ?? ulid()
    const userStmt = existing
      ? db
          .update(users)
          .set({
            email: claims.email,
            name: claims.name ?? existing.name,
            deletedAt: null,
            deletedBy: null,
            updatedBy: userId,
            updatedAt: now,
          })
          .where(eq(users.id_user, userId))
      : db.insert(users).values({
          id_user: userId,
          googleSub: claims.sub,
          email: claims.email,
          name: claims.name ?? null,
          createdAt: now,
          updatedAt: now,
          createdBy: userId,
          updatedBy: userId,
        })

    await db.batch([
      userStmt,
      db.insert(sessions).values({
        id_session: ulid(),
        user_id: userId,
        tokenHash,
        expiresAt,
        createdAt: now,
      }),
      auditInsert(db, {
        userId,
        action: 'auth.login',
        entityType: 'user',
        entityId: userId,
        before: existing
          ? { email: existing.email, name: existing.name, deletedAt: existing.deletedAt }
          : null,
        after: { email: claims.email, name: claims.name ?? existing?.name ?? null },
        metadata: { provider: 'google' },
        at: now,
      }),
    ])

    return { id: userId, email: claims.email, name: claims.name ?? existing?.name ?? null }
  }

  try {
    const user = await attempt()
    return { user, token, maxAgeSec }
  } catch (err) {
    // Race: dua login bersamaan dengan google_sub baru → unique constraint. Cukup satu retry.
    const message = err instanceof Error ? err.message : String(err)
    if (!/unique/i.test(message)) throw err
    const user = await attempt()
    return { user, token, maxAgeSec }
  }
}

export async function getSessionUser(db: Db, token: string): Promise<SessionUser | null> {
  const tokenHash = await hashToken(token)
  const rows = await db
    .select({
      idSession: sessions.id_session,
      expiresAt: sessions.expiresAt,
      id_user: users.id_user,
      email: users.email,
      name: users.name,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id_user, sessions.user_id))
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(users.deletedAt)))
    .limit(1)

  const row = rows[0]
  if (!row) return null
  if (row.expiresAt.getTime() <= Date.now()) {
    await db.delete(sessions).where(and(eq(sessions.id_session, row.idSession), lte(sessions.expiresAt, new Date())))
    return null
  }
  return {
    idSession: row.idSession,
    id: row.id_user,
    email: row.email,
    name: row.name,
    expiresAt: row.expiresAt,
  }
}

export async function logout(db: Db, token: string | undefined): Promise<void> {
  if (!token) return
  const tokenHash = await hashToken(token)
  const [row] = await db
    .select({ idSession: sessions.id_session, userId: sessions.user_id })
    .from(sessions)
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1)
  if (!row) return
  const now = new Date()
  await db.batch([
    db.delete(sessions).where(eq(sessions.id_session, row.idSession)),
    auditInsert(db, {
      userId: row.userId,
      action: 'auth.logout',
      entityType: 'session',
      entityId: row.idSession,
      at: now,
    }),
  ])
}

export async function getUserById(db: Db, userId: string): Promise<PublicUser | null> {
  const [row] = await db
    .select({ id_user: users.id_user, email: users.email, name: users.name })
    .from(users)
    .where(and(eq(users.id_user, userId), isNull(users.deletedAt)))
    .limit(1)
  return row ? toPublicUser(row) : null
}

export function assertGoogleConfigured(env: AuthEnv): string {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new ApiError(500, 'CONFIG', 'GOOGLE_CLIENT_ID is not configured')
  }
  return env.GOOGLE_CLIENT_ID
}
