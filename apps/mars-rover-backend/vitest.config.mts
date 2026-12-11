import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/mars-rover-backend',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'mars-rover-backend',
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
