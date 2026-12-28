import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { Hono } from 'hono'
import nock from 'nock'
import { SubdomainResolver, clearJwksCache, clearSharedTokens, configure, resetConfig } from '@clowk/core'
import { clowkMiddleware, clowkRoutes, requireAuth } from '../src'
import { KEY, fakeClowk } from '../../core/tests/fake-clowk'

let clowk: Awaited<ReturnType<typeof fakeClowk>>

function createApp() {
  const app = new Hono()

  app.use('*', clowkMiddleware())
  app.use(clowkRoutes())
  app.get('/', (c) => c.json({ email: c.get('auth')?.email ?? null }))
  app.get('/plain', (c) => new Response(String(c.get('auth')?.email)))
  app.get('/me', requireAuth(), (c) => c.json({ email: c.get('auth')?.email }))

  const cookies = new Map<string, string>()

  const ask = async (path: string, headers: Record<string, string> = {}) => {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    const response = await app.request(`https://app.test${path}`, { headers: { cookie, ...headers } })

    for (const text of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(text)!

      if (text.includes('Max-Age=0')) cookies.delete(name!)
      else cookies.set(name!, value!)
    }

    return response
  }

  const signIn = async () => {
    const start = await ask('/clowk/sign_in?return_to=/me')
    const callback = new URL(new URL(start.headers.get('location')!).searchParams.get('redirect_uri')!)

    callback.searchParams.set('token', await clowk.token())

    return ask(callback.pathname + callback.search)
  }

  return { ask, signIn, cookies }
}

beforeAll(async () => {
  clowk = await fakeClowk()
})

beforeEach(() => {
  resetConfig()
  configure({ publishableKey: KEY })
  clearJwksCache()
  clearSharedTokens()
  SubdomainResolver.clearCache()
  clowk.start()
})

afterAll(() => {
  nock.cleanAll()
  nock.enableNetConnect()
})

it('signs in and out with only the publishable key', async () => {
  const { ask, signIn, cookies } = createApp()

  expect((await ask('/me')).status).toBe(401)
  expect((await signIn()).headers.get('location')).toBe('/me')
  expect(await (await ask('/me')).json()).toEqual({ email: 'ana@example.com' })

  await ask('/clowk/sign_out')

  expect(cookies.size).toBe(0)
  expect(await (await ask('/')).json()).toEqual({ email: null })
})

it('renews the token, also when the answer is a plain Response', async () => {
  const { ask, signIn } = createApp()

  clowk.state.life = 30
  await signIn()
  clowk.state.life = 3600

  const renewed = await ask('/plain')

  expect(await renewed.text()).toBe('ana@example.com')
  expect(renewed.headers.getSetCookie()).toHaveLength(2)
  expect((await ask('/plain')).headers.getSetCookie()).toHaveLength(0)
})

it('lets a sign-out win over a token that was renewed in the same request', async () => {
  const { ask, signIn, cookies } = createApp()

  clowk.state.life = 30
  await signIn()
  await ask('/clowk/sign_out')

  expect(cookies.size).toBe(0)
})

it('gives a 503, and not a 401, when Clowk does not answer', async () => {
  const { ask } = createApp()
  const headers = { authorization: `Bearer ${await clowk.token()}` }

  clowk.state.down = true

  expect((await ask('/me', headers)).status).toBe(503)
  expect(await (await ask('/', headers)).json()).toEqual({ email: null })
})
