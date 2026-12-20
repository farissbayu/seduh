import { ApiError } from './http'

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISS = new Set(['accounts.google.com', 'https://accounts.google.com'])
const CLOCK_SKEW_SEC = 60
const DEFAULT_CACHE_SEC = 3600

export type GoogleClaims = {
  sub: string
  email: string
  name?: string
  picture?: string
}

type Jwk = JsonWebKey & { kid?: string }
type Jwks = { keys: Jwk[] }

let cache: { keys: Jwk[]; expiresAt: number } | null = null

function invalid(): never {
  throw new ApiError(401, 'INVALID_TOKEN', 'Invalid Google token')
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function decodeJsonPart(part: string): Record<string, unknown> {
  try {
    const text = new TextDecoder().decode(base64UrlToBytes(part))
    const value: unknown = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
    return value as Record<string, unknown>
  } catch (err) {
    if (err instanceof ApiError) throw err
    return invalid()
  }
}

async function fetchJwks(): Promise<Jwks> {
  const res = await fetch(GOOGLE_JWKS_URL)
  if (!res.ok) invalid()
  const maxAge = /max-age=(\d+)/i.exec(res.headers.get('cache-control') ?? '')
  const ttl = maxAge ? Number(maxAge[1]) : DEFAULT_CACHE_SEC
  const body = (await res.json()) as Jwks
  if (!body || !Array.isArray(body.keys)) invalid()
  cache = { keys: body.keys, expiresAt: Date.now() + ttl * 1000 }
  return body
}

async function getJwks(forceRefresh: boolean): Promise<Jwk[]> {
  if (!forceRefresh && cache && cache.expiresAt > Date.now()) return cache.keys
  return (await fetchJwks()).keys
}

export async function verifyGoogleIdToken(
  idToken: string,
  opts: {
    clientId: string
    fetchJwks?: () => Promise<Jwks>
    now?: number
  },
): Promise<GoogleClaims> {
  const parts = idToken.split('.')
  if (parts.length !== 3) invalid()
  const [headerPart, payloadPart, signaturePart] = parts

  const header = decodeJsonPart(headerPart)
  if (header.alg !== 'RS256') invalid()
  const kid = typeof header.kid === 'string' ? header.kid : undefined
  if (!kid) invalid()

  let fetchKeys = opts.fetchJwks
    ? opts.fetchJwks
    : async () => (await fetchJwks())

  // Cache module-level hanya untuk JWKS Google asli; fetchJwks injection (test) selalu dipanggil.
  let keys: Jwk[]
  if (opts.fetchJwks) {
    keys = (await fetchKeys()).keys
  } else {
    keys = await getJwks(false)
  }

  let jwk = keys.find((k) => k.kid === kid)
  if (!jwk) {
    keys = opts.fetchJwks ? (await fetchKeys()).keys : await getJwks(true)
    jwk = keys.find((k) => k.kid === kid)
  }
  if (!jwk) invalid()

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(signaturePart),
    signed,
  )
  if (!valid) invalid()

  const claims = decodeJsonPart(payloadPart)
  const now = opts.now ?? Date.now()
  const iss = typeof claims.iss === 'string' ? claims.iss : ''
  if (!GOOGLE_ISS.has(iss)) invalid()

  const aud = claims.aud
  const audOk = typeof aud === 'string'
    ? aud === opts.clientId
    : Array.isArray(aud) && aud.includes(opts.clientId)
  if (!audOk) invalid()

  const exp = typeof claims.exp === 'number' ? claims.exp : 0
  if (exp * 1000 <= now - CLOCK_SKEW_SEC * 1000) invalid()
  if (claims.email_verified !== true) invalid()

  const sub = typeof claims.sub === 'string' ? claims.sub : ''
  const email = typeof claims.email === 'string' ? claims.email : ''
  if (!sub || !email) invalid()

  return {
    sub,
    email,
    name: typeof claims.name === 'string' ? claims.name : undefined,
    picture: typeof claims.picture === 'string' ? claims.picture : undefined,
  }
}
