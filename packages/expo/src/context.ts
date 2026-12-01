import { createContext } from 'react'
import type { JwtPayload, SessionInfo } from '@clowk/core'
import type { SignInOptions, SignInResult } from './session'

/** The same shape as `@clowk/react`, plus `signIn` and `signUp`, which open the auth session. */
export interface ClowkAuthState {
  user: JwtPayload | null
  token: string | null
  signedIn: boolean
  isLoading: boolean
  /** Always null in a native app: the session check needs a secret key, and an app can not hold one. */
  session: SessionInfo | null
  signIn: (options?: SignInOptions) => Promise<SignInResult>
  signUp: (options?: Omit<SignInOptions, 'screen'>) => Promise<SignInResult>
  signOut: () => void
  /** The token to send with a request, renewed when it is expired or close to it. */
  getToken: () => Promise<string | null>
}

export const ClowkContext = createContext<ClowkAuthState | null>(null)
