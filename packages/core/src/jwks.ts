import { type JWTVerifyGetKey, createRemoteJWKSet } from 'jose'
import { SubdomainResolver } from './subdomain-resolver'
import { ConfigurationError } from './errors'

export interface JwksSource {
  jwksUrl?: string | null
  subdomainUrl?: string | null
  publishableKey?: string | null
}

const WELL_KNOWN_PATH = '/.well-known/jwks.json'

/** After this time, the address of the instance is asked for again, and the old one stays in use until the answer comes. */
const ADDRESS_TTL = 10 * 60 * 1000

const keySets = new Map<string, JWTVerifyGetKey>()
const addresses = new Map<string, { url: Promise<string>; checkedAt: number }>()

/**
 * The public keys of a Clowk instance.
 *
 * They stay in the process, because checking a token must not cost a round
 * trip. `jose` asks again for a `kid` that it does not know, so a rotation of
 * the keys needs no work here, and it waits between two of those requests, so
 * a storm of false tokens does not reach Clowk.
 */
export async function jwksFor(source: JwksSource): Promise<JWTVerifyGetKey> {
  const url = source.jwksUrl ?? `${await addressOf(source)}${WELL_KNOWN_PATH}`
  const known = keySets.get(url)

  if (known) return known

  const keys = createRemoteJWKSet(new URL(url))

  keySets.set(url, keys)

  return keys
}

export function clearJwksCache(): void {
  keySets.clear()
  addresses.clear()
}

function addressOf(source: JwksSource): Promise<string> {
  if (source.subdomainUrl) return new SubdomainResolver(source).resolveUrl()

  const key = source.publishableKey

  if (!key) throw new ConfigurationError('set publishableKey, subdomainUrl or jwksUrl to verify RS256 tokens')

  const known = addresses.get(key)

  if (known && Date.now() - known.checkedAt < ADDRESS_TTL) return known.url

  const found = new SubdomainResolver(source).resolveUrl()

  // One bad moment of the network must not stop an app that already has the address.
  if (known) {
    known.checkedAt = Date.now()

    found.then(
      () => (known.url = found),
      () => {},
    )

    return known.url
  }

  addresses.set(key, { url: found, checkedAt: Date.now() })
  found.catch(() => addresses.delete(key))

  return found
}
