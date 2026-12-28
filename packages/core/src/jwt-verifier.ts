import { type JWTVerifyOptions, decodeProtectedHeader, errors, jwtVerify } from 'jose'
import type { JwtPayload } from './types'
import { getConfig } from './config'
import { ConfigurationError, InvalidTokenError, UnavailableError } from './errors'
import { jwksFor } from './jwks'

export interface JwtVerifierOptions {
  publishableKey?: string | null
  subdomainUrl?: string | null
  jwksUrl?: string | null

  /** The default is the publishable key. With `false`, the audience is not checked. */
  audience?: string | false | null
  issuer?: string | null

  /** Only for the old tokens, signed with HS256. */
  secretKey?: string | null
}

const ASYMMETRIC_ALGORITHM = 'RS256'
const LEGACY_ALGORITHM = 'HS256'

/**
 * Checks a Clowk token.
 *
 * A token of today is signed with RS256, and the publishable key is enough: it
 * finds the instance and its public keys. The secret key is only for a token
 * signed with HS256.
 */
export class JwtVerifier {
  private readonly publishableKey: string | null
  private readonly subdomainUrl: string | null
  private readonly jwksUrl: string | null
  private readonly audience: string | false | null
  private readonly issuer: string | null
  private readonly secretKey: string | null

  constructor(options: JwtVerifierOptions = {}) {
    const config = getConfig()

    this.publishableKey = options.publishableKey ?? config.publishableKey
    this.subdomainUrl = options.subdomainUrl ?? config.subdomainUrl
    this.jwksUrl = options.jwksUrl ?? config.jwksUrl
    this.audience = options.audience ?? config.audience ?? this.publishableKey
    this.issuer = options.issuer !== undefined ? options.issuer : config.issuer
    this.secretKey = options.secretKey ?? config.secretKey
  }

  async verify(token: string): Promise<JwtPayload> {
    try {
      const { payload } = isAsymmetric(token) ? await this.verifyAsymmetric(token) : await this.verifyLegacy(token)

      return payload as JwtPayload
    } catch (error) {
      throw this.explain(error)
    }
  }

  /**
   * Every app trusts the same public keys, so only the audience says that a
   * token is for this one. Without that check, a token of another app opens
   * this app.
   */
  private async verifyAsymmetric(token: string) {
    if (this.audience === null) {
      // A server with only a secret key accepts only HS256, so for it this is a wrong token.
      if (this.secretKey) throw new InvalidTokenError('set publishableKey to accept RS256 tokens')

      throw new ConfigurationError('set publishableKey to verify RS256 tokens, or audience: false to accept the tokens of every app')
    }

    const { jwksUrl, subdomainUrl, publishableKey } = this
    const keys = await jwksFor({ jwksUrl, subdomainUrl, publishableKey })

    return jwtVerify(token, keys, {
      ...this.common(),
      algorithms: [ASYMMETRIC_ALGORITHM],
      requiredClaims: ['sub', 'exp'],
      ...(this.audience ? { audience: this.audience } : {}),
    })
  }

  private async verifyLegacy(token: string) {
    if (!this.secretKey) {
      // Localhost shares its cookies between ports, so the old token of another
      // app can arrive here. It is a wrong token, and not a wrong setup.
      if (this.publishableKey) throw new InvalidTokenError('the token is not signed with RS256')

      throw new ConfigurationError('missing Clowk secretKey')
    }

    return jwtVerify(token, new TextEncoder().encode(this.secretKey), { ...this.common(), algorithms: [LEGACY_ALGORITHM] })
  }

  private common(): JWTVerifyOptions {
    return this.issuer != null ? { issuer: this.issuer } : {}
  }

  private explain(error: unknown): Error {
    if (error instanceof ConfigurationError || error instanceof InvalidTokenError || error instanceof UnavailableError) return error

    const message = error instanceof Error ? error.message : String(error)

    // "The keys did not arrive" says nothing about the token. With one error
    // for both, a bad moment of the network signs everybody out.
    if (!isRefusal(error)) return new UnavailableError(`could not get the keys of Clowk: ${message}`)

    if (message.includes('"exp" claim')) return new InvalidTokenError('token expired')

    if (message.includes('"iss" claim')) return new InvalidTokenError(`invalid issuer: expected ${this.issuer}, got unexpected value`)

    return new InvalidTokenError(message)
  }
}

function isAsymmetric(token: string): boolean {
  try {
    return decodeProtectedHeader(token).alg === ASYMMETRIC_ALGORITHM
  } catch {
    return false
  }
}

/** jose has one general error for an answer that is not a key set. All its other errors, but the timeout, are about the token. */
function isRefusal(error: unknown): boolean {
  return error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout) && !(error instanceof errors.JWKSInvalid) && error.code !== 'ERR_JOSE_GENERIC'
}
