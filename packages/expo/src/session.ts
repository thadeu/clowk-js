import * as WebBrowser from 'expo-web-browser'
import { ConfigurationError, InvalidTokenError, SubdomainResolver, TokenManager, configure } from '@clowk/core'
import type { JwtPayload, TokenManagerState, TokenStorage } from '@clowk/core'
import { buildAuthUrl, readCode, type AuthScreen } from './auth-url'
import { createCodeChallenge, createCodeVerifier } from './pkce'
import { createSecureStorage } from './secure-storage'

export interface ClowkExpoOptions {
  publishableKey: string
  /** The deep link Clowk sends the user back to, for example `myapp://auth`. It must be in "Allowed Redirect URIs". */
  redirectUri?: string
  /** The auth URL of the instance. Without it, the publishable key is resolved through the Clowk API. */
  subdomainUrl?: string
  /** Where the refresh token is kept. Defaults to `expo-secure-store`. */
  storage?: TokenStorage
  /** Renew this many seconds before the access token expires. */
  refreshSkew?: number
  onChange?: (state: TokenManagerState) => void
}

export interface SignInOptions {
  redirectUri?: string
  screen?: AuthScreen
  /** iOS: do not share cookies with Safari, so the user is asked to sign in each time. */
  preferEphemeralSession?: boolean
}

export type SignInResult =
  | { status: 'signed_in'; token: string; user: JwtPayload | null; sessionId: string | null }
  | { status: 'cancelled' }

/**
 * One Clowk session of a native app: the PKCE sign-in, the token that renews
 * itself, and the sign-out. The access token stays in memory and the refresh
 * token in `expo-secure-store`.
 */
export class ClowkSession {
  readonly publishableKey: string
  readonly manager: TokenManager

  private readonly redirectUri: string | null
  private readonly subdomainUrl: string | null

  constructor(options: ClowkExpoOptions) {
    this.publishableKey = options.publishableKey
    this.redirectUri = options.redirectUri ?? null
    this.subdomainUrl = options.subdomainUrl ?? null

    configure({ publishableKey: options.publishableKey, ...(this.subdomainUrl ? { subdomainUrl: this.subdomainUrl } : {}) })

    this.manager = new TokenManager({
      publishableKey: options.publishableKey,
      storage: options.storage ?? createSecureStorage(),
      refreshSkew: options.refreshSkew,
      onChange: options.onChange,
    })
  }

  /**
   * Opens the Clowk page in the system auth session (ASWebAuthenticationSession
   * on iOS, Custom Tabs on Android) and trades the code of the redirect for the
   * token pair. The code verifier lives only inside this call.
   */
  async signIn(options: SignInOptions = {}): Promise<SignInResult> {
    const redirectUri = options.redirectUri ?? this.redirectUri

    if (!redirectUri) throw new ConfigurationError('set redirectUri to sign in, for example myapp://auth')

    const codeVerifier = createCodeVerifier()
    const codeChallenge = await createCodeChallenge(codeVerifier)

    const baseUrl = await this.resolveBaseUrl()
    const url = buildAuthUrl({ baseUrl, redirectUri, codeChallenge, screen: options.screen })

    const result = await WebBrowser.openAuthSessionAsync(url, redirectUri, {
      preferEphemeralSession: options.preferEphemeralSession,
    })

    if (result.type !== 'success') return { status: 'cancelled' }

    const code = readCode(result.url)
    const token = await this.manager.exchangeCode({ code, codeVerifier, redirectUri })

    if (!token) throw new InvalidTokenError('Clowk returned no access token')

    return { status: 'signed_in', token, user: this.manager.currentUser, sessionId: this.manager.currentSessionId }
  }

  signUp(options: Omit<SignInOptions, 'screen'> = {}): Promise<SignInResult> {
    return this.signIn({ ...options, screen: 'sign-up' })
  }

  /** Rebuilds the session from the stored refresh token, for example when the app starts. */
  restore(): Promise<string | null> {
    return this.manager.restore()
  }

  /** The token to send with a request. It is renewed before it ends. */
  getToken(): Promise<string | null> {
    return this.manager.getToken()
  }

  /** Revokes the refresh token in Clowk and clears the local state. */
  signOut(): Promise<void> {
    return this.manager.signOut()
  }

  private resolveBaseUrl(): Promise<string> {
    return new SubdomainResolver({ publishableKey: this.publishableKey, subdomainUrl: this.subdomainUrl }).resolveUrl()
  }
}

let current: ClowkSession | null = null

/** Makes the session that `signIn`, `getToken` and `signOut` use. Call it one time when the app starts. */
export function createClowk(options: ClowkExpoOptions): ClowkSession {
  current = new ClowkSession(options)

  return current
}

/** The session of the last `createClowk`, `signIn` or `<ClowkProvider>`. */
export function currentClowk(): ClowkSession {
  if (!current) throw new ConfigurationError('call createClowk({ publishableKey }) or signIn() before this')

  return current
}

export function resetClowk(): void {
  current = null
}

function sessionFor(options: ClowkExpoOptions): ClowkSession {
  if (current && current.publishableKey === options.publishableKey) return current

  return createClowk(options)
}

/** Signs the user in with PKCE. It reuses the session of the same publishable key. */
export function signIn(options: ClowkExpoOptions & SignInOptions): Promise<SignInResult> {
  return sessionFor(options).signIn(options)
}

export function signUp(options: ClowkExpoOptions & Omit<SignInOptions, 'screen'>): Promise<SignInResult> {
  return sessionFor(options).signUp(options)
}

export function getToken(): Promise<string | null> {
  return currentClowk().getToken()
}

export function signOut(): Promise<void> {
  return currentClowk().signOut()
}
