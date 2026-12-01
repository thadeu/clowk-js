import { describe, it, expect } from 'vitest'
import { base64UrlFromBase64, base64UrlFromBytes, createCodeChallenge, createCodeVerifier } from '../src/pkce'
import { s256 } from './helpers'

describe('PKCE', () => {
  describe('base64UrlFromBytes', () => {
    it('gives the same text as Node for every length of the tail', () => {
      for (const length of [0, 1, 2, 3, 4, 31, 32, 33]) {
        const bytes = Uint8Array.from({ length }, (_, index) => (index * 37 + 251) % 256)

        expect(base64UrlFromBytes(bytes)).toBe(Buffer.from(bytes).toString('base64url'))
      }
    })

    it('uses the URL alphabet and no padding', () => {
      expect(base64UrlFromBytes(new Uint8Array([251, 255, 254]))).toBe('-__-')
      expect(base64UrlFromBytes(new Uint8Array([255]))).toBe('_w')
    })
  })

  describe('base64UrlFromBase64', () => {
    it('replaces + and / and drops the padding', () => {
      expect(base64UrlFromBase64('a+b/c==')).toBe('a-b_c')
    })
  })

  describe('createCodeVerifier', () => {
    it('is 43 characters of the unreserved set', () => {
      expect(createCodeVerifier()).toMatch(/^[A-Za-z0-9_-]{43}$/)
    })

    it('is new each time', () => {
      expect(createCodeVerifier()).not.toBe(createCodeVerifier())
    })
  })

  describe('createCodeChallenge', () => {
    it('gives the S256 challenge of RFC 7636, appendix B', async () => {
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'

      await expect(createCodeChallenge(verifier)).resolves.toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    })

    it('is the base64url SHA-256 of a new verifier', async () => {
      const verifier = createCodeVerifier()
      const challenge = await createCodeChallenge(verifier)

      expect(challenge).toBe(s256(verifier))
      expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    })
  })
})
