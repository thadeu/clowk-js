import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { createSecureStorage } from '../src/secure-storage'
import { items } from './stubs/expo-secure-store'

describe('createSecureStorage', () => {
  beforeEach(() => {
    items.clear()
    vi.clearAllMocks()
  })

  it('writes to and reads from SecureStore', () => {
    const storage = createSecureStorage()

    storage.set('clowk_refresh_token', 'clk_rt_1')

    expect(items.get('clowk_refresh_token')).toBe('clk_rt_1')
    expect(storage.get('clowk_refresh_token')).toBe('clk_rt_1')
  })

  it('passes the options to SecureStore', () => {
    const options = { keychainService: 'my-app' }
    const storage = createSecureStorage(options)

    storage.set('key', 'value')
    storage.get('key')

    expect(SecureStore.setItem).toHaveBeenCalledWith('key', 'value', options)
    expect(SecureStore.getItem).toHaveBeenCalledWith('key', options)
  })

  it('reads null at once after a remove, before the delete ends', async () => {
    const storage = createSecureStorage()

    storage.set('key', 'old')
    storage.remove('key')

    expect(storage.get('key')).toBeNull()

    await vi.waitFor(() => expect(items.has('key')).toBe(false))

    expect(storage.get('key')).toBeNull()
  })

  it('keeps a value written while the delete runs', async () => {
    const storage = createSecureStorage()

    storage.set('key', 'old')
    storage.remove('key')
    storage.set('key', 'new')

    expect(storage.get('key')).toBe('new')

    await vi.waitFor(() => expect(items.get('key')).toBe('new'))

    expect(storage.get('key')).toBe('new')
  })

  it('is null when SecureStore throws on a read', () => {
    vi.mocked(SecureStore.getItem).mockImplementationOnce(() => {
      throw new Error('keychain locked')
    })

    expect(createSecureStorage().get('key')).toBeNull()
  })
})
