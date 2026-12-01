---
'@clowk/core': minor
---

`SessionTokenResource.exchangeCode` and `TokenManager.exchangeCode` trade the one-time code of a PKCE sign-in (`{ code, codeVerifier, redirectUri }`) for the access + refresh pair. Native apps use it through `@clowk/expo`. The `token` exchange of the web flow does not change.
