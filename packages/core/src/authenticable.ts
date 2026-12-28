import type { ClowkConfig, JwtPayload, TokenPair } from './types'
import { getConfig } from './config'
import { type CurrentUser, currentFrom } from './current'
import { ClowkError, ConfigurationError, InvalidStateError, InvalidTokenError, UnavailableError } from './errors'
import { JwtVerifier } from './jwt-verifier'
import { SubdomainResolver } from './subdomain-resolver'
import { decodeClaims } from './token-manager'
import { TokenRefresher } from './token-refresher'

export interface ClowkCookieOptions {
  path: string
  expires?: Date
  httpOnly: boolean
  sameSite: 'lax'
  secure: boolean
}

export interface ClowkCookies {
  get(name: string): string | null | undefined
  set(name: string, value: string, options: ClowkCookieOptions): void
  delete(name: string, options?: { path?: string }): void
}

/** Values that only this browser has, and that it cannot change. */
export interface ClowkSessionStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
  delete(key: string): void
  clear?(): void
}

/**
 * What these functions need from a request. The context of a framework with
 * the same names is already one.
 */
export interface ClowkContext {
  request: Request

  /** Without cookies, only a token in the `Authorization` header signs somebody in. */
  cookies?: ClowkCookies

  /** Without it, the claims come from the token on each request. */
  session?: ClowkSessionStore

  /** The public address of the app, when a proxy changes the one of the request. */
  url?: string

  /** The callback calls `error` when the sign-in does not work. In a page, it can also be the text of a message. */
  flash?: { error?: string | ((text: string) => void) }
}

/** What the session of the app keeps, under `sessionKey`. */
export interface ClowkSession {
  user: JwtPayload

  /** Seconds. */
  signed_in_at: number

  /** Seconds. The end of the session on Clowk. */
  expires_at?: number
}

export type ClowkOptions = Partial<ClowkConfig>

interface Flow {
  state: string
  return_to: string
}

/** What is already known about one request. */
interface Known {
  current?: Promise<CurrentUser | null>
  pair?: Promise<TokenPair | null>
}

/** Clowk's own default, for a server that does not say when the session ends. */
const FALLBACK_SESSION_LIFETIME = 7 * 24 * 60 * 60

const FLOW = 'clowk_auth_flow'
const FLOW_LIFETIME = 10 * 60

const requests = new WeakMap<Request, Map<string, Known>>()

/**
 * The person who signed in, or null.
 *
 * @example
 * const user = await currentClowk(ctx)
 *
 * user?.email
 * user?.avatar_url
 */
export function currentClowk(ctx: ClowkContext, options?: ClowkOptions): Promise<CurrentUser | null> {
  const visit = new Visit(ctx, options)

  return (visit.known.current ??= visit.current())
}

export async function clowkSignedIn(ctx: ClowkContext, options?: ClowkOptions): Promise<boolean> {
  return (await currentClowk(ctx, options)) !== null
}

/**
 * Lets only a person who signed in go on. For all the others it returns the
 * answer to send: a page goes to the sign-in and comes back, and a program
 * gets a 401. When Clowk does not answer, that is a 503, and not a 401: a
 * client that gets a 401 forgets its token.
 */
export async function authenticateClowk(ctx: ClowkContext, options?: ClowkOptions): Promise<Response | undefined> {
  try {
    return (await currentClowk(ctx, options)) ? undefined : new Visit(ctx, options).unauthenticated()
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error

    return Response.json({ error: 'The sign-in service does not answer' }, { status: 503, headers: { 'retry-after': '10' } })
  }
}

/** An access token that is good now, to call another API as this person. */
export function currentToken(ctx: ClowkContext, options?: ClowkOptions): Promise<string | null> {
  return new Visit(ctx, options).token()
}

/** GET /clowk/sign_in: goes to the sign-in page of the Clowk instance. */
export function clowkSignIn(ctx: ClowkContext, options?: ClowkOptions): Promise<Response> {
  return new Visit(ctx, options).leave('sign-in')
}

