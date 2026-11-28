import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_OWNER_URL: z.string().optional(),
  DATABASE_APP_ROLE: z.string().default('erp_app'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.string().default('http://localhost:5173'),
  COOKIE_SECURE: z.string().default('false').transform((v) => v === 'true'),
  STORAGE_DIR: z.string().default('./storage'),
  WEB_DIST_DIR: z.string().optional(),
});

export const config = schema.parse(process.env);
export const isProd = config.NODE_ENV === 'production';
export const isTest = config.NODE_ENV === 'test';
