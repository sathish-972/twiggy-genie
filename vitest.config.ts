import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/api/src/**/*.test.ts',
      'apps/mcp/src/**/*.test.ts',
      'tests/**/*.test.ts',
      'tests/**/*.test.mjs',
    ],
    exclude: ['tests/e2e/**', '**/node_modules/**', '**/dist/**'],
    passWithNoTests: false,
  },
});
