# @clowk/core

Foundation package for all Clowk JS SDKs. Runtime-agnostic — works in Node.js, Bun, Deno, Cloudflare Workers, and browsers.

This package provides configuration, HTTP client, SDK resources, JWT verification, sign-in with a session, subdomain resolution, and token extraction. All other `@clowk/*` packages depend on this.

## Install

```bash
npm install @clowk/core
```

## Architecture

```
@clowk/core
├── Configuration       ← Singleton config with sensible defaults
├── Errors              ← ClowkError hierarchy
├── HTTP Client         ← Native fetch + middleware stack (timeout, retry, logger)
├── SDK Client          ← Resource-oriented API (users, sessions, subdomains, tokens)
├── JWT Verifier        ← RS256 verification with the public keys of the instance, via jose
├── Sign-in             ← authenticateClowk, currentClowk and the routes, as the Ruby gem
├── Subdomain Resolver  ← Instance URL resolution + 60s cache
└── Token Extractor     ← Extract JWT from params, bearer header, or cookie
```

## Configuration

```typescript
import { configure, getConfig, resetConfig } from '@clowk/core'

configure({ publishableKey: process.env.CLOWK_PUBLISHABLE_KEY })

const config = getConfig()
console.log(config.apiBaseUrl) // https://api.clowk.dev/client/v1
```

### All settings

| Setting | Default | Description |
|---|---|---|
| `apiBaseUrl` | `https://api.clowk.dev/client/v1` | API endpoint |
| `appBaseUrl` | `https://app.clowk.in` | Dashboard URL |
| `publishableKey` | `null` | Instance publishable key. It is enough to sign in and to check a token |
| `secretKey` | `null` | Instance secret key. Only for the resources of the API, and for old HS256 tokens |
| `subdomainUrl` | `null` | Fallback auth domain URL |
| `afterSignInPath` | `/` | Redirect after sign in |
| `afterSignOutPath` | `/` | Redirect after sign out |
| `mountPath` | `/clowk` | Local mount prefix |
| `callbackPath` | `/clowk/oauth/callback` | OAuth callback route |
| `cookieKey` | `clowk_token` | Cookie name for token |
| `sessionKey` | `clowk` | Session key |
| `tokenParam` | `token` | Query param name for token |
| `issuer` | `clowk` | Expected JWT issuer |
| `audience` | the publishable key | Expected `aud`. `false` accepts the tokens of every app |
| `jwksUrl` | `null` | Address of the public keys, only when it is not the one of the instance |
| `refreshCookieKey` | `clowk_refresh_token` | Cookie name for the refresh token |
| `refreshSkew` | `60` (seconds) | Time before the end of the token when a new one is asked for |
| `signInFailedMessage` | `Authentication failed. Please try again.` | Message for `flash.error` |
| `httpOpenTimeout` | `5` (seconds) | Connection timeout |
| `httpReadTimeout` | `10` (seconds) | Read timeout |
| `httpWriteTimeout` | `10` (seconds) | Write timeout |
| `httpRetryAttempts` | `2` | Retries on network errors |
| `httpRetryInterval` | `0.05` (seconds) | Delay between retries |
| `httpLogger` | `null` | Optional logger instance |

## SDK Client

The main entry point for interacting with the Clowk API.

```typescript
import { ClowkClient } from '@clowk/core'

const client = new ClowkClient({
  secretKey: 'sk_live_...',
  publishableKey: 'pk_live_...',
})

// List users
const users = await client.users.list()
console.log(users.bodyParsed)

// Find a user
const user = await client.users.find('user_123')

// Search with Zendesk-style operators
const results = await client.users.search({ email: 'john@example.com', status: 'active' })
// GET /users/search?query=email:john@example.com+status:active

// Search with raw string (supports >, <, >= operators)
const recent = await client.users.search('created_at>2024-01-01 status:active')

// Delete a user
await client.users.destroy('user_123')
```

### Resources

| Resource | Path | Extra methods |
|---|---|---|
| `client.users` | `/users` | — |
| `client.sessions` | `/sessions` | — |
| `client.subdomains` | `/instances` | `findByPk(key)` |
| `client.tokens` | `/tokens` | `verify(token)` |

All resources inherit: `list()`, `find(id)`, `show(id)`, `search(query)`, `destroy(id)`.

```typescript
// Resolve subdomain by publishable key
const instance = await client.subdomains.findByPk('pk_live_xxx')
// GET /instances/search?query=publishable_key:pk_live_xxx

// Verify a token server-side via API
const result = await client.tokens.verify('eyJhbGci...')
// POST /tokens/verify { token: "eyJhbGci..." }
```

### Direct HTTP access

The client also exposes raw HTTP methods for custom endpoints:

```typescript
const response = await client.get('custom/endpoint')
const created = await client.post('custom/endpoint', { name: 'John' })
await client.put('custom/endpoint/1', { name: 'Jane' })
await client.patch('custom/endpoint/1', { active: true })
await client.delete('custom/endpoint/1')
```

## JWT Verifier

