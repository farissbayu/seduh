import { beforeAll, describe, expect, test } from 'bun:test'
import { verifyGoogleIdToken } from './google'

let privateKey: CryptoKey
let publicJwk: JsonWebKey & { kid: string }
const CLIENT_ID = 'test-client-id'
const NOW = 1_800_000_000_000

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function signJwt(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid: 'k1', typ: 'JWT' }) {
  const enc = new TextEncoder()
  const h = b64url(enc.encode(JSON.stringify(header)))
  const p = b64url(enc.encode(JSON.stringify(claims)))
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, enc.encode(`${h}.${p}`))
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`
}

function baseClaims(overrides: Record<string, unknown> = {}) {
  return {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    exp: Math.floor(NOW / 1000) + 3600,
    sub: 'google-sub-1',
    email: 'user@example.com',
    email_verified: true,
    name: 'User',
    ...overrides,
  }
}

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  privateKey = pair.privateKey
  publicJwk = { ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'k1' }
})

const jwks = async () => ({ keys: [publicJwk] })

describe('verifyGoogleIdToken', () => {
  test('valid token returns claims', async () => {
    const token = await signJwt(baseClaims())
    const claims = await verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchJwks: jwks, now: NOW })
    expect(claims).toEqual({ sub: 'google-sub-1', email: 'user@example.com', name: 'User' })
  })

  test('tampered signature rejected', async () => {
    const token = await signJwt(baseClaims())
    const parts = token.split('.')
    const sig = parts[2]
    parts[2] = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1)
    await expect(verifyGoogleIdToken(parts.join('.'), { clientId: CLIENT_ID, fetchJwks: jwks, now: NOW })).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
  })

  test('wrong audience rejected', async () => {
    const token = await signJwt(baseClaims({ aud: 'other-client' }))
    await expect(verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchJwks: jwks, now: NOW })).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
  })

  test('expired token rejected', async () => {
    const token = await signJwt(baseClaims({ exp: Math.floor(NOW / 1000) - 3600 }))
    await expect(verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchJwks: jwks, now: NOW })).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
  })

  test('unverified email rejected', async () => {
    const token = await signJwt(baseClaims({ email_verified: false }))
    await expect(verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchJwks: jwks, now: NOW })).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
  })

  test('unknown kid triggers one refetch', async () => {
    const token = await signJwt(baseClaims(), { alg: 'RS256', kid: 'k2', typ: 'JWT' })
    let calls = 0
    const rotating = async () => {
      calls++
      return { keys: [calls === 1 ? publicJwk : { ...publicJwk, kid: 'k2' }] }
    }
    const claims = await verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchJwks: rotating, now: NOW })
    expect(claims.sub).toBe('google-sub-1')
    expect(calls).toBe(2)
  })
})
