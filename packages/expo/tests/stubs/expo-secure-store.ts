import { vi } from 'vitest'

export const items = new Map<string, string>()

export const getItem = vi.fn((key: string) => items.get(key) ?? null)

export const setItem = vi.fn((key: string, value: string) => {
  items.set(key, value)
})

export const deleteItemAsync = vi.fn(async (key: string) => {
  items.delete(key)
})
