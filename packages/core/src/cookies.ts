import type { ClowkCookieOptions, ClowkCookies } from './authenticable'

export interface CookieJar extends ClowkCookies {
  /** The values for the `Set-Cookie` headers of the answer. A second call has only what changed after the first. */
  takeChanges(): string[]

  /** Puts the changes in an answer. */
  save(response: Response): Response
}

const jars = new WeakMap<Request, CookieJar>()

/**
 * The cookies of a request, for a server that has no functions for them. One
 * request has one jar, so two steps of a server cannot write two values for the
 * same cookie.
 */
export function clowkCookies(request: Request): CookieJar {
  const known = jars.get(request)

  if (known) return known

  const values = parse(request.headers.get('cookie') ?? '')
  const changed = new Map<string, string>()

  const jar: CookieJar = {
    get: (name) => values.get(name),

    set(name, value, options) {
      values.set(name, value)
      changed.set(name, serialize(name, value, options))
    },

    delete(name, options) {
      values.delete(name)
      changed.set(name, `${name}=; Path=${options?.path ?? '/'}; Max-Age=0; HttpOnly; SameSite=Lax`)
    },

    takeChanges() {
      const all = [...changed.values()]

      changed.clear()

      return all
    },

    save(response) {
      if (!changed.size) return response

      // The headers of some answers, such as one from fetch, cannot change.
      const answer = new Response(response.body, response)

      for (const value of jar.takeChanges()) answer.headers.append('set-cookie', value)

      return answer
    },
  }

  jars.set(request, jar)

  return jar
}

function parse(header: string): Map<string, string> {
  const values = new Map<string, string>()

  for (const pair of header.split(';')) {
    const at = pair.indexOf('=')

    if (at > 0) values.set(pair.slice(0, at).trim(), decode(pair.slice(at + 1).trim()))
  }

  return values
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function serialize(name: string, value: string, options: ClowkCookieOptions): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${options.path}`]

  if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`)

  if (options.httpOnly) parts.push('HttpOnly')

  if (options.secure) parts.push('Secure')

  parts.push('SameSite=Lax')

  return parts.join('; ')
}
