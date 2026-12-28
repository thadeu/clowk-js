/**
 * @clowk/sdk — User-facing Clowk SDK package
 *
 * Re-exports everything from @clowk/core for a clean public API.
 * Install this package to use Clowk in any JavaScript/TypeScript project.
 */

// Configuration
export { configure, getConfig, resetConfig } from '@clowk/core'

// Errors
export {
  ClowkError,
  ConfigurationError,
  InvalidStateError,
  InvalidTokenError,
  UnavailableError,
} from '@clowk/core'

// HTTP
export { HttpClient, ClowkResponse } from '@clowk/core'
export type { HttpClientOptions } from '@clowk/core'

// SDK Client & Resources
export { ClowkClient, Resource, UserResource, SessionResource, SubdomainResource, TokenResource } from '@clowk/core'

// JWT & Auth utilities
export { JwtVerifier, SubdomainResolver, TokenExtractor } from '@clowk/core'

// Sign-in with a session
export {
  authenticateClowk,
  clowkCallback,
  clowkCookies,
  clowkRoutes,
  clowkSignIn,
  clowkSignOut,
  clowkSignUp,
  clowkSignedIn,
  currentClowk,
  currentToken,
} from '@clowk/core'
export type { ClowkContext, ClowkCookies, ClowkOptions, ClowkSession, ClowkSessionStore, CurrentUser } from '@clowk/core'

// Types
export type {
  ClowkConfig,
  ClowkClientOptions,
  HttpEnv,
  HttpHandler,
  HttpMethod,
  HttpMiddleware,
  HttpResponseData,
  JwtPayload,
  Logger,
  TokenRequest,
} from '@clowk/core'

// Default namespace
export { Clowk, default } from '@clowk/core'
