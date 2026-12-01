import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const stub = (name: string) => fileURLToPath(new URL(`./tests/stubs/${name}.ts`, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      'expo-crypto': stub('expo-crypto'),
      'expo-secure-store': stub('expo-secure-store'),
      'expo-web-browser': stub('expo-web-browser'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
  },
})
