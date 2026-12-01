import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { type ReactNode } from 'react'
import * as WebBrowser from 'expo-web-browser'
import { REFRESH_TOKEN_KEY, createMemoryStorage, resetConfig } from '@clowk/core'
import type { TokenStorage } from '@clowk/core'
import { ClowkProvider, getToken, resetClowk, useAuth } from '../src'
import { PUBLISHABLE_KEY, REDIRECT_URI, SUBDOMAIN_URL, accessToken, stubFetch } from './helpers'

const openAuthSession = vi.mocked(WebBrowser.openAuthSessionAsync)

function wrapperWith(storage: TokenStorage) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ClowkProvider
        publishableKey={PUBLISHABLE_KEY}
        subdomainUrl={SUBDOMAIN_URL}
        redirectUri={REDIRECT_URI}
        storage={storage}
      >
        {children}
      </ClowkProvider>
    )
  }
}

describe('<ClowkProvider> and useAuth', () => {
  beforeEach(() => {
    resetConfig()
    resetClowk()
    openAuthSession.mockReset()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('throws outside the provider', () => {
    expect(() => renderHook(() => useAuth())).toThrow('useAuth must be used within a <ClowkProvider>')
  })

  it('has the shape of @clowk/react, plus signIn and signUp', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: wrapperWith(createMemoryStorage()) })

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(Object.keys(result.current).sort()).toEqual(
      ['getToken', 'isLoading', 'session', 'signIn', 'signOut', 'signUp', 'signedIn', 'token', 'user'].sort(),
    )
    expect(result.current.signedIn).toBe(false)
    expect(result.current.user).toBeNull()
  })

  it('signs in with the auth session and gives the user', async () => {
    const token = accessToken()

    openAuthSession.mockResolvedValue({ type: 'success', url: `${REDIRECT_URI}?code=clk_code_1` })
    stubFetch([{ status: 200, body: { access_token: token, refresh_token: 'clk_rt_1' } }])

    const { result } = renderHook(() => useAuth(), { wrapper: wrapperWith(createMemoryStorage()) })

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    await act(async () => {
      await result.current.signIn()
    })

    expect(result.current.signedIn).toBe(true)
    expect(result.current.token).toBe(token)
    expect(result.current.user?.email).toBe('user@example.com')
    await expect(getToken()).resolves.toBe(token)
  })

  it('restores the session from the stored refresh token on start', async () => {
    const storage = createMemoryStorage()

    storage.set(REFRESH_TOKEN_KEY, 'clk_rt_stored')

    const { calls } = stubFetch([{ status: 200, body: { access_token: accessToken(), refresh_token: 'clk_rt_next' } }])
    const { result } = renderHook(() => useAuth(), { wrapper: wrapperWith(storage) })

    expect(result.current.isLoading).toBe(true)

    await waitFor(() => expect(result.current.signedIn).toBe(true))

    expect(result.current.isLoading).toBe(false)
    expect(calls[0].path).toBe('/api/v1/sessions/refresh')
    expect(storage.get(REFRESH_TOKEN_KEY)).toBe('clk_rt_next')
  })

  it('signs out: revokes in Clowk and clears the user', async () => {
    const storage = createMemoryStorage()

    storage.set(REFRESH_TOKEN_KEY, 'clk_rt_stored')

    const { calls } = stubFetch([
      { status: 200, body: { access_token: accessToken(), refresh_token: 'clk_rt_next' } },
      { status: 204, body: null },
    ])
    const { result } = renderHook(() => useAuth(), { wrapper: wrapperWith(storage) })

    await waitFor(() => expect(result.current.signedIn).toBe(true))

    act(() => result.current.signOut())

    await waitFor(() => expect(result.current.signedIn).toBe(false))

    expect(calls[1].path).toBe('/api/v1/sessions/revoke')
    expect(storage.get(REFRESH_TOKEN_KEY)).toBeNull()
  })
})
