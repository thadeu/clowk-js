import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as WebBrowser from 'expo-web-browser'
import { ConfigurationError, REFRESH_TOKEN_KEY, createMemoryStorage, resetConfig } from '@clowk/core'
import type { TokenStorage } from '@clowk/core'
import { createClowk, getToken, resetClowk, signOut } from '../src/session'
import { PUBLISHABLE_KEY, REDIRECT_URI, SUBDOMAIN_URL, accessToken, stubFetch } from './helpers'

const openAuthSession = vi.mocked(WebBrowser.openAuthSessionAsync)

function build(storage: TokenStorage = createMemoryStorage()) {
  const clowk = createClowk({ publishableKey: PUBLISHABLE_KEY, subdomainUrl: SUBDOMAIN_URL, redirectUri: REDIRECT_URI, storage })

  return { clowk, storage }
}

function pair(token: string, refreshToken: string) {
  return { status: 200, body: { access_token: token, refresh_token: refreshToken, expires_in: 900 } }
}

describe('tokens', () => {
  beforeEach(() => {
    resetConfig()
    resetClowk()
    openAuthSession.mockReset()
    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?code=clk_code_1` })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  describe('getToken', () => {
    it('gives the token in memory while it is fresh', async () => {
      const token = accessToken(900)
      const { calls } = stubFetch([pair(token, 'clk_rt_1')])
      const { clowk } = build()

      await clowk.signIn()

      await expect(getToken()).resolves.toBe(token)
      expect(calls).toHaveLength(1)
    })

    it('refreshes before the access token ends and keeps the new refresh token', async () => {
      const renewed = accessToken(900)
      const { calls } = stubFetch([pair(accessToken(30), 'clk_rt_1'), pair(renewed, 'clk_rt_2')])
      const { clowk, storage } = build()

      await clowk.signIn()

      await expect(getToken()).resolves.toBe(renewed)
      expect(calls[1].path).toBe('/api/v1/sessions/refresh')
      expect(calls[1].body).toEqual({ refresh_token: 'clk_rt_1' })
      expect(storage.get(REFRESH_TOKEN_KEY)).toBe('clk_rt_2')
    })

    it('refreshes after the time passes', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })

      const renewed = accessToken(3_600)
      const { calls } = stubFetch([pair(accessToken(900), 'clk_rt_1'), pair(renewed, 'clk_rt_2')])
      const { clowk } = build()

      await clowk.signIn()
      await getToken()

      expect(calls).toHaveLength(1)

      vi.setSystemTime(Date.now() + 850_000)

      await expect(getToken()).resolves.toBe(renewed)
      expect(calls).toHaveLength(2)
    })

    it('makes one refresh for calls at the same time', async () => {
      const { calls } = stubFetch([pair(accessToken(30), 'clk_rt_1'), pair(accessToken(900), 'clk_rt_2')])
      const { clowk } = build()

      await clowk.signIn()

      const tokens = await Promise.all([getToken(), getToken(), getToken()])

      expect(new Set(tokens).size).toBe(1)
      expect(calls).toHaveLength(2)
    })

    it('restores the session from the stored refresh token when the app starts', async () => {
      const storage = createMemoryStorage()
      const token = accessToken(900)

      storage.set(REFRESH_TOKEN_KEY, 'clk_rt_stored')

      const { calls } = stubFetch([pair(token, 'clk_rt_next')])

      build(storage)

      await expect(getToken()).resolves.toBe(token)
      expect(calls[0].body).toEqual({ refresh_token: 'clk_rt_stored' })
    })

    it('signs the user out when Clowk refuses the refresh', async () => {
      stubFetch([pair(accessToken(30), 'clk_rt_1'), { status: 401, body: { error: 'Invalid refresh token' } }])

      const { clowk, storage } = build()

      await clowk.signIn()

      await expect(getToken()).resolves.toBeNull()
      expect(storage.get(REFRESH_TOKEN_KEY)).toBeNull()
    })

    it('throws when no session was made', () => {
      expect(() => getToken()).toThrow(ConfigurationError)
    })
  })

  describe('signOut', () => {
    it('revokes the refresh token in Clowk and clears the storage', async () => {
      const { calls } = stubFetch([pair(accessToken(), 'clk_rt_1'), { status: 204, body: null }])
      const { clowk, storage } = build()

      await clowk.signIn()
      await signOut()

      expect(calls[1].path).toBe('/api/v1/sessions/revoke')
      expect(calls[1].body).toEqual({ refresh_token: 'clk_rt_1' })
      expect(storage.get(REFRESH_TOKEN_KEY)).toBeNull()
      expect(clowk.manager.currentToken).toBeNull()
    })

    it('clears the local state also when the revoke fails', async () => {
      stubFetch([pair(accessToken(), 'clk_rt_1'), { status: 500, body: { error: 'down' } }])

      const { clowk, storage } = build()

      await clowk.signIn()
      await signOut()

      expect(storage.get(REFRESH_TOKEN_KEY)).toBeNull()
    })
  })
})
