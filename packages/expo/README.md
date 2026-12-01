# @clowk/expo

Clowk sign-in for Expo and React Native apps, with PKCE (RFC 7636, RFC 8252).

The deep link that comes back to the app carries a one-time `code`, not the token. The code is
worth nothing without a secret (`code_verifier`) that never leaves the app, so another app that
registers the same scheme can not take the session.

## Install

```bash
npx expo install expo-crypto expo-web-browser expo-secure-store
pnpm add @clowk/expo
```

In the Clowk dashboard, add the deep link of the app (for example `myapp://auth`) to
**Instance Settings → Allowed Redirect URIs**. The scheme is the `scheme` of `app.json`.

## Quick start

```tsx
import { Button, Text } from 'react-native'
import { ClowkProvider, useAuth } from '@clowk/expo'

export default function App() {
  return (
    <ClowkProvider publishableKey="pk_live_..." redirectUri="myapp://auth">
      <Home />
    </ClowkProvider>
  )
}

function Home() {
  const { user, signedIn, isLoading, signIn, signOut } = useAuth()

  if (isLoading) return <Text>Loading...</Text>

  if (!signedIn) return <Button title="Sign in" onPress={() => signIn()} />

  return <Button title={`Sign out ${user?.email}`} onPress={signOut} />
}
```

## How the sign-in works

```
signIn()
    ↓  makes code_verifier (expo-crypto) and code_challenge = base64url(sha256(verifier))
opens https://{subdomain}.clowk.dev/sign-in?redirect_uri=...&code_challenge=...&code_challenge_method=S256
    ↓  ASWebAuthenticationSession on iOS, Custom Tabs on Android (expo-web-browser)
the user signs in (password, magic link, Google, GitHub...)
    ↓
Clowk redirects to myapp://auth?code=clk_code_...
    ↓
POST /api/v1/sessions/exchange { code, code_verifier, redirect_uri }
    ↓
access token in memory, refresh token in expo-secure-store
```

The code lives 60 seconds and works one time.

## `<ClowkProvider>`

| Prop | Type | Description |
|---|---|---|
| `publishableKey` | `string` | Identifies the Clowk instance. |
| `redirectUri` | `string` | The deep link Clowk sends the user back to. |
| `subdomainUrl` | `string?` | The auth URL of the instance. Without it, the key is resolved through the Clowk API. |
| `storage` | `TokenStorage?` | Where the refresh token is kept. Default: `expo-secure-store`. |
| `refreshSkew` | `number?` | Renew this many seconds before the access token ends. Default: 60. |

When the app starts, the provider restores the session from the stored refresh token.

## `useAuth()`

The same shape as `@clowk/react`, plus `signIn` and `signUp`.

| Property | Type | Description |
|---|---|---|
| `user` | `JwtPayload \| null` | The claims of the access token. |
| `token` | `string \| null` | A snapshot of the access token. To send it, use `getToken()`. |
| `signedIn` | `boolean` | `true` when there is a user. |
| `isLoading` | `boolean` | `true` while the session is restored on start. |
| `session` | `null` | Always `null`: the session check needs a secret key, and an app can not hold one. |
| `signIn(options?)` | `Promise<SignInResult>` | Opens the sign-in page. |
| `signUp(options?)` | `Promise<SignInResult>` | Opens the sign-up page. |
| `signOut()` | `void` | Revokes the refresh token in Clowk and clears the state. |
| `getToken()` | `Promise<string \| null>` | A token that is valid now. It refreshes before the token ends. |

`SignInResult` is `{ status: 'signed_in', token, user, sessionId }` or `{ status: 'cancelled' }`
(the user closed the browser).

When the redirect comes back without a code, `signIn` throws a `SignInError`. Its `code` is the
`error` param of the redirect (for example `access_denied`), or `missing_code` when the redirect
has no `code` and no `error`. `description` holds the `error_description` param, if there is one.
When Clowk refuses the code in the exchange, `signIn` throws an `InvalidTokenError` of
`@clowk/core`.

```ts
import { SignInError } from '@clowk/expo'

try {
  await signIn()
} catch (error) {
  if (error instanceof SignInError) console.warn('sign-in did not complete:', error.code)
}
```

```tsx
const { getToken } = useAuth()

const response = await fetch('https://api.myapp.com/me', {
  headers: { Authorization: `Bearer ${await getToken()}` },
})
```

## Without React

```ts
import { signIn, getToken, signOut } from '@clowk/expo'

const result = await signIn({ publishableKey: 'pk_live_...', redirectUri: 'myapp://auth' })

if (result.status === 'signed_in') {
  console.warn('signed in as', result.user?.email)
}

const token = await getToken()

await signOut()
```

`getToken()` and `signOut()` use the session of the last `signIn`. After the app restarts, make
the session first, so that `getToken()` can restore it from `expo-secure-store`:

```ts
import { createClowk } from '@clowk/expo'

const clowk = createClowk({ publishableKey: 'pk_live_...', redirectUri: 'myapp://auth' })

await clowk.restore()
```

## Options of `signIn`

| Option | Description |
|---|---|
| `redirectUri` | Replaces the one of the provider or of `createClowk`. |
| `preferEphemeralSession` | iOS: do not share cookies with Safari. The user signs in each time, and iOS does not show the "wants to use ... to sign in" dialog. |

## Tokens

- The access token is only in memory.
- The refresh token is in `expo-secure-store` (Keychain on iOS, Keystore on Android). It rotates:
  each refresh gives a new one and uses the old one. A refresh token that comes back after it was
  used revokes the session.
- `getToken()` refreshes `refreshSkew` seconds before the access token ends. Calls at the same time
  share one refresh.

## The Clowk setting "Require PKCE for custom schemes"

New instances refuse a sign-in to a custom scheme without a `code_challenge`. This SDK always
sends one. For an instance made before the setting, turn it on in **Instance Settings → Allowed
Redirect URIs** after the app uses this SDK.
