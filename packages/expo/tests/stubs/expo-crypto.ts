import { createHash, randomBytes } from 'node:crypto'
import { vi } from 'vitest'

export enum CryptoDigestAlgorithm {
  SHA256 = 'SHA-256',
}

export enum CryptoEncoding {
  HEX = 'hex',
  BASE64 = 'base64',
}

export const getRandomBytes = vi.fn((byteCount: number) => new Uint8Array(randomBytes(byteCount)))

export const digestStringAsync = vi.fn(
  async (_algorithm: CryptoDigestAlgorithm, data: string, options?: { encoding?: CryptoEncoding }) =>
    createHash('sha256')
      .update(data)
      .digest(options?.encoding ?? CryptoEncoding.HEX),
)