Verifies a token with [jose](https://github.com/panva/jose). Works in all runtimes. Tokens are signed with RS256: the publishable key finds the instance and its public keys, which stay in memory. A secret key is only for old HS256 tokens.

```typescript
import { JwtVerifier } from '@clowk/core'

const verifier = new JwtVerifier({
  publishableKey: 'pk_live_...',  // defaults to config.publishableKey
  issuer: 'clowk',                // defaults to config.issuer, null to skip
})

try {
  const payload = await verifier.verify('eyJhbGci...')
  console.log(payload.sub)   // "user_123"
  console.log(payload.email) // "john@example.com"
} catch (error) {
  // ConfigurationError — missing publishableKey
  // InvalidTokenError — expired, wrong signature, another app, bad issuer, malformed
  // UnavailableError — the public keys did not arrive: the token can be good
}
```

## Sign-in with a session

The same behavior as the Ruby gem, for a server that uses `Request` and `Response`. It needs only the publishable key.

```typescript
import { authenticateClowk, clowkCookies, clowkRoutes, configure, currentClowk } from '@clowk/core'

configure({ publishableKey: process.env.CLOWK_PUBLISHABLE_KEY })

async function handle(request: Request): Promise<Response> {
  const cookies = clowkCookies(request)
  const ctx = { request, cookies }

  // /clowk/sign_in, /clowk/sign_up, /clowk/sign_out and /clowk/oauth/callback
  const answer = (await clowkRoutes(ctx)) ?? (await authenticateClowk(ctx))

  if (answer) return cookies.save(answer)

  const user = await currentClowk(ctx)

  return cookies.save(Response.json({ email: user?.email, avatar_url: user?.avatar_url }))
}
```

Allow `<your app>/clowk/oauth/callback` as a redirect URI in the Clowk instance.

| Function | Ruby gem | Result |
|---|---|---|
| `authenticateClowk(ctx)` | `authenticate_clowk!` | Nothing for a person who signed in. For the others, the answer to send: the sign-in for a page, a 401 for a program, and a 503 when Clowk does not answer |
| `currentClowk(ctx)` | `current_clowk` | `{ id, email, email_verified, name, avatar_url, provider }` with the other claims, or `null` |
| `clowkSignedIn(ctx)` | `clowk_signed_in?` | `true` or `false` |
| `currentToken(ctx)` | `current_token` | An access token that is good now, to call another API |
| `clowkSignIn`, `clowkSignUp`, `clowkCallback`, `clowkSignOut` | The routes of the engine | A `Response`. `clowkRoutes` calls the correct one |

`ctx` has `request` and, if the server has them, `cookies`, `session`, `flash` and `url`:

- `cookies` keeps the access token and the refresh token. Without it, only an `Authorization: Bearer` header signs somebody in.
- `session` has `get`, `set` and `delete`, and it can have `clear`. The claims stay there under `clowk`, without the token. The browser must not be able to change it. Without a session, the claims come from the token on each request.
- `flash.error` gets a message when the sign-in does not work.
- `url` is the public address of the app, when a proxy changes the one of the request.

The access token is renewed one minute before its end. When Clowk refuses, the session ends. When Clowk does not answer, the person stays. The sharing of a refresh between requests works inside one process.

The parts of the gem that need the secret key are not here: `enforce_active_session` and the check of a session on each request.

## Subdomain Resolver

Resolves the auth URL for a Clowk instance. Caches results for 60 seconds.

```typescript
import { SubdomainResolver } from '@clowk/core'

// Resolve via API (uses publishableKey)
const resolver = new SubdomainResolver({ publishableKey: 'pk_live_xxx' })
const url = await resolver.resolveUrl()
// "https://myapp.clowk.dev"

// Or use a direct URL (no API call)
const direct = new SubdomainResolver({ subdomainUrl: 'https://myapp.clowk.dev' })
const url2 = await direct.resolveUrl()

// Clear cache (useful in tests)
SubdomainResolver.clearCache()
```

## Token Extractor

Extracts JWT tokens from incoming requests. Framework-agnostic.

```typescript
import { TokenExtractor } from '@clowk/core'

const extractor = new TokenExtractor()

// Priority: params → bearer header → cookie
const token = extractor.extract({
  params: { token: 'eyJ...' },                    // 1st priority
  headers: { authorization: 'Bearer eyJ...' },     // 2nd priority
  cookies: { clowk_token: 'eyJ...' },              // 3rd priority
})
```

## HTTP Client

Low-level HTTP client with middleware stack. Built on native `fetch`.

```typescript
import { HttpClient } from '@clowk/core'

const http = new HttpClient({
  baseUrl: 'https://api.example.com',
  headers: { 'X-Custom': 'value' },
  logger: console,         // logs [Clowk::Http] GET ... and [Clowk::Http] -> 200
  openTimeout: 5,
  readTimeout: 10,
  retryAttempts: 2,
})

const response = await http.get('/users')
console.log(response.status)     // 200
console.log(response.bodyParsed) // { data: [...] }
console.log(response.success)    // true
```

### Middleware stack

```
Request → Timeout → Retry → Logger → fetch()
```

- **Timeout** — aborts after `(openTimeout + readTimeout)` seconds
- **Retry** — retries on transient network errors only (ECONNRESET, ETIMEDOUT, etc). Does NOT retry HTTP 4xx/5xx
- **Logger** — logs request method + URL and response status code
- **Safety** — max response body size is 1 MB

## Errors

```typescript
import {
  ClowkError,          // base error
  ConfigurationError,  // missing keys, invalid config
  InvalidStateError,   // CSRF state mismatch
  InvalidTokenError,   // JWT decode/verify/expired/issuer errors
  UnavailableError,    // Clowk did not answer
} from '@clowk/core'

try {
  await verifier.verify(token)
} catch (error) {
  if (error instanceof InvalidTokenError) {
    console.log('Token problem:', error.message)
  }
  if (error instanceof ConfigurationError) {
    console.log('Config problem:', error.message)
  }
}
```

## Convenience namespace

```typescript
import Clowk from '@clowk/core'

Clowk.configure({ publishableKey: '...' })
const client = new Clowk.Client()
const config = Clowk.config
Clowk.reset()
```
