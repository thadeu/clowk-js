import { vi } from 'vitest'

export type AuthSessionResult = { type: 'success'; url: string } | { type: 'cancel' } | { type: 'dismiss' }

export const openAuthSessionAsync = vi.fn(
  async (_url: string, _redirectUrl?: string, _options?: object): Promise<AuthSessionResult> => ({ type: 'cancel' }),
)
