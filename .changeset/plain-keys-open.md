---
"@clowk/core": minor
"@clowk/sdk": minor
"@clowk/hono": minor
"@clowk/express": minor
"@clowk/nextjs": minor
---

Everything on a server now works with only the publishable key, as in the Ruby gem.

- `JwtVerifier` checks RS256 tokens with the public keys of the instance, and refuses the token of another app. A secret key is only for old HS256 tokens.
- New in core and sdk: `authenticateClowk`, `currentClowk`, `clowkSignedIn`, `currentToken`, and the sign-in, sign-up, callback and sign-out, for any server with `Request` and `Response`. The access token is renewed before its end.
- New in hono and express: `clowkRoutes()`. Their middlewares renew the access token and take `publishableKey`.
- New error `UnavailableError`: Clowk did not answer. Before, an answer 5xx from the session endpoints was an `InvalidTokenError`. `requireAuth` answers 503 for it, and not 401.
- A middleware of hono or express without any key now gives an error when a token arrives. Before, everybody was signed out without a message.
