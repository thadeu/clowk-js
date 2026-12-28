export class ClowkError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ClowkError'
  }
}

export class ConfigurationError extends ClowkError {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigurationError'
  }
}

export class InvalidStateError extends ClowkError {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidStateError'
  }
}

/** Clowk did not answer, or answered with an error of its own. It says nothing about the token or the person. */
export class UnavailableError extends ClowkError {
  constructor(message: string) {
    super(message)
    this.name = 'UnavailableError'
  }
}

export class InvalidTokenError extends ClowkError {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidTokenError'
  }
}
