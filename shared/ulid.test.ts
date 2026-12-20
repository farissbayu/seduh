import { describe, expect, test } from 'bun:test'
import { isUlid, ulid } from './ulid'

describe('ulid', () => {
  test('length 26 crockford charset', () => {
    const id = ulid()
    expect(id).toHaveLength(26)
    expect(isUlid(id)).toBe(true)
    expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })

  test('unique and sortable', () => {
    const ids = Array.from({ length: 500 }, () => ulid())
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(isUlid)).toBe(true)
    expect([...ids]).toEqual([...ids].sort())
  })

  test('rejects invalid', () => {
    expect(isUlid('')).toBe(false)
    expect(isUlid('01ARZ3NDEKTSV4RRFFQ69G5FAV')).toBe(true)
    expect(isUlid('01ARZ3NDEKTSV4RRFFQ69G5FAI')).toBe(false) // I excluded
    expect(isUlid('not-a-ulid')).toBe(false)
  })
})
