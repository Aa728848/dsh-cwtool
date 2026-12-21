import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      // DSH 0.3 publishes the browser primitives as a module-loader bundle;
      // tests load the shipped TypeScript source so CSS modules stay Vite-owned.
      '@deepseek-ai/dsh-client-ui-primitives/client': fileURLToPath(new URL(
        './node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts',
        import.meta.url,
      )),
    },
  },
  test: {
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'],
    environment: 'node',
    restoreMocks: true,
    clearMocks: true,
    css: true,
    server: {
      // The shared UI package ships CSS modules its consumers' tests must load.
      deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives'] },
    },
  },
})
