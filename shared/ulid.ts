const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const TIME_LEN = 10
const RANDOM_LEN = 16
const MAX_RANDOM = (1n << 80n) - 1n

let lastTime = -1
let lastRandom = 0n

function randomBigInt80(): bigint {
  const bytes = new Uint8Array(10)
  crypto.getRandomValues(bytes)
  let value = 0n
  for (const byte of bytes) value = (value << 8n) | BigInt(byte)
  return value
}

function encode(value: bigint, len: number): string {
  let out = ''
  for (let i = 0; i < len; i++) {
    out = CROCKFORD[Number(value & 31n)] + out
    value >>= 5n
  }
  return out
}

/** ULID: 48-bit timestamp ms (10 char) + 80-bit random (16 char), Crockford base32. */
export function ulid(now: number = Date.now()): string {
  let time = now
  let random: bigint
  if (time > lastTime) {
    random = randomBigInt80()
  } else {
    time = lastTime
    random = lastRandom + 1n
    if (random > MAX_RANDOM) {
      time = lastTime + 1
      random = randomBigInt80()
    }
  }
  lastTime = time
  lastRandom = random
  return encode(BigInt(time), TIME_LEN) + encode(random, RANDOM_LEN)
}

export function isUlid(value: string): boolean {
  return value.length === 26 && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(value)
}
