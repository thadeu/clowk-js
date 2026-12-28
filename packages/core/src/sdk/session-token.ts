import type { ClowkResponse } from '../http/response'
import type { CodeExchange, TokenPair } from '../types'
import { ConfigurationError, InvalidTokenError, UnavailableError } from '../errors'
import { Resource } from './resource'

/**
 * Token lifecycle for public clients. These endpoints authenticate with the
 * publishable key — a browser cannot hold a secret key, and the refresh token
 * is itself the credential.
 */
export class SessionTokenResource extends Resource {
  static resourcePath = 'sessions'

  /**
   * Trades the short-lived JWT handed back by the sign-in redirect for a
   * refresh-capable pair. Sign-in delivers its token in a query string, so it
   * must not be held onto: this is where it becomes something durable.
   */
  async exchange(token: string): Promise<TokenPair> {
    return this.send('exchange', { token })
  }

  /**
   * Trades the one-time code of a PKCE sign-in for the same pair. The code is
   * worth nothing without the verifier, so a deep link that another app reads
   * does not give it the session.
   */
  async exchangeCode({ code, codeVerifier, redirectUri }: CodeExchange): Promise<TokenPair> {
    const body = { code, code_verifier: codeVerifier, redirect_uri: redirectUri }

    return this.send('exchange', body)
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    return this.send('refresh', { refresh_token: refreshToken })
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.client.post(`${this.path()}/revoke`, { refresh_token: refreshToken })
  }

  /** A network that fails and a refused token are not the same: only the second one ends a session. */
  private async send(path: string, body: object): Promise<TokenPair> {
    const response = await this.client.post(`${this.path()}/${path}`, body).catch((error) => {
      if (error instanceof ConfigurationError) throw error

      throw new UnavailableError(`Clowk does not answer: ${error instanceof Error ? error.message : error}`)
    })

    return this.unwrap(response)
  }

  private unwrap(response: ClowkResponse): TokenPair {
    if (response.status >= 500 || response.status === 429) {
      throw new UnavailableError(`Clowk answered ${response.status}`)
    }

    if (!response.success) {
      throw new InvalidTokenError('Clowk rejected the token')
    }

    const parsed = response.bodyParsed as Record<string, unknown>
    const data = (parsed?.data ?? parsed) as Record<string, unknown>

    if (!data || typeof data.access_token !== 'string') {
      throw new InvalidTokenError('Clowk returned no access token')
    }

    return {
      accessToken: data.access_token,
      refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : null,
      expiresIn: typeof data.expires_in === 'number' ? data.expires_in : null,
      ...(typeof data.refresh_expires_in === 'number' ? { refreshExpiresIn: data.refresh_expires_in } : {}),
      sessionId: typeof data.session_id === 'string' ? data.session_id : null,
    }
  }
}
