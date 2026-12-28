import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import nock from 'nock'
import {
  type ClowkContext,
  SubdomainResolver,
  authenticateClowk,
  clearJwksCache,
  clearSharedTokens,
  clowkCookies,
  clowkRoutes,
  clowkSignedIn,
  configure,
  currentClowk,
  currentToken,
  resetConfig,
} from '../src'
import { INSTANCE, KEY, fakeClowk } from './fake-clowk'

const APP = 'https://app.test'

let clowk: Awaited<ReturnType<typeof fakeClowk>>

/** Keeps its cookies and its session, as a browser and a server do. */
function browser({ withSession = true } = {}) {
  const cookies = new Map<string, string>()
  const values = new Map<string, unknown>()
  const flash = { error: vi.fn() }

  const session = {
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => void values.set(key, value),
    delete: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  }

  const open = (path: string, init: RequestInit = {}) => {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    const request = new Request(APP + path, { ...init, headers: { accept: 'text/html', cookie, ...(init.headers as object) } })

    return { request, cookies: clowkCookies(request), flash, ...(withSession && { session }) } satisfies ClowkContext
  }

  const close = (ctx: ReturnType<typeof open>, response = new Response()) => {
    const answer = ctx.cookies.save(response)

    for (const text of answer.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(text)!

      if (text.includes('Max-Age=0')) cookies.delete(name!)
      else cookies.set(name!, value!)
    }

    return answer
  }

  const go = async (path: string, init?: RequestInit) => {
    const ctx = open(path, init)

    return close(ctx, await clowkRoutes(ctx))
  }

  const who = async (path = '/', init?: RequestInit) => {
    const ctx = open(path, init)
    const user = await currentClowk(ctx)

    close(ctx)

    return user
  }

  const signIn = async (returnTo = '/', change: (callback: URL) => void = () => {}) => {
    const start = await go(`/clowk/sign_in?return_to=${encodeURIComponent(returnTo)}`)
    const callback = new URL(new URL(placeOf(start)).searchParams.get('redirect_uri')!)

    callback.searchParams.set('token', await clowk.token())
    change(callback)

    return go(callback.pathname + callback.search)
  }

  return { cookies, values, flash, open, close, go, who, signIn }
}

const placeOf = (response: Response) => response.headers.get('location')!

beforeAll(async () => {
  clowk = await fakeClowk()
})

beforeEach(() => {
  resetConfig()
  configure({ publishableKey: KEY, httpLogger: { info: vi.fn() } as never })
  clearJwksCache()
  clearSharedTokens()
  SubdomainResolver.clearCache()
  clowk.start()
})

afterEach(() => {
  vi.useRealTimers()
})

afterAll(() => {
  nock.cleanAll()
  nock.enableNetConnect()
})

