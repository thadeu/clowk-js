// Configuration
export { configure, getConfig, resetConfig } from './config'

// Errors
export {
  ClowkError,
  ConfigurationError,
  InvalidStateError,
  InvalidTokenError,
  UnavailableError,
} from './errors'

// HTTP
export { HttpClient } from './http/client'
export type { HttpClientOptions } from './http/client'
export { ClowkResponse } from './http/response'

// HTTP Middleware
export { createTimeoutMiddleware } from './http/middleware/timeout'
export { createRetryMiddleware } from './http/middleware/retry'
export { createLoggerMiddleware } from './http/middleware/logger'

// SDK Client & Resources
export { ClowkClient } from './sdk/client'
export { Resource } from './sdk/resource'
export { UserResource } from './sdk/user'
export { SessionResource } from './sdk/session'
export { SessionConfigResource } from './sdk/session-config'
export { SubdomainResource } from './sdk/subdomain'
export { TokenResource } from './sdk/token'
export { SessionTokenResource } from './sdk/session-token'

// JWT & Auth utilities
export { JwtVerifier } from './jwt-verifier'
export type { JwtVerifierOptions } from './jwt-verifier'
export { clearJwksCache } from './jwks'
export { SubdomainResolver } from './subdomain-resolver'
export { TokenRefresher, clearSharedTokens } from './token-refresher'
export { TokenExtractor } from './token-extractor'
export { TokenManager, decodeClaims } from './token-manager'
export type { TokenManagerOptions, TokenManagerState } from './token-manager'
export {
  REFRESH_TOKEN_KEY,
  createLocalStorage,
  createMemoryStorage,
  defaultStorage,
} from './token-storage'

// Sign-in with a session, as the Ruby gem
export {
  authenticateClowk,
  clowkCallback,
  clowkRoutes,
  clowkSignIn,
  clowkSignOut,
  clowkSignUp,
  clowkSignedIn,
  currentClowk,
  currentToken,
} from './authenticable'
export type { ClowkContext, ClowkCookieOptions, ClowkCookies, ClowkOptions, ClowkSession, ClowkSessionStore } from './authenticable'
export { clowkCookies } from './cookies'
export type { CookieJar } from './cookies'
export type { CurrentUser } from './current'

// Types
export type {
  ClowkConfig,
  ClowkClientOptions,
  CodeExchange,
  HttpEnv,
  HttpHandler,
  HttpMethod,
  HttpMiddleware,
  HttpResponseData,
  JwtPayload,
  Logger,
  SessionConfig,
  SessionInfo,
  SessionStatus,
  TokenPair,
  TokenRequest,
  TokenStorage,
  VerifyResult,
} from './types'

// Convenience namespace
import { configure, getConfig, resetConfig } from './config'
import { ClowkClient } from './sdk/client'

export const Clowk = {
  configure,
  get config() {
    return getConfig()
  },
  reset: resetConfig,
  Client: ClowkClient,
}

export default Clowk
