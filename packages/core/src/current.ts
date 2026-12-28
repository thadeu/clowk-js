import type { JwtPayload } from './types'

/** The person who signed in: the claims of the token, and an `id`. It is a plain object, so a page or an answer can take it as it is. */
export interface CurrentUser extends JwtPayload {
  id: string
  email: string | null
  email_verified: boolean
  name: string | null
  avatar_url: string | null
  provider: string | null
}

export function currentFrom(claims: JwtPayload): CurrentUser {
  const text = (name: string) => {
    const value = claims[name]

    return typeof value === 'string' && value ? value : null
  }

  return {
    ...claims,
    id: claims.sub as string,
    email: text('email'),
    email_verified: claims.email_verified === true,
    name: text('name'),
    avatar_url: text('avatar_url'),
    provider: text('provider'),
  }
}