/** GET /clowk/sign_up: goes to the sign-up page of the Clowk instance. */
export function clowkSignUp(ctx: ClowkContext, options?: ClowkOptions): Promise<Response> {
  return new Visit(ctx, options).leave('sign-up')
}

/** GET /clowk/oauth/callback: the person comes back from Clowk with a token. */
export function clowkCallback(ctx: ClowkContext, options?: ClowkOptions): Promise<Response> {
  return new Visit(ctx, options).comeBack()
}

/** Ends the session here and on Clowk, and goes to `return_to` or to `afterSignOutPath`. */
export function clowkSignOut(ctx: ClowkContext, options?: ClowkOptions): Promise<Response> {
  return new Visit(ctx, options).goOut()
}

/**
 * All the addresses of the sign-in, for a server with one place for them: the
 * answer, or undefined for an address that is not one of these.
 */
export async function clowkRoutes(ctx: ClowkContext, options?: ClowkOptions): Promise<Response | undefined> {
  const { mountPath, callbackPath } = { ...getConfig(), ...options }
  const { pathname } = new URL(ctx.request.url)
  const { method } = ctx.request

  if (pathname === `${mountPath}/sign_out` && ['GET', 'POST', 'DELETE'].includes(method)) return clowkSignOut(ctx, options)

  if (method !== 'GET') return undefined

  if (pathname === `${mountPath}/sign_in`) return clowkSignIn(ctx, options)

  if (pathname === `${mountPath}/sign_up`) return clowkSignUp(ctx, options)

  return pathname === callbackPath ? clowkCallback(ctx, options) : undefined
}

class Visit {
  readonly config: ClowkConfig
  readonly known: Known
  private readonly refresher: TokenRefresher

  constructor(
    private readonly ctx: ClowkContext,
    options: ClowkOptions = {},
  ) {
    this.config = { ...getConfig(), ...options }
    this.refresher = new TokenRefresher(this.config)
    this.known = this.recall()
  }

  async current(): Promise<CurrentUser | null> {
    const bearer = this.bearer()

    // A program has no session: it sends its token on each request.
    if (bearer) return this.fromToken(bearer)

    const held = this.held()

    if (held?.expires_at && held.expires_at <= now()) {
      // With a refresh token, Clowk says if the session is over.
      if (!this.cookie(this.config.refreshCookieKey)) {
        await this.signOut({ revoke: false })

        return null
      }

      this.ctx.session?.delete(this.config.sessionKey)
    }

    const token = this.isRefreshDue() ? await this.freshToken() : this.cookie(this.config.cookieKey)

    // Read again: a refresh that Clowk refused ended the session.
    const user = this.held()?.user

    if (user) return currentFrom(user)

    return token ? this.fromToken(token, true) : null
  }

  async token(): Promise<string | null> {
    const bearer = this.bearer()

    if (bearer) return bearer

    return this.isRefreshDue() ? this.freshToken() : this.cookie(this.config.cookieKey)
  }

  unauthenticated(): Response {
    const { method, headers, url } = this.ctx.request

    if (this.bearer() || !headers.get('accept')?.includes('text/html')) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const { pathname, search } = new URL(url)

    // The browser comes back with GET, so only an address of GET can be the return.
    const query = method === 'GET' ? `?${new URLSearchParams({ return_to: pathname + search })}` : ''

    return redirect(`${this.config.mountPath}/sign_in${query}`)
  }

  async leave(page: 'sign-in' | 'sign-up'): Promise<Response> {
    const returnTo = new URL(this.ctx.request.url).searchParams.get('return_to')
    const state = randomState()

    const instance = await new SubdomainResolver(this.config).resolveUrl()

    this.keepFlow({ state, return_to: this.safePath(returnTo) ?? this.config.afterSignInPath })

    const callback = `${this.origin()}${this.config.callbackPath}?${new URLSearchParams({ state })}`

    return redirect(`${instance}/${page}?${new URLSearchParams({ redirect_uri: callback })}`)
  }

