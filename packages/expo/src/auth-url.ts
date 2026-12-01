import { SignInError } from './errors'

export type AuthScreen = 'sign-in' | 'sign-up'

export interface AuthUrlParams {
  baseUrl: string
  redirectUri: string
  codeChallenge: string
  screen?: AuthScreen
}

/** The Clowk page the auth session opens. The challenge method is always S256. */
export function buildAuthUrl({ baseUrl, redirectUri, codeChallenge, screen = 'sign-in' }: AuthUrlParams): string {
  const query = [
    `redirect_uri=${encodeURIComponent(redirectUri)}`,
    `code_challenge=${encodeURIComponent(codeChallenge)}`,
    'code_challenge_method=S256',
  ].join('&')

  return `${baseUrl.replace(/\/+$/, '')}/${screen}?${query}`
}

/**
 * Reads one query param of a URL. It does not use `URL`: React Native does not
 * parse a custom scheme such as `myapp://auth` in the same way on every version.
 */
export function readParam(url: string, name: string): string | null {
  const query = url.split('#')[0].split('?')[1]

  if (!query) return null

  for (const pair of query.split('&')) {
    const [key, value = ''] = pair.split('=')

    if (decodeURIComponent(key) === name) return decodeURIComponent(value.replace(/\+/g, ' '))
  }

  return null
}

/** The one-time code of the redirect. Throws a `SignInError` when the redirect has an error or no code. */
export function readCode(url: string): string {
  const error = readParam(url, 'error')

  if (error) throw new SignInError(error, readParam(url, 'error_description'))

  const code = readParam(url, 'code')

  if (!code) throw new SignInError('missing_code', 'the sign-in redirect has no code')

  return code
}
