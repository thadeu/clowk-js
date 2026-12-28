import type { Context, MiddlewareHandler } from 'hono'
import {
  ClowkClient,
  InvalidTokenError,
  JwtVerifier,
  UnavailableError,
  clowkRoutes as answerRoute,
  clowkCookies,
  currentClowk,
  currentToken,
  getConfig,
} from '@clowk/core'
import type { ClowkContext, ClowkOptions, JwtPayload, SessionInfo } from '@clowk/core'

declare module 'hono' {
  interface ContextVariableMap {
    auth: JwtPayload | null
    clowkSession: SessionInfo | null
  }
}

export interface ClowkMiddlewareOptions {
  publishableKey?: string

  /** Only for the old tokens, signed with HS256, and for `enforceActiveSession`. */
  secretKey?: string
  tokenParam?: string
  cookieKey?: string
  enforceActiveSession?: boolean
  onSessionExpired?: (c: Context, session: SessionInfo) => Response | Promise<Response>
}

export interface ClowkRoutesOptions extends ClowkOptions {
  /** The public address of the app, when a proxy changes the one of the request. */
  url?: string
}

/** Sign-in, sign-up, callback and sign-out, under `/clowk`. */
export function clowkRoutes({ url, ...options }: ClowkRoutesOptions = {}): MiddlewareHandler {
  return async (c, next) => {
    const cookies = clowkCookies(c.req.raw)
    const response = await answerRoute({ request: c.req.raw, cookies, url }, options)

    return response ? cookies.save(response) : next()
  }
}

/** Puts the person who signed in, or null, in `c.get('auth')`. */
export function clowkMiddleware(options: ClowkMiddlewareOptions = {}): MiddlewareHandler {
  return async (c, next) => {
    const refused = await identify(c, options).catch((error) => {
      if (!(error instanceof UnavailableError)) throw error

      setAuth(c, null, null)
    })

    if (refused) return refused

    await next()

    writeCookies(c)
  }
}

/** Lets only a person who signed in go on. The others get a 401. */
export function requireAuth(options: ClowkMiddlewareOptions = {}): MiddlewareHandler {
  return async (c, next) => {
    try {
      const refused = await identify(c, options)

      if (refused) return refused
    } catch (error) {
      if (!(error instanceof UnavailableError)) throw error

      // Not a 401: a client that gets one forgets its token.
      return c.json({ error: 'The sign-in service does not answer' }, 503)
    }

    if (!c.get('auth')) {
      writeCookies(c)

      return c.json({ error: 'Unauthorized' }, 401)
    }

    await next()

    writeCookies(c)
  }
}

async function identify(c: Context, options: ClowkMiddlewareOptions): Promise<Response | undefined> {
  const { publishableKey, secretKey, cookieKey } = options

  const ctx: ClowkContext = { request: c.req.raw, cookies: clowkCookies(c.req.raw) }
  const settings: ClowkOptions = { ...(publishableKey && { publishableKey }), ...(secretKey && { secretKey }), ...(cookieKey && { cookieKey }) }

  const param = c.req.query(options.tokenParam ?? getConfig().tokenParam)
  const auth = param ? await verify(param, settings) : await currentClowk(ctx, settings)

  if (!auth) {
    setAuth(c, null, null)

    return
  }

  const token = param ?? (await currentToken(ctx, settings))
  const session = secretKey && token && auth.session_id ? await sessionOf(token, { secretKey, publishableKey }) : null

  setAuth(c, auth, session)

  if (!options.enforceActiveSession || session?.status === 'active') return

  writeCookies(c)

  if (options.onSessionExpired && session) return options.onSessionExpired(c, session)

  return c.json({ error: 'Session expired or inactive' }, 401)
}

function setAuth(c: Context, auth: JwtPayload | null, session: SessionInfo | null) {
  c.set('auth', auth)
  c.set('clowkSession', session)
}

/** After the answer exists, because Hono drops a header that was set before a `new Response()`. */
function writeCookies(c: Context) {
  for (const value of clowkCookies(c.req.raw).takeChanges()) c.header('set-cookie', value, { append: true })
}

async function verify(token: string, options: ClowkOptions): Promise<JwtPayload | null> {
  try {
    return await new JwtVerifier(options).verify(token)
  } catch (error) {
    if (error instanceof InvalidTokenError) return null

    throw error
  }
}

async function sessionOf(token: string, keys: { secretKey: string; publishableKey?: string }): Promise<SessionInfo | null> {
  try {
    const { session } = await new ClowkClient(keys).tokens.verifyWithSession(token)

    return session ?? null
  } catch {
    return null
  }
}
