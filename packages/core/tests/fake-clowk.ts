import nock from 'nock'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'

export const KEY = 'pk_test_app'
export const INSTANCE = 'https://acme.clowk.dev'

const API = 'https://api.clowk.dev'

export interface TokenOptions {
  audience?: string
  issuer?: string
  life?: number
  forged?: boolean
  kid?: string
  claims?: Record<string, unknown>
}

/** Answers as Clowk does: the instance of a key, its public keys, and the tokens of a session. */
export async function fakeClowk() {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const other = await generateKeyPair('RS256')
  const keys = [{ ...(await exportJWK(publicKey)), kid: 'one', alg: 'RS256', use: 'sig' }]

  const state = { calls: [] as string[], refused: false, down: false, life: 3600, refreshTokens: new Set<string>() }

  const token = ({ audience = KEY, issuer = 'clowk', life = state.life, forged = false, kid = 'one', claims = {} }: TokenOptions = {}) =>
    new SignJWT({ email: 'ana@example.com', email_verified: true, name: 'Ana', avatar_url: 'https://img.test/ana.png', provider: 'google', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid })
      .setSubject('user_1')
      .setIssuer(issuer)
      .setAudience(audience)
      .setExpirationTime(Math.floor(Date.now() / 1000) + life)
      .sign(forged ? other.privateKey : privateKey)

  const pair = async () => {
    const refresh = `rt_${crypto.randomUUID()}`

    state.refreshTokens.add(refresh)

    return { access_token: await token(), refresh_token: refresh, expires_in: state.life, refresh_expires_in: 604800, session_id: 's1' }
  }

  const answer = (name: string, reply: (body: Record<string, string>) => unknown) =>
    async function (this: unknown, _uri: string, body: unknown): Promise<[number, object]> {
      state.calls.push(name)

      if (state.down) return [503, { error: 'down' }]

      const value = await reply(body as Record<string, string>)

      return value ? [200, value as object] : [401, { error: 'no' }]
    }

  const start = () => {
    Object.assign(state, { calls: [], refused: false, down: false, life: 3600 })
    nock.cleanAll()
    nock.disableNetConnect()

    nock(API).persist().get('/api/v1/instances/search').query({ query: `publishable_key:${KEY}` }).reply(answer('instance', () => ({ instance: { subdomain_url: INSTANCE } })))

    const instance = nock(INSTANCE).persist()

    instance.get('/.well-known/jwks.json').reply(answer('jwks', () => ({ keys })))
    instance.post('/api/v1/sessions/exchange').reply(answer('exchange', () => !state.refused && pair()))
    instance.post('/api/v1/sessions/revoke').reply(answer('revoke', () => ({})))

    // Each refresh token works one time.
    instance.post('/api/v1/sessions/refresh').reply(answer('refresh', ({ refresh_token }) => !state.refused && state.refreshTokens.delete(refresh_token!) && pair()))
  }

  return { state, token, start }
}