describe.each([{ withSession: true }, { withSession: false }])('sign-in, with a session: $withSession', (kind) => {
  it('goes to Clowk, comes back to the page, and knows the person', async () => {
    const { go, signIn, who } = browser(kind)
    const start = await go('/clowk/sign_up')

    expect(placeOf(start)).toMatch(`${INSTANCE}/sign-up?redirect_uri=${encodeURIComponent(`${APP}/clowk/oauth/callback?state=`)}`)

    const back = await signIn('/notes?tag=a')

    expect([back.status, placeOf(back)]).toEqual([303, '/notes?tag=a'])

    expect(await who()).toMatchObject({
      id: 'user_1',
      email: 'ana@example.com',
      email_verified: true,
      name: 'Ana',
      avatar_url: 'https://img.test/ana.png',
      provider: 'google',
    })
  })

  it('refuses a false state, a used one, a wrong token, and no token', async () => {
    const { signIn, who, flash } = browser(kind)

    const wrong = [
      (url: URL) => url.searchParams.set('state', 'x'),
      (url: URL) => url.searchParams.delete('state'),
      (url: URL) => url.searchParams.set('token', 'x'),
      (url: URL) => url.searchParams.delete('token'),
    ]

    for (const change of wrong) {
      expect(placeOf(await signIn('/notes', change))).toBe('/')
      expect(await who()).toBeNull()
    }

    expect(flash.error).toHaveBeenCalledTimes(4)
    expect(flash.error).toHaveBeenCalledWith('Authentication failed. Please try again.')
  })

  it('uses a state one time', async () => {
    const { go, signIn } = browser(kind)
    let address = ''

    await signIn('/notes', (url) => (address = url.pathname + url.search))

    expect(placeOf(await go(address))).toBe('/')
  })

  it('never goes to another site after the sign-in', async () => {
    const { signIn, go } = browser(kind)

    for (const path of ['https://bad.test/x', '//bad.test', '/\\bad.test', '/.//bad.test', 'javascript:alert(1)']) {
      expect(placeOf(await signIn(path))).toBe('/')
      expect(placeOf(await go(`/clowk/sign_out?return_to=${encodeURIComponent(path)}`))).toBe('/')
    }
  })

  it('signs out here and on Clowk', async () => {
    const { go, signIn, who, cookies } = browser(kind)

    await signIn()

    const out = await go('/clowk/sign_out', { method: 'POST' })

    expect(placeOf(out)).toBe('/')
    expect(clowk.state.calls).toContain('revoke')
    expect(cookies.size).toBe(0)
    expect(await who()).toBeNull()
  })

  it('renews an access token that ends, one time for many requests', async () => {
    const { signIn, who, open, close } = browser(kind)

    clowk.state.life = 30
    await signIn()

    clowk.state.life = 3600

    const all = [open('/a'), open('/b'), open('/c')]
    const users = await Promise.all(all.map((ctx) => currentClowk(ctx)))

    expect(users.every((user) => user?.id === 'user_1')).toBe(true)
    expect(clowk.state.calls.filter((name) => name === 'refresh')).toHaveLength(1)

    close(all[0]!)

    expect(await who()).toMatchObject({ id: 'user_1' })
    expect(clowk.state.calls.filter((name) => name === 'refresh')).toHaveLength(1)
  })

  it('ends the session when Clowk refuses the refresh', async () => {
    const { signIn, who, cookies } = browser(kind)

    clowk.state.life = 30
    await signIn()

    clowk.state.refused = true

    expect(await who()).toBeNull()
    expect(cookies.size).toBe(0)
  })

  it('keeps the person when Clowk does not answer', async () => {
    const { signIn, who, cookies } = browser(kind)

    clowk.state.life = 30
    await signIn()

    clowk.state.down = true

    expect(await who()).toMatchObject({ id: 'user_1' })
    expect(cookies.has('clowk_refresh_token')).toBe(true)
  })

  it('gives null to all the calls of a request when Clowk refuses the refresh', async () => {
    const { signIn, open } = browser(kind)

    clowk.state.life = 30
    await signIn()
    clowk.state.refused = true

    const ctx = open('/')

    expect(await Promise.all([currentClowk(ctx), currentToken(ctx), clowkSignedIn(ctx)])).toEqual([null, null, false])
  })

  it('forgets the refresh token of the person before, also when Clowk gives no new one', async () => {
    const { signIn, cookies } = browser(kind)

    await signIn()
    clowk.state.refused = true
    await signIn()

    expect(cookies.has('clowk_token')).toBe(true)
    expect(cookies.has('clowk_refresh_token')).toBe(false)
  })

  it('keeps the sign-in token when Clowk gives no pair', async () => {
    const { signIn, who, cookies } = browser(kind)

    clowk.state.refused = true
    await signIn()

    expect(cookies.has('clowk_refresh_token')).toBe(false)
    expect(await who()).toMatchObject({ id: 'user_1' })
  })
})

it('keeps the data of the person in the session, without the token', async () => {
  const { signIn, values } = browser()

  values.set('cart', 'of the visitor before')
  await signIn()

  expect([...values.keys()]).toEqual(['clowk'])

  expect(values.get('clowk')).toMatchObject({
    user: { sub: 'user_1', email: 'ana@example.com', name: 'Ana', avatar_url: 'https://img.test/ana.png' },
    signed_in_at: expect.any(Number),
    expires_at: expect.any(Number),
  })

  expect(JSON.stringify(values.get('clowk'))).not.toContain('eyJ')
})

