import * as SecureStore from 'expo-secure-store'
import type { TokenStorage } from '@clowk/core'

/**
 * Keeps the refresh token in the Keychain (iOS) or the Keystore (Android).
 *
 * SecureStore reads and writes synchronously but only deletes asynchronously.
 * While a delete runs, the value of the key lives in memory: a read must not
 * give the old token back, and a write must not be deleted by the delete that
 * started before it.
 */
export function createSecureStorage(options?: SecureStore.SecureStoreOptions): TokenStorage {
  const deleting = new Map<string, string | null>()

  const write = (key: string, value: string) => {
    try {
      SecureStore.setItem(key, value, options)
    } catch (error) {
      console.warn('[clowk] could not save the refresh token, the session ends when the app closes', error)
    }
  }

  const finishDelete = (key: string) => {
    const waiting = deleting.get(key)

    deleting.delete(key)

    if (typeof waiting === 'string') write(key, waiting)
  }

  return {
    get(key) {
      if (deleting.has(key)) return deleting.get(key) ?? null

      try {
        return SecureStore.getItem(key, options)
      } catch {
        return null
      }
    },

    set(key, value) {
      if (deleting.has(key)) {
        deleting.set(key, value)

        return
      }

      write(key, value)
    },

    remove(key) {
      const running = deleting.has(key)

      deleting.set(key, null)

      if (running) return

      SecureStore.deleteItemAsync(key, options)
        .catch((error: unknown) => console.warn('[clowk] could not delete the refresh token', error))
        .finally(() => finishDelete(key))
    },
  }
}
