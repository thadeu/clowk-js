import * as Crypto from 'expo-crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const VERIFIER_BYTES = 32

/** Encodes bytes as base64url without padding (RFC 4648, section 5). */
export function base64UrlFromBytes(bytes: Uint8Array): string {
  let output = ''

  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]
    const second = bytes[index + 1]
    const third = bytes[index + 2]

    output += ALPHABET[first >> 2]
    output += ALPHABET[((first & 3) << 4) | ((second ?? 0) >> 4)]

    if (second === undefined) break

    output += ALPHABET[((second & 15) << 2) | ((third ?? 0) >> 6)]

    if (third === undefined) break

    output += ALPHABET[third & 63]
  }

  return output
}

/** Turns standard base64 into base64url without padding. */
export function base64UrlFromBase64(value: string): string {
  return value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * The secret of one sign-in: 32 random bytes as 43 base64url characters
 * (RFC 7636, section 4.1). It stays in memory and never leaves the app until
 * the code exchange.
 */
export function createCodeVerifier(): string {
  return base64UrlFromBytes(Crypto.getRandomBytes(VERIFIER_BYTES))
}

/** The S256 challenge of a verifier: base64url(sha256(verifier)) (RFC 7636, section 4.2). */
export async function createCodeChallenge(verifier: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  })

  return base64UrlFromBase64(digest)
}
