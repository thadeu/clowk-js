import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import nock from 'nock'
import { ConfigurationError, InvalidTokenError, JwtVerifier, SubdomainResolver, UnavailableError, clearJwksCache, configure, resetConfig } from '../src'
import { INSTANCE, KEY, fakeClowk } from './fake-clowk'

let clowk: Awaited<ReturnType<typeof fakeClowk>>

const verify = (token: string, options = {}) => new JwtVerifier(options).verify(token)

describe('RS256 with only the publishable key', () => {
  beforeAll(async () => {
    clowk = await fakeClowk()
  })

  beforeEach(() => {
    resetConfig()
    configure({ publishableKey: KEY })
    clearJwksCache()
    SubdomainResolver.clearCache()
    clowk.start()
  })

  afterAll(() => {
    nock.cleanAll()
    nock.enableNetConnect()
  })

  it('finds the instance and its keys, and asks for them only one time', async () => {
    const payload = await verify(await clowk.token())

    await verify(await clowk.token())

    expect(payload).toMatchObject({ sub: 'user_1', email: 'ana@example.com', aud: KEY })
    expect(clowk.state.calls).toEqual(['instance', 'jwks'])
  })

  it('refuses the token of another app, another issuer, an old one, and a forged one', async () => {
    const wrong = [
      clowk.token({ audience: 'pk_test_other' }),
      clowk.token({ issuer: 'someone' }),
      clowk.token({ life: -60 }),
      clowk.token({ forged: true }),
      clowk.token({ kid: 'unknown' }),
    ]

    for (const token of wrong) await expect(verify(await token)).rejects.toThrow(InvalidTokenError)
  })

  it('refuses an HS256 token as a wrong token, because no secret key is set', async () => {
    const legacy = `${btoa('{"alg":"HS256"}')}.${btoa('{"sub":"user_1"}')}.x`.replace(/=/g, '')

    await expect(verify(legacy)).rejects.toThrow(InvalidTokenError)
  })

  it('refuses an RS256 token as a wrong token when only a secret key is set', async () => {
    configure({ publishableKey: null, secretKey: 'a-secret-key' })

    await expect(verify(await clowk.token())).rejects.toThrow(InvalidTokenError)
  })

  it('does not call a token wrong when the keys do not arrive, and tries again', async () => {
    const token = await clowk.token()

    clowk.state.down = true
    await expect(verify(token)).rejects.toThrow(UnavailableError)

    clowk.state.down = false
    await expect(verify(token)).resolves.toMatchObject({ sub: 'user_1' })
  })

  it('takes the address of the instance or of the keys, without a lookup', async () => {
    await verify(await clowk.token(), { subdomainUrl: `${INSTANCE}/` })
    await verify(await clowk.token(), { jwksUrl: `${INSTANCE}/.well-known/jwks.json` })

    expect(clowk.state.calls).not.toContain('instance')
  })

  it('does not accept the tokens of every app by accident', async () => {
    configure({ publishableKey: null })

    const token = await clowk.token({ audience: 'pk_test_other' })

    await expect(verify(token, { subdomainUrl: INSTANCE })).rejects.toThrow(ConfigurationError)
    await expect(verify(token, { subdomainUrl: INSTANCE, audience: false })).resolves.toMatchObject({ sub: 'user_1' })
  })
})
