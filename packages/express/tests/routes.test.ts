import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import express from 'express'
import nock from 'nock'
import { SubdomainResolver, clearJwksCache, clearSharedTokens, configure, resetConfig } from '@clowk/core'
import { clowkMiddleware, clowkRoutes, requireAuth } from '../src'
import { KEY, fakeClowk } from '../../core/tests/fake-clowk'

let clowk: Awaited<ReturnType<typeof fakeClowk>>
let server: Server

async function startApp() {
  const app = express()

  app.use(clowkMiddleware())
  app.use(clowkRoutes())
  app.get('/', (req, res) => void res.json({ email: req.auth?.email ?? null }))
  app.get('/me', requireAuth(), (req, res) => void res.json({ email: req.auth?.email }))

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve())
  })

  nock.enableNetConnect('127.0.0.1')

  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const cookies = new Map<string, string>()

  const ask = async (path: string, headers: Record<string, string> = {}) => {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    const response = await fetch(origin + path, { redirect: 'manual', headers: { cookie, ...headers } })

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

    expect(callback.origin).toBe(origin)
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

afterEach(() => {
  server.close()
})

afterAll(() => {
  nock.cleanAll()
  nock.enableNetConnect()
})

it('signs in and out with only the publishable key', async () => {
  const { ask, signIn, cookies } = await startApp()

  expect((await ask('/me')).status).toBe(401)

  const back = await signIn()

  expect([back.status, back.headers.get('location')]).toEqual([303, '/me'])
  expect(await (await ask('/me')).json()).toEqual({ email: 'ana@example.com' })

  await ask('/clowk/sign_out')

  expect(cookies.size).toBe(0)
  expect(await (await ask('/')).json()).toEqual({ email: null })
})

it('renews the token', async () => {
  const { ask, signIn } = await startApp()

  clowk.state.life = 30
  await signIn()
  clowk.state.life = 3600

  expect((await ask('/me')).headers.getSetCookie()).toHaveLength(2)
  expect((await ask('/me')).headers.getSetCookie()).toHaveLength(0)
})

it('gives a 503, and not a 401, when Clowk does not answer', async () => {
  const { ask } = await startApp()
  const headers = { authorization: `Bearer ${await clowk.token()}` }

  clowk.state.down = true

  expect((await ask('/me', headers)).status).toBe(503)
  expect(await (await ask('/', headers)).json()).toEqual({ email: null })
})
