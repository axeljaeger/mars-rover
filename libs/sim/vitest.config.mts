import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/sim',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'sim',
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
