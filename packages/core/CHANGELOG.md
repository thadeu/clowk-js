# @clowk/core

## 1.4.0

### Minor Changes

- 5240a95: Everything on a server now works with only the publishable key, as in the Ruby gem.

  - `JwtVerifier` checks RS256 tokens with the public keys of the instance, and refuses the token of another app. A secret key is only for old HS256 tokens.
  - New in core and sdk: `authenticateClowk`, `currentClowk`, `clowkSignedIn`, `currentToken`, and the sign-in, sign-up, callback and sign-out, for any server with `Request` and `Response`. The access token is renewed before its end.
  - New in hono and express: `clowkRoutes()`. Their middlewares renew the access token and take `publishableKey`.
  - New error `UnavailableError`: Clowk did not answer. Before, an answer 5xx from the session endpoints was an `InvalidTokenError`. `requireAuth` answers 503 for it, and not 401.
  - A middleware of hono or express without any key now gives an error when a token arrives. Before, everybody was signed out without a message.

## 1.3.0

### Minor Changes

- 5c99b51: `SessionTokenResource.exchangeCode` and `TokenManager.exchangeCode` trade the one-time code of a PKCE sign-in (`{ code, codeVerifier, redirectUri }`) for the access + refresh pair. Native apps use it through `@clowk/expo`. The `token` exchange of the web flow does not change.

### Patch Changes

- 7bc801c: `SessionStatus` now includes `'maintenance'`. Clowk reports it from `tokens/verify` while an instance is in maintenance mode, and the session is not active until the mode is turned off.
- 5c99b51: `decodeClaims` now reads the JWT payload as UTF-8, so a claim such as `name: "João"` comes out right, and it puts back the base64 padding before `atob`, which Hermes (React Native) needs. It does not use `TextDecoder` or `Buffer`.

## 1.2.0

### Minor Changes

- a12ba6a: `subdomainUrl` is now optional when a publishable key is configured.

  `ClowkClient` used to build its base URL from `subdomainUrl` alone, and got
  `null` without one — so a browser app that shipped only a publishable key could
  redirect to sign-in and then had nowhere to send `sessions/exchange` or
  `sessions/refresh`. The key already identifies the instance, so it now resolves
  the URL through api.clowk.dev when nothing else says where to go, and keeps the
  promise so concurrent requests share one lookup instead of racing to make the
  same call.

  **Behaviour change:** `SubdomainResolver.resolveUrl()` now prefers a configured
  `subdomainUrl` over the publishable-key lookup, where before the key always won.
  Anyone setting both and expecting the lookup to decide will see the configured
  URL used instead — which is the answer they wrote down, and it skips a network
  hop on the path that opens the app.

## 1.1.1

### Patch Changes

- 45791c3: No functional changes. This release exists to verify publishing under the
  `@clowk` organization's new ownership, after the npm credentials moved from the
  `clowk-in` account to `thadeu`.

  Every package is included deliberately: the point is to confirm the new token
  has publish rights across the whole scope, which a single-package release would
  not establish.

## 1.1.0

### Minor Changes

- 2827e8a: Sessions now survive a page reload, and access tokens renew themselves.

  The provider kept the token in `useState` and nothing else, so every reload
  dropped it and silently signed the user out — fatal in an installed PWA, where
  the system discards the webview routinely. There was no refresh logic anywhere,
  and `useSession`/`onSessionExpired` needed a `secretKey` to work at all, which
  in a browser means publishing your secret in the bundle.

  `TokenManager` (core) holds the access token in memory and the refresh token in
  pluggable storage. On mount the provider either exchanges the `?token=` from the
  sign-in redirect via `POST /sessions/exchange`, or rebuilds the session from the
  stored refresh token. The sign-in token is traded rather than kept, so the
  durable credential never travels in a query string where it would land in
  history and proxy logs.

  `useGetToken()` returns a currently-valid token, renewing before expiry rather
  than after — a request should never leave with a token that dies in flight.
  Concurrent calls share one renewal: refresh tokens rotate, so two parallel
  refreshes would spend the same token twice and trip the server's reuse
  detection, logging the user out for making two requests at once.

  Added:

  - `TokenManager`, `decodeClaims` (`@clowk/core`)
  - `SessionTokenResource` and `client.sessionTokens` — `exchange`, `refresh`, `revoke`, all authenticated with the publishable key since a browser cannot hold a secret key
  - `createLocalStorage`, `createMemoryStorage`, `defaultStorage`, `REFRESH_TOKEN_KEY` (`@clowk/core`)
  - `TokenPair`, `TokenStorage` types
  - `useGetToken()` and `ClowkAuthState.getToken` (`@clowk/react`)
  - `storage` and `refreshSkew` props on `ClowkProvider`

  `signOut()` now revokes server-side before clearing local state; clearing alone
  left a live refresh token behind. `useToken()` still returns a snapshot — prefer
  `useGetToken()` for anything about to be sent.

  Requires a Clowk server exposing `/api/v1/sessions/{exchange,refresh,revoke}`.

## 1.0.0

### Major Changes

- v0.1.0
