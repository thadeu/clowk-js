import { createHash } from 'node:crypto'
import { vi } from 'vitest'

export const SUBDOMAIN_URL = 'https://acme.clowk.dev'
export const PUBLISHABLE_KEY = 'pk_test_1'
export const REDIRECT_URI = 'myapp://auth'

export interface Call {
  path: string
  body: Record<string, unknown>
  headers: Record<string, string>
}

export function jwt(claims: Record<string, unknown>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

  return `${encode({ alg: 'RS256', kid: 'k1' })}.${encode(claims)}.sig`
}

export function accessToken(expiresInSeconds = 900, sessionId = 'clk_session_abc'): string {
  return jwt({
    sub: 'user_123',
    email: 'user@example.com',
    session_id: sessionId,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  })
}

export function s256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export function stubFetch(responses: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = []
  let index = 0

  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = new URL(url.toString()).pathname
    const headers = Object.fromEntries(new Headers(init?.headers).entries())

    calls.push({ path, body: init?.body ? JSON.parse(init.body as string) : {}, headers })

    const next = responses[index++] ?? { status: 500, body: { error: 'no stub left' } }
    const body = next.status === 204 ? null : JSON.stringify(next.body)

    return new Response(body, { status: next.status, headers: { 'Content-Type': 'application/json' } })
  })

  vi.stubGlobal('fetch', fetchMock)

  return { calls, fetchMock }
}
