import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Each spec file runs in its own fresh process so process.env DATABASE_URL/JWT_SECRET
    // never leaks between isolated test databases, while files run sequentially.
    fileParallelism: false,
    pool: 'forks',
    poolOptions: { forks: { singleFork: false } },
    env: { NODE_ENV: 'test' },
  },
});
