import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/mars-rover-shared',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'mars-rover-shared',
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
