# @clowk/nextjs

## 1.1.0

### Minor Changes

- 5240a95: Everything on a server now works with only the publishable key, as in the Ruby gem.

  - `JwtVerifier` checks RS256 tokens with the public keys of the instance, and refuses the token of another app. A secret key is only for old HS256 tokens.
  - New in core and sdk: `authenticateClowk`, `currentClowk`, `clowkSignedIn`, `currentToken`, and the sign-in, sign-up, callback and sign-out, for any server with `Request` and `Response`. The access token is renewed before its end.
  - New in hono and express: `clowkRoutes()`. Their middlewares renew the access token and take `publishableKey`.
  - New error `UnavailableError`: Clowk did not answer. Before, an answer 5xx from the session endpoints was an `InvalidTokenError`. `requireAuth` answers 503 for it, and not 401.
  - A middleware of hono or express without any key now gives an error when a token arrives. Before, everybody was signed out without a message.

### Patch Changes

- Updated dependencies [5240a95]
  - @clowk/core@1.4.0
  - @clowk/react@1.1.4

## 1.0.6

### Patch Changes

- Updated dependencies [7bc801c]
- Updated dependencies [7bc801c]
- Updated dependencies [5c99b51]
- Updated dependencies [5c99b51]
  - @clowk/core@1.3.0
  - @clowk/react@1.1.3

## 1.0.5

### Patch Changes

- Updated dependencies [a12ba6a]
  - @clowk/core@1.2.0
  - @clowk/react@1.1.2

## 1.0.4

### Patch Changes

- 45791c3: No functional changes. This release exists to verify publishing under the
  `@clowk` organization's new ownership, after the npm credentials moved from the
  `clowk-in` account to `thadeu`.

  Every package is included deliberately: the point is to confirm the new token
  has publish rights across the whole scope, which a single-package release would
  not establish.

- Updated dependencies [45791c3]
  - @clowk/core@1.1.1
  - @clowk/react@1.1.1

## 1.0.3

### Patch Changes

- Updated dependencies [2827e8a]
  - @clowk/core@1.1.0
  - @clowk/react@1.1.0

## 1.0.0

### Major Changes

- v0.1.0

### Patch Changes

- Updated dependencies
  - @clowk/core@1.0.0
  - @clowk/react@1.0.0