  async comeBack(): Promise<Response> {
    const query = new URL(this.ctx.request.url).searchParams
    const flow = this.takeFlow()

    try {
      // Without this, a link of another person signs the visitor in to the account of that person.
      if (!flow || query.get('state') !== flow.state) throw new InvalidStateError('invalid state')

      const token = query.get(this.config.tokenParam)

      if (!token) throw new InvalidTokenError('missing token')

      const user = await this.verifier().verify(token)

      this.ctx.session?.clear?.()

      const pair = await this.exchange(token)

      // What an earlier step of this request knew is about the visitor before the sign-in.
      Object.assign(this.known, { current: undefined, pair: undefined })

      if (pair) this.adopt(pair)
      else this.writeToken(token)

      this.keep(user, pair ? endOf(pair) : user.exp)

      return redirect(this.safePath(flow.return_to) ?? this.config.afterSignInPath)
    } catch (error) {
      if (!(error instanceof ClowkError) || error instanceof ConfigurationError) throw error

      this.log(`Authentication failed: ${error.name} - ${error.message}`)

      const write = this.ctx.flash?.error

      if (typeof write === 'function') write(this.config.signInFailedMessage)

      return redirect(this.config.afterSignOutPath)
    }
  }

  async goOut(): Promise<Response> {
    await this.signOut()

    return redirect(this.safePath(new URL(this.ctx.request.url).searchParams.get('return_to')) ?? this.config.afterSignOutPath)
  }

  async signOut({ revoke = true } = {}): Promise<void> {
    const refresh = this.cookie(this.config.refreshCookieKey)

    if (revoke && refresh) await this.refresher.revoke(refresh)

    this.ctx.session?.delete(this.config.sessionKey)
    this.ctx.cookies?.delete(this.config.cookieKey, { path: '/' })
    this.ctx.cookies?.delete(this.config.refreshCookieKey, { path: '/' })

    Object.assign(this.known, { current: Promise.resolve(null), pair: Promise.resolve(null) })
  }

  /** The sign-in token alone also opens the app, but only for its own short life. */
  private async exchange(token: string): Promise<TokenPair | null> {
    if (!this.ctx.cookies) return null

    try {
      return await this.refresher.exchange(token)
    } catch (error) {
      if (!(error instanceof InvalidTokenError || error instanceof UnavailableError)) throw error

      this.log(`Token exchange skipped: ${error.message}`)

      return null
    }
  }

  private async fromToken(token: string, isKept = false): Promise<CurrentUser | null> {
    try {
      const user = await this.verifier().verify(token)

      if (isKept) {
        const pair = await this.known.pair

        this.keep(user, pair ? endOf(pair) : user.exp)
      }

      return currentFrom(user)
    } catch (error) {
      if (error instanceof InvalidTokenError) return null

      throw error
    }
  }

  private isRefreshDue(): boolean {
    if (!this.cookie(this.config.refreshCookieKey)) return false

    const token = this.cookie(this.config.cookieKey)
    const expires = token ? decodeClaims(token)?.exp : undefined

    return !expires || expires - this.config.refreshSkew <= now()
  }

  private async freshToken(): Promise<string | null> {
    const pair = await (this.known.pair ??= this.renew(this.cookie(this.config.refreshCookieKey)!))

    return pair?.accessToken ?? this.cookie(this.config.cookieKey)
  }

  /**
   * A refusal says that the session is over on Clowk, so the one here ends too.
   * No answer says nothing, and the person stays until the session ends.
   */
  private async renew(refreshToken: string): Promise<TokenPair | null> {
    try {
      const pair = await this.refresher.refresh(refreshToken)

      this.adopt(pair)

      return pair
    } catch (error) {
      if (error instanceof InvalidTokenError) await this.signOut({ revoke: false })
      else if (!(error instanceof UnavailableError)) throw error

      return null
    }
  }

