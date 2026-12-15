import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app_dev@localhost:5432/biz_erp_test',
      DATABASE_OWNER_URL: process.env.TEST_DATABASE_OWNER_URL ?? 'postgres://erp_owner:erp_owner_dev@localhost:5432/biz_erp_test',
      DATABASE_APP_ROLE: 'erp_app',
      STORAGE_DIR: './storage-test',
      PUBLIC_SITE: 'true',
    },
  },
});
