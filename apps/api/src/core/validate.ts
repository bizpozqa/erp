import type { z } from 'zod';
import { AppError } from './errors';

/** Validates input with a zod schema; throws a 400 with field errors on failure. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    throw new AppError(400, 'VALIDATION', 'Please check the highlighted fields.', { fields });
  }
  return result.data;
}

export const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Route param guard: a malformed id is treated exactly like a missing record. */
export function idParam(value: unknown, what = 'Record'): string {
  if (typeof value !== 'string' || !uuidRe.test(value)) throw new AppError(404, 'NOT_FOUND', `${what} not found.`);
  return value;
}
