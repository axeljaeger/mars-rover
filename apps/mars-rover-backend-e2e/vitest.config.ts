import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: __dirname,
  cacheDir: '../../node_modules/.vite/mars-rover-backend-e2e',
  test: {
    globals: true,
    environment: 'node',
    globalSetup: ['./src/support/global-setup.ts'],
    setupFiles: ['./src/support/test-setup.ts'],
    passWithNoTests: true,
    coverage: {
      reportsDirectory: '../../coverage/mars-rover-backend-e2e',
    },
  },
});
