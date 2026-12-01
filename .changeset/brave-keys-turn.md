---
'@clowk/expo': minor
---

New package: Clowk sign-in for Expo and React Native apps with PKCE. `signIn` makes the code verifier with `expo-crypto`, opens the sign-in page with `expo-web-browser` (`openAuthSessionAsync`), and trades the `code` of the redirect for the tokens. The refresh token is kept in `expo-secure-store`, `getToken()` refreshes before the access token ends, and `signOut()` revokes the session. A redirect that comes back without a code throws a typed `SignInError` (`code`: the `error` of the redirect, or `missing_code`). `<ClowkProvider>` and `useAuth()` have the same shape as `@clowk/react`.
