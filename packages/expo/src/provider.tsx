import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { TokenManagerState, TokenStorage } from '@clowk/core'
import { ClowkContext, type ClowkAuthState } from './context'
import { createClowk, type SignInOptions } from './session'

export interface ClowkProviderProps {
  children: ReactNode
  publishableKey: string
  /** The deep link Clowk sends the user back to, for example `myapp://auth`. */
  redirectUri: string
  subdomainUrl?: string
  /** Where the refresh token is kept. Defaults to `expo-secure-store`. */
  storage?: TokenStorage
  /** Renew this many seconds before the access token expires. */
  refreshSkew?: number
}

const SIGNED_OUT: TokenManagerState = { token: null, user: null, sessionId: null }

export function ClowkProvider({
  children,
  publishableKey,
  redirectUri,
  subdomainUrl,
  storage,
  refreshSkew,
}: ClowkProviderProps) {
  const [state, setState] = useState<TokenManagerState>(SIGNED_OUT)
  const [isLoading, setIsLoading] = useState(true)

  const clowk = useMemo(
    () => createClowk({ publishableKey, redirectUri, subdomainUrl, storage, refreshSkew, onChange: setState }),
    [publishableKey, redirectUri, subdomainUrl, storage, refreshSkew],
  )

  useEffect(() => {
    let cancelled = false

    clowk
      .restore()
      .catch(() => null)
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [clowk])

  const signIn = useCallback((options?: SignInOptions) => clowk.signIn(options), [clowk])
  const signUp = useCallback((options?: Omit<SignInOptions, 'screen'>) => clowk.signUp(options), [clowk])
  const getToken = useCallback(() => clowk.getToken(), [clowk])

  const signOut = useCallback(() => {
    void clowk.signOut()
  }, [clowk])

  const value = useMemo<ClowkAuthState>(
    () => ({
      user: state.user,
      token: state.token,
      signedIn: state.user !== null,
      isLoading,
      session: null,
      signIn,
      signUp,
      signOut,
      getToken,
    }),
    [state, isLoading, signIn, signUp, signOut, getToken],
  )

  return <ClowkContext.Provider value={value}>{children}</ClowkContext.Provider>
}
