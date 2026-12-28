import type { ClowkConfig, TokenPair } from './types'
import { ClowkClient } from './sdk/client'
import { InvalidTokenError } from './errors'

/** A page and its parts can arrive together with the same token, and each refresh token works one time. */
const SHARED_FOR = 30_000

/** While Clowk does not answer, the requests must not wait for it one by one. */
const PAUSE = 10_000

const shared = new Map<string, Promise<TokenPair>>()

export type RefresherConfig = Pick<ClowkConfig, 'publishableKey' | 'subdomainUrl'>

/**
 * Changes tokens with Clowk, with only the publishable key.
 *
 * The sharing works inside one process. With more than one, the time that
 * Clowk gives to a token that was just changed keeps the session alive.
 */
export class TokenRefresher {
  private readonly client: ClowkClient

  constructor({ publishableKey, subdomainUrl }: RefresherConfig) {
    this.client = new ClowkClient({ publishableKey, apiBaseUrl: subdomainUrl ? `${subdomainUrl.replace(/\/+$/, '')}/api/v1` : null })
  }

  exchange(signInToken: string): Promise<TokenPair> {
    return this.client.sessionTokens.exchange(signInToken)
  }

  refresh(refreshToken: string): Promise<TokenPair> {
    const known = shared.get(refreshToken)

    if (known) return known

    const pair = this.client.sessionTokens.refresh(refreshToken)
    const forgetAfter = (time: number) => unref(setTimeout(() => shared.delete(refreshToken), time))

    shared.set(refreshToken, pair)

    pair.then(
      () => forgetAfter(SHARED_FOR),
      (error) => forgetAfter(error instanceof InvalidTokenError ? SHARED_FOR : PAUSE),
    )

    return pair
  }

  /** Ends the session on Clowk. The person leaves this app also when Clowk does not answer. */
  async revoke(refreshToken: string): Promise<void> {
    await this.client.sessionTokens.revoke(refreshToken).catch(() => {})
  }
}

export function clearSharedTokens(): void {
  shared.clear()
}

/** In Node.js and Bun, a timer must not keep the process alive. */
function unref(timer: unknown) {
  ;(timer as { unref?: () => void }).unref?.()
}
