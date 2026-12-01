import { ClowkError } from '@clowk/core'

/**
 * The sign-in redirect came back without a code.
 *
 * `code` is the `error` param that Clowk sent (for example `access_denied`), or
 * `missing_code` when the redirect has no `code` and no `error`.
 */
export class SignInError extends ClowkError {
  readonly code: string
  readonly description: string | null

  constructor(code: string, description: string | null = null) {
    super(description ?? `the sign-in did not complete: ${code}`)

    this.name = 'SignInError'
    this.code = code
    this.description = description
  }
}
