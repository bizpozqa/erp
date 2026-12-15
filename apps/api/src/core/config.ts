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
  /** Turns on the public website API (sign up, contact form, plans). On for printmybill.com only. */
  PUBLIC_SITE: z.string().default('false').transform((v) => v === 'true'),
  // Outgoing email (SMTP). Without SMTP_HOST, emails are only written to the server log.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_SECURE: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** Sender shown on emails, e.g. "PrintMyBill <no-reply@printmybill.com>". Defaults to SMTP_USER. */
  MAIL_FROM: z.string().optional(),
  /** Where Contact us messages are sent. Defaults to MAIL_FROM / SMTP_USER. */
  CONTACT_TO: z.string().optional(),
});

export const config = schema.parse(process.env);
export const isProd = config.NODE_ENV === 'production';
export const isTest = config.NODE_ENV === 'test';
