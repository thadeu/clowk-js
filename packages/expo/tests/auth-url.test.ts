import { describe, it, expect } from 'vitest'
import { ClowkError } from '@clowk/core'
import { SignInError } from '../src/errors'
import { buildAuthUrl, readCode, readParam } from '../src/auth-url'

describe('auth URL', () => {
  describe('buildAuthUrl', () => {
    it('opens /sign-in with the redirect URI, the challenge and the S256 method', () => {
      const url = buildAuthUrl({ baseUrl: 'https://acme.clowk.dev/', redirectUri: 'myapp://auth', codeChallenge: 'abc-_123' })

      expect(url).toBe(
        'https://acme.clowk.dev/sign-in?redirect_uri=myapp%3A%2F%2Fauth&code_challenge=abc-_123&code_challenge_method=S256',
      )
    })

    it('opens /sign-up for the sign-up screen', () => {
      const url = buildAuthUrl({
        baseUrl: 'https://acme.clowk.dev',
        redirectUri: 'myapp://auth',
        codeChallenge: 'abc',
        screen: 'sign-up',
      })

      expect(url.startsWith('https://acme.clowk.dev/sign-up?')).toBe(true)
    })
  })

  describe('readParam', () => {
    it('reads a param of a custom scheme', () => {
      expect(readParam('myapp://auth?state=1&code=clk_code_abc', 'code')).toBe('clk_code_abc')
    })

    it('decodes the value and ignores the fragment', () => {
      expect(readParam('myapp://auth?error_description=not%20allowed+here#code=x', 'error_description')).toBe('not allowed here')
      expect(readParam('myapp://auth?a=1#code=x', 'code')).toBeNull()
    })

    it('is null without a query', () => {
      expect(readParam('myapp://auth', 'code')).toBeNull()
    })
  })

  describe('readCode', () => {
    it('gives the code', () => {
      expect(readCode('myapp://auth?code=clk_code_abc')).toBe('clk_code_abc')
    })

    const thrownBy = (url: string): SignInError => {
      try {
        readCode(url)
      } catch (error) {
        return error as SignInError
      }

      throw new Error('readCode did not throw')
    }

    it('throws a SignInError with the error and the description that came back', () => {
      const error = thrownBy('myapp://auth?error=access_denied&error_description=The%20user%20denied%20access')

      expect(error).toBeInstanceOf(SignInError)
      expect(error).toBeInstanceOf(ClowkError)
      expect(error.name).toBe('SignInError')
      expect(error.code).toBe('access_denied')
      expect(error.description).toBe('The user denied access')
      expect(error.message).toBe('The user denied access')
    })

    it('has a message also without a description', () => {
      const error = thrownBy('myapp://auth?error=access_denied')

      expect(error.code).toBe('access_denied')
      expect(error.description).toBeNull()
      expect(error.message).toContain('access_denied')
    })

    it('throws missing_code when the redirect has no code and no error', () => {
      expect(thrownBy('myapp://auth').code).toBe('missing_code')
      expect(thrownBy('myapp://auth?token=eyJ').code).toBe('missing_code')
      expect(thrownBy('myapp://auth?code=').code).toBe('missing_code')
    })

    it('prefers the error when the redirect has an error and a code', () => {
      expect(thrownBy('myapp://auth?code=clk_code_1&error=access_denied').code).toBe('access_denied')
    })
  })
})