  /** The cookies end with the session on Clowk. One without an end goes away when the browser, or an installed app, closes. */
  private adopt(pair: TokenPair): void {
    const end = endOf(pair)

    this.writeCookie(this.config.cookieKey, pair.accessToken, end)

    if (pair.refreshToken) this.writeCookie(this.config.refreshCookieKey, pair.refreshToken, end)

    const held = this.held()

    // The new token was signed a moment ago, so its claims are the newest ones.
    if (held) this.ctx.session?.set(this.config.sessionKey, { ...held, user: decodeClaims(pair.accessToken) ?? held.user, expires_at: end })
  }

  private writeToken(token: string): void {
    // One that stays here can be of the person before, and it would bring that person back.
    this.ctx.cookies?.delete(this.config.refreshCookieKey, { path: '/' })

    this.writeCookie(this.config.cookieKey, token, decodeClaims(token)?.exp)
  }

  private keep(user: JwtPayload, end?: number): void {
    const session: ClowkSession = { user, signed_in_at: now(), ...(end ? { expires_at: end } : {}) }

    this.ctx.session?.set(this.config.sessionKey, session)
  }

  private held(): ClowkSession | undefined {
    const held = this.ctx.session?.get(this.config.sessionKey) as ClowkSession | undefined

    return held?.user ? held : undefined
  }

  private keepFlow(flow: Flow): void {
    if (this.ctx.session) return this.ctx.session.set(FLOW, flow)

    if (!this.ctx.cookies) throw new ConfigurationError('the sign-in needs a session or cookies')

    this.writeCookie(FLOW, encodeURIComponent(JSON.stringify(flow)), now() + FLOW_LIFETIME)
  }

  /** It works one time. */
  private takeFlow(): Flow | undefined {
    if (this.ctx.session) {
      const flow = this.ctx.session.get(FLOW) as Flow | undefined

      this.ctx.session.delete(FLOW)

      return flow
    }

    const text = this.cookie(FLOW)

    this.ctx.cookies?.delete(FLOW, { path: '/' })

    try {
      return text ? (JSON.parse(decodeURIComponent(text)) as Flow) : undefined
    } catch {
      return undefined
    }
  }

  /** Only the header or the cookie. A token in any address would skip the check of `state`, and stay in the logs. */
  private bearer(): string | null {
    return /^Bearer (\S+)$/i.exec(this.ctx.request.headers.get('authorization') ?? '')?.[1] ?? null
  }

  private cookie(name: string): string | null {
    return this.ctx.cookies?.get(name) || null
  }

  private writeCookie(name: string, value: string, end?: number): void {
    this.ctx.cookies?.set(name, value, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.origin().startsWith('https:'),
      ...(end ? { expires: new Date(end * 1000) } : {}),
    })
  }

  private verifier(): JwtVerifier {
    return new JwtVerifier(this.config)
  }

  private origin(): string {
    return new URL(this.ctx.url ?? this.ctx.request.url).origin
  }

  /** In Clowk's own words, because the person only sees "try again". */
  private log(message: string): void {
    const line = `[Clowk] ${message}`

    if (this.config.httpLogger) this.config.httpLogger.info(line)
    else console.warn(line)
  }

  /** One request can have more than one instance of Clowk, and each one has its own person. */
  private recall(): Known {
    const { request } = this.ctx
    const all = requests.get(request) ?? new Map<string, Known>()
    const id = JSON.stringify([this.config.publishableKey, this.config.subdomainUrl, this.config.sessionKey, this.config.cookieKey])
    const known = all.get(id) ?? {}

    requests.set(request, all.set(id, known))

    return known
  }

  /** Only an address of this app, so that a link cannot send the person to another site after the sign-in. */
  private safePath(value: string | null | undefined): string | undefined {
    const origin = this.origin()

    if (!value || !URL.canParse(value, origin)) return undefined

    const url = new URL(value, origin)

    return url.origin === origin && !url.pathname.startsWith('//') ? url.pathname + url.search : undefined
  }
}

const now = () => Math.floor(Date.now() / 1000)

const endOf = (pair: TokenPair) => now() + (pair.refreshExpiresIn ?? FALLBACK_SESSION_LIFETIME)

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to } })

function randomState(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
