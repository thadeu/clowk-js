import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as WebBrowser from 'expo-web-browser'
import { ConfigurationError, InvalidTokenError, REFRESH_TOKEN_KEY, createMemoryStorage, resetConfig } from '@clowk/core'
import { createClowk, resetClowk, signIn, signUp } from '../src/session'
import { readParam } from '../src/auth-url'
import { SignInError } from '../src/errors'
import { PUBLISHABLE_KEY, REDIRECT_URI, SUBDOMAIN_URL, accessToken, s256, stubFetch } from './helpers'

const openAuthSession = vi.mocked(WebBrowser.openAuthSessionAsync)

const pair = (token = accessToken()) => ({
  status: 200,
  body: { access_token: token, refresh_token: 'clk_rt_1', expires_in: 900, session_id: 'clk_session_abc' },
})

function options(storage = createMemoryStorage()) {
  return { publishableKey: PUBLISHABLE_KEY, subdomainUrl: SUBDOMAIN_URL, redirectUri: REDIRECT_URI, storage }
}

describe('signIn', () => {
  beforeEach(() => {
    resetConfig()
    resetClowk()
    openAuthSession.mockReset()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('opens the sign-in page of the instance with an S256 challenge', async () => {
    openAuthSession.mockResolvedValue({ type: 'cancel' })

    await signIn(options())

    const [url, redirectUrl] = openAuthSession.mock.calls[0]

    expect(url.startsWith(`${SUBDOMAIN_URL}/sign-in?`)).toBe(true)
    expect(readParam(url, 'redirect_uri')).toBe(REDIRECT_URI)
    expect(readParam(url, 'code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(readParam(url, 'code_challenge_method')).toBe('S256')
    expect(redirectUrl).toBe(REDIRECT_URI)
  })

  it('never puts the verifier in the URL', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?code=clk_code_1` })

    const { calls } = stubFetch([pair()])

    await signIn(options())

    const url = openAuthSession.mock.calls[0][0]
    const verifier = calls[0].body.code_verifier as string

    expect(url).not.toContain(verifier)
    expect(readParam(url, 'code_challenge')).toBe(s256(verifier))
  })

  it('trades the code, the verifier and the redirect URI for the tokens', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?code=clk_code_1` })

    const token = accessToken()
    const storage = createMemoryStorage()
    const { calls } = stubFetch([pair(token)])

    const result = await signIn(options(storage))

    expect(calls).toHaveLength(1)
    expect(calls[0].path).toBe('/api/v1/sessions/exchange')
    expect(calls[0].headers['x-clowk-publishable-key']).toBe(PUBLISHABLE_KEY)
    expect(calls[0].body).toEqual({
      code: 'clk_code_1',
      code_verifier: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      redirect_uri: REDIRECT_URI,
    })

    expect(result).toEqual({
      status: 'signed_in',
      token,
      user: expect.objectContaining({ sub: 'user_123', email: 'user@example.com' }),
      sessionId: 'clk_session_abc',
    })
    expect(storage.get(REFRESH_TOKEN_KEY)).toBe('clk_rt_1')
  })

  it('uses a new verifier for each sign-in', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?code=clk_code_1` })

    const { calls } = stubFetch([pair(), pair()])
    const clowk = createClowk(options())

    await clowk.signIn()
    await clowk.signIn()

    expect(calls[0].body.code_verifier).not.toBe(calls[1].body.code_verifier)
  })

  it('answers cancelled and calls no API when the user closes the browser', async () => {
    openAuthSession.mockResolvedValue({ type: 'dismiss' })

    const { calls } = stubFetch([])

    await expect(signIn(options())).resolves.toEqual({ status: 'cancelled' })
    expect(calls).toHaveLength(0)
  })

  it('throws a SignInError with missing_code when the redirect has no code', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?token=eyJ` })

    const { calls } = stubFetch([])

    await expect(signIn(options())).rejects.toMatchObject({ name: 'SignInError', code: 'missing_code' })
    expect(calls).toHaveLength(0)
  })

  it('throws a SignInError with the error of the redirect when the sign-in was denied', async () => {
    const url = `${REDIRECT_URI}?error=access_denied&error_description=The%20user%20denied%20access`

    openAuthSession.mockResolvedValue({ type: 'success', url })

    const { calls } = stubFetch([])
    const storage = createMemoryStorage()
    const error = await signIn(options(storage)).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(SignInError)
    expect(error).toMatchObject({ code: 'access_denied', description: 'The user denied access' })
    expect(calls).toHaveLength(0)
    expect(storage.get(REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('throws and stays signed out when Clowk refuses the code', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?code=clk_code_1` })

    stubFetch([{ status: 401, body: { error: 'Invalid authorization code' } }])

    const storage = createMemoryStorage()

    await expect(signIn(options(storage))).rejects.toBeInstanceOf(InvalidTokenError)
    expect(storage.get(REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('throws without a redirect URI', async () => {
    const clowk = createClowk({ publishableKey: PUBLISHABLE_KEY, subdomainUrl: SUBDOMAIN_URL, storage: createMemoryStorage() })

    await expect(clowk.signIn()).rejects.toBeInstanceOf(ConfigurationError)
    expect(openAuthSession).not.toHaveBeenCalled()
  })

  it('opens the sign-up page for signUp', async () => {
    openAuthSession.mockResolvedValue({ type: 'cancel' })

    await signUp(options())

    const url = openAuthSession.mock.calls[0][0]

    expect(url.startsWith(`${SUBDOMAIN_URL}/sign-up?`)).toBe(true)
    expect(readParam(url, 'code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(readParam(url, 'code_challenge_method')).toBe('S256')
  })
})
