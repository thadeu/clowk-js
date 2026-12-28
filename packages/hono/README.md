# @clowk/hono

Hono middleware for Clowk authentication. Extracts and verifies JWTs from incoming requests and sets the decoded user on `c.get('auth')`.

Works on Cloudflare Workers, Bun, Deno, and Node.js.

## Install

```bash
npm install @clowk/hono @clowk/core
```

## Quick Start

```typescript
import { Hono } from 'hono'
import { configure } from '@clowk/core'
import { clowkMiddleware, requireAuth } from '@clowk/hono'

configure({ publishableKey: process.env.CLOWK_PUBLISHABLE_KEY })

const app = new Hono()

// Apply to all routes — sets c.get('auth') (or null)
app.use('*', clowkMiddleware())

// Public route — auth may be null
app.get('/', (c) => {
  const auth = c.get('auth')
  if (auth) {
    return c.json({ message: `Hello, ${auth.email}` })
  }
  return c.json({ message: 'Hello, visitor' })
})

// Protected route — returns 401 if no valid token
app.use('/api/*', requireAuth())

app.get('/api/me', (c) => {
  const auth = c.get('auth')
  return c.json({ user: auth })
})

export default app
```

## API

### `clowkMiddleware(options?)`

Creates middleware that extracts the JWT, verifies it, and sets the context variable `auth`.

```typescript
app.use('*', clowkMiddleware({
  publishableKey: 'pk_live_...', // optional, defaults to config.publishableKey
  tokenParam: 'token',        // query param name (default: "token")
  cookieKey: 'clowk_token',   // cookie name (default: "clowk_token")
}))
```

**Token extraction order:**
1. Query parameter: `?token=eyJ...`
2. Authorization header: `Bearer eyJ...`
3. Cookie: `clowk_token=eyJ...`

**Behavior:**
- Valid token → `c.get('auth')` contains the decoded JWT payload
- No token → `c.get('auth')` returns `null`, request continues
- Invalid token → `c.get('auth')` returns `null`, request continues

### `requireAuth(options?)`

Same as `clowkMiddleware`, but returns `401 Unauthorized` if no valid token is present.

```typescript
app.use('/api/*', requireAuth())
```

When Clowk does not answer and its public keys are not in memory, the answer is a 503, and not a 401.

Response when unauthorized:
```json
{ "error": "Unauthorized" }
```

## Examples

### Cloudflare Workers

```typescript
import { Hono } from 'hono'
import { configure } from '@clowk/core'
import { clowkMiddleware, requireAuth } from '@clowk/hono'

type Bindings = {
  CLOWK_PUBLISHABLE_KEY: string
}

const app = new Hono<{ Bindings: Bindings }>()

// Configure per-request (Workers have no global state)
app.use('*', async (c, next) => {
  configure({ publishableKey: c.env.CLOWK_PUBLISHABLE_KEY })
  await next()
})

app.use('*', clowkMiddleware())

app.get('/api/me', (c) => {
  const auth = c.get('auth')
  if (!auth) return c.json({ error: 'Unauthorized' }, 401)
  return c.json({ id: auth.sub, email: auth.email })
})

export default app
```

### API with route groups

```typescript
import { Hono } from 'hono'
import { configure } from '@clowk/core'
import { clowkMiddleware, requireAuth } from '@clowk/hono'

configure({ publishableKey: process.env.CLOWK_PUBLISHABLE_KEY })

const app = new Hono()

// Public routes
app.get('/health', (c) => c.json({ status: 'ok' }))

// Routes with optional auth
const publicApi = new Hono()
publicApi.use('*', clowkMiddleware())
publicApi.get('/posts', (c) => {
  const auth = c.get('auth')
  return c.json({ posts: getPosts(), viewer: auth?.sub ?? null })
})

// Protected routes
const protectedApi = new Hono()
protectedApi.use('*', requireAuth())
protectedApi.get('/me', (c) => {
  const auth = c.get('auth')!
  return c.json({ id: auth.sub, email: auth.email })
})
protectedApi.get('/settings', (c) => {
  const auth = c.get('auth')!
  return c.json({ settings: getSettings(auth.sub!) })
})

app.route('/api', publicApi)
app.route('/api', protectedApi)

export default app
```

### Sign-in, sign-up and sign-out

```typescript
import { clowkMiddleware, clowkRoutes, requireAuth } from '@clowk/hono'

app.use('*', clowkMiddleware())
app.use(clowkRoutes())
```

`clowkRoutes` answers these addresses, with only the publishable key:

| Address | Result |
|---|---|
| `/clowk/sign_in?return_to=/orders` | Goes to the sign-in of the instance, and comes back to `/orders` |
| `/clowk/sign_up` | The same, for the sign-up |
| `/clowk/oauth/callback` | Checks `state` and the token, and writes the cookies |
| `/clowk/sign_out` | Ends the session here and on Clowk |

Allow `<your app>/clowk/oauth/callback` as a redirect URI in the Clowk instance. Behind a proxy, use `clowkRoutes({ url: 'https://app.example.com' })`.

The access token is renewed before its end, and `clowkMiddleware` writes the new cookies.

## TypeScript

The middleware extends Hono's context variable map:

```typescript
declare module 'hono' {
  interface ContextVariableMap {
    auth: JwtPayload | null
  }
}
```

Access `c.get('auth')` with full type safety:

```typescript
app.get('/api/me', (c) => {
  const auth = c.get('auth') // typed as JwtPayload | null
  if (!auth) return c.json({ error: 'Unauthorized' }, 401)
  return c.json({ id: auth.sub, email: auth.email })
})
```
