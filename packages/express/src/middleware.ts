import type { NextFunction, Request, Response } from 'express'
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
import type { ClowkOptions, CookieJar, JwtPayload, SessionInfo } from '@clowk/core'

declare global {
  namespace Express {
    interface Request {
      auth?: JwtPayload | null
      clowkSession?: SessionInfo | null
    }
  }
}

export interface ClowkMiddlewareOptions {
  publishableKey?: string

  /** Only for the old tokens, signed with HS256, and for `enforceActiveSession`. */
  secretKey?: string
  tokenParam?: string
  cookieKey?: string
  enforceActiveSession?: boolean
  onSessionExpired?: (req: Request, res: Response, session: SessionInfo) => void
}

export interface ClowkRoutesOptions extends ClowkOptions {
  /** The public address of the app. Without it, Express says it, with its "trust proxy" setting. */
  url?: string
}

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>

interface Opened {
  request: globalThis.Request
  cookies: CookieJar
}

/** Sign-in, sign-up, callback and sign-out, under `/clowk`. */
export function clowkRoutes({ url, ...options }: ClowkRoutesOptions = {}): Handler {
  return async (req, res, next) => {
    try {
      const { request, cookies } = open(req)
      const answer = await answerRoute({ request, cookies, url }, options)

      if (!answer) return next()

      writeCookies(req, res)

      answer.headers.forEach((value, name) => res.setHeader(name, value))
      res.status(answer.status).send(await answer.text())
    } catch (error) {
      next(error)
    }
  }
}

/** Puts the person who signed in, or null, in `req.auth`. */
export function clowkMiddleware(options: ClowkMiddlewareOptions = {}): Handler {
  return async (req, res, next) => {
    try {
      if (await identify(req, res, options)) return
    } catch (error) {
      if (!(error instanceof UnavailableError)) return next(error)

      req.auth = null
      req.clowkSession = null
    }

    next()
  }
}

/** Lets only a person who signed in go on. The others get a 401. */
export function requireAuth(options: ClowkMiddlewareOptions = {}): Handler {
  return async (req, res, next) => {
    try {
      if (await identify(req, res, options)) return
    } catch (error) {
      if (!(error instanceof UnavailableError)) return next(error)

      // Not a 401: a client that gets one forgets its token.
      res.status(503).json({ error: 'The sign-in service does not answer' })

      return
    }

    if (!req.auth) {
      res.status(401).json({ error: 'Unauthorized' })

      return
    }

    next()
  }
}

/** True when it already answered. */
async function identify(req: Request, res: Response, options: ClowkMiddlewareOptions): Promise<boolean> {
  const { publishableKey, secretKey, cookieKey } = options

  const ctx = open(req)
  const settings: ClowkOptions = { ...(publishableKey && { publishableKey }), ...(secretKey && { secretKey }), ...(cookieKey && { cookieKey }) }

  const value = req.query?.[options.tokenParam ?? getConfig().tokenParam]
  const param = typeof value === 'string' && value ? value : null
  const auth = param ? await verify(param, settings) : await currentClowk(ctx, settings)

  writeCookies(req, res)

  req.auth = auth
  req.clowkSession = null

  if (!auth) return false

  const token = param ?? (await currentToken(ctx, settings))

  if (secretKey && token && auth.session_id) req.clowkSession = await sessionOf(token, { secretKey, publishableKey })

  if (!options.enforceActiveSession || req.clowkSession?.status === 'active') return false

  if (options.onSessionExpired && req.clowkSession) options.onSessionExpired(req, res, req.clowkSession)
  else res.status(401).json({ error: 'Session expired or inactive' })

  return true
}

const opened = new WeakMap<Request, Opened>()

/** The request in the form that the core reads. One request of Express is always the same one there. */
function open(req: Request): Opened {
  const known = opened.get(req)

  if (known) return known

  const headers = new Headers()

  for (const [name, value] of Object.entries(req.headers ?? {})) {
    if (value !== undefined && !name.startsWith(':')) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }

  // A step before this one can have the cookies without their header.
  if (!headers.has('cookie') && req.cookies) {
    headers.set('cookie', Object.entries(req.cookies).map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`).join('; '))
  }

  const address = new URL(req.originalUrl ?? req.url ?? '/', `${req.protocol ?? 'http'}://${headers.get('host') ?? 'localhost'}`)
  const request = new globalThis.Request(address, { method: req.method ?? 'GET', headers })
  const found = { request, cookies: clowkCookies(request) }

  opened.set(req, found)

  return found
}

function writeCookies(req: Request, res: Response) {
  for (const value of open(req).cookies.takeChanges()) res.append('set-cookie', value)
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
