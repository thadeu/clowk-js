import { describe, it, expect, afterEach, vi } from 'vitest'
import { decodeClaims } from '../src/token-manager'

function payloadOf(claims: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
}

function jwt(claims: Record<string, unknown>): string {
  return `${payloadOf({ alg: 'RS256' })}.${payloadOf(claims)}.sig`
}

function claimsWithPadding(padding: number): Record<string, unknown> {
  for (let length = 1; length < 8; length += 1) {
    const claims = { sub: 'u'.repeat(length) }
    const missing = (4 - (payloadOf(claims).length % 4)) % 4

    if (missing === padding) return claims
  }

  throw new Error(`no payload needs ${padding} padding characters`)
}

describe('decodeClaims', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the claims of a token', () => {
    expect(decodeClaims(jwt({ sub: 'user_123', exp: 1_900_000_000 }))).toEqual({ sub: 'user_123', exp: 1_900_000_000 })
  })

  it('reads an accented name as UTF-8', () => {
    const claims = decodeClaims(jwt({ name: 'João Conceição', city: 'São Paulo', emoji: '🔑', kanji: '東京' }))

    expect(claims).toEqual({ name: 'João Conceição', city: 'São Paulo', emoji: '🔑', kanji: '東京' })
  })

  it.each([0, 1, 2])('reads a payload that needs %i padding characters', (padding) => {
    const claims = claimsWithPadding(padding)

    expect(payloadOf(claims)).not.toContain('=')
    expect(decodeClaims(jwt(claims))).toEqual(claims)
  })

  it('gives padded base64 to an engine that refuses it without padding', () => {
    const strictAtob = vi.fn((value: string) => {
      if (value.length % 4 !== 0) throw new Error('InvalidCharacterError')

      return Buffer.from(value, 'base64').toString('binary')
    })

    vi.stubGlobal('atob', strictAtob)

    for (const padding of [1, 2]) {
      const claims = claimsWithPadding(padding)

      expect(decodeClaims(jwt(claims))).toEqual(claims)
    }

    expect(strictAtob).toHaveBeenCalledTimes(2)
  })

  it('works without TextDecoder and Buffer', () => {
    const token = jwt({ name: 'João' })

    vi.stubGlobal('TextDecoder', undefined)
    vi.stubGlobal('Buffer', undefined)

    expect(decodeClaims(token)).toEqual({ name: 'João' })
  })

  it('reads the URL alphabet (- and _)', () => {
    const claims = { text: '>>>???~~~ÿÿÿ' }

    expect(payloadOf(claims)).toMatch(/[-_]/)
    expect(decodeClaims(jwt(claims))).toEqual(claims)
  })

  it('is null for a token without a payload or with a broken one', () => {
    expect(decodeClaims('only-one-part')).toBeNull()
    expect(decodeClaims('a.%%%.c')).toBeNull()
    expect(decodeClaims(`a.${Buffer.from('not json').toString('base64url')}.c`)).toBeNull()
  })
})
