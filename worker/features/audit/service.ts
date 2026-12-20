import { auditLogs } from '../../db/schema'
import { ulid } from '@shared/ulid'
import type { Db } from '../../lib/db'

const SENSITIVE_KEYS = new Set([
  'token',
  'tokenHash',
  'token_hash',
  'idToken',
  'id_token',
  'password',
  'secret',
  'cookie',
])

function redact(value: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!value) return null
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key)) continue
    out[key] = val && typeof val === 'object' && !Array.isArray(val)
      ? redact(val as Record<string, unknown>)
      : val
  }
  return out
}

export function auditInsert(
  db: Db,
  input: {
    userId: string | null
    action: string
    entityType: string
    entityId?: string | null
    before?: Record<string, unknown> | null
    after?: Record<string, unknown> | null
    metadata?: Record<string, unknown> | null
    at?: Date
  },
) {
  return db.insert(auditLogs).values({
    id_audit_log: ulid(),
    user_id: input.userId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    before: redact(input.before),
    after: redact(input.after),
    metadata: redact(input.metadata),
    createdAt: input.at ?? new Date(),
  })
}