it('ends the session at its end on Clowk', async () => {
  const { signIn, who, values, cookies } = browser()

  await signIn()

  // The browser removes them at the same moment.
  cookies.clear()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 604_801_000 })

  expect(await who()).toBeNull()
  expect(values.has('clowk')).toBe(false)
})

it('makes the session again from the cookies, and it has an end too', async () => {
  const { signIn, who, values } = browser()

  await signIn()
  values.clear()

  expect(await who()).toMatchObject({ id: 'user_1' })
  expect(values.get('clowk')).toMatchObject({ expires_at: expect.any(Number) })

  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7_200_000 })

  expect(await who()).toMatchObject({ id: 'user_1' })
  expect(clowk.state.calls).toContain('refresh')
})

it('writes cookies that a script cannot read, and that end with the session', async () => {
  const answer = await browser().signIn()

  for (const name of ['clowk_token', 'clowk_refresh_token']) {
    const cookie = answer.headers.getSetCookie().find((text) => text.startsWith(`${name}=`))!

    expect(cookie).toMatch(/Path=\/; Expires=.+ GMT; HttpOnly; Secure; SameSite=Lax$/)
  }
})

describe('authenticateClowk', () => {
  it('sends a page to the sign-in, and gives a 401 to a program', async () => {
    const { open } = browser()

    const page = await authenticateClowk(open('/notes?tag=a'))
    const form = await authenticateClowk(open('/notes', { method: 'POST' }))
    const api = await authenticateClowk(open('/notes', { headers: { accept: '*/*' } }))

    expect([page!.status, placeOf(page!)]).toEqual([303, '/clowk/sign_in?return_to=%2Fnotes%3Ftag%3Da'])
    expect(placeOf(form!)).toBe('/clowk/sign_in')
    expect([api!.status, await api!.json()]).toEqual([401, { error: 'Unauthorized' }])
  })

  it('takes the token of a program from the header, and writes nothing', async () => {
    const { open, values } = browser()
    const headers = { accept: '*/*', authorization: `Bearer ${await clowk.token()}` }
    const ctx = open('/notes', { headers })

    expect(await authenticateClowk(ctx)).toBeUndefined()
    expect(await clowkSignedIn(ctx)).toBe(true)
    expect(await currentToken(ctx)).toBe(headers.authorization.slice(7))
    expect(ctx.cookies.takeChanges()).toEqual([])
    expect(values.size).toBe(0)

    const wrong = await authenticateClowk(open('/notes', { headers: { authorization: 'Bearer x' } }))

    expect(wrong!.status).toBe(401)
  })

  it('gives a 503 to a program when Clowk does not answer', async () => {
    const { open } = browser()
    const headers = { authorization: `Bearer ${await clowk.token()}` }

    clowk.state.down = true

    expect((await authenticateClowk(open('/notes', { headers })))!.status).toBe(503)
  })

  it('does not take a token from the address', async () => {
    const { who } = browser()

    expect(await who(`/?token=${await clowk.token()}`)).toBeNull()
  })

  it('does not mix the persons of two instances in one request', async () => {
    const { open } = browser()
    const ctx = open('/', { headers: { authorization: `Bearer ${await clowk.token()}` } })

    expect(await currentClowk(ctx)).toMatchObject({ id: 'user_1' })
    expect(await currentClowk(ctx, { publishableKey: 'pk_test_other', subdomainUrl: INSTANCE })).toBeNull()
  })
})

it('uses the public address of an app behind a proxy', async () => {
  const request = new Request('http://10.0.0.1:3000/clowk/sign_in')
  const answer = await clowkRoutes({ request, cookies: clowkCookies(request), url: 'https://public.test' })

  expect(new URL(placeOf(answer!)).searchParams.get('redirect_uri')).toMatch('https://public.test/clowk/oauth/callback?state=')
})

it('leaves the other addresses to the app', async () => {
  const { open } = browser()

  expect(await clowkRoutes(open('/notes'))).toBeUndefined()
  expect(await clowkRoutes(open('/clowk/sign_in', { method: 'POST' }))).toBeUndefined()
})
