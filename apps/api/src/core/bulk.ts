/**
 * Bulk operations (bulk delete, Excel import). Each item runs in its own savepoint inside one
 * tenant transaction, so one bad row never blocks the others and the result says, per item,
 * what happened. With dryRun the whole transaction is rolled back at the end: every row is
 * checked exactly as a real import would (duplicates inside the file included) and nothing
 * is saved.
 */
import { withTenant, type Tx } from './db';
import { AppError } from './errors';

export interface BulkResult {
  /** 0-based position of the item in the request. */
  index: number;
  ok: boolean;
  /** For imports: 'created' | 'updated'. */
  action?: string;
  id?: string;
  error?: string;
}

const ROLLBACK = Symbol('dry-run rollback');

/** Turns any error into a short message a person can act on. */
export function errorText(err: unknown): string {
  if (err instanceof AppError) {
    const fields = (err.details as { fields?: Record<string, string> } | undefined)?.fields;
    if (fields && Object.keys(fields).length) {
      return Object.entries(fields)
        .map(([k, v]) => (k === '_' ? v : `${k}: ${v}`))
        .join('; ');
    }
    return err.message;
  }
  // Unique-index races and similar database errors.
  if (err && typeof err === 'object' && (err as { code?: string }).code === '23505') return 'Duplicate: this record already exists.';
  return 'Could not be saved.';
}

export async function runBulk<T>(
  tenantId: string,
  items: T[],
  opts: { dryRun?: boolean },
  fn: (tx: Tx, item: T, index: number) => Promise<{ action?: string; id?: string } | void>,
): Promise<BulkResult[]> {
  const results: BulkResult[] = [];
  try {
    await withTenant(tenantId, async (tx) => {
      for (let i = 0; i < items.length; i++) {
        try {
          const r = await tx.transaction((sp) => fn(sp, items[i], i));
          results.push({ index: i, ok: true, ...(r ?? {}) });
        } catch (err) {
          if (!(err instanceof AppError) && !(err && typeof err === 'object' && 'code' in err)) throw err;
          results.push({ index: i, ok: false, error: errorText(err) });
        }
      }
      if (opts.dryRun) throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  }
  return results;
}

export function summarize(results: BulkResult[], dryRun = false) {
  const ok = results.filter((r) => r.ok);
  return {
    dryRun,
    total: results.length,
    succeeded: ok.length,
    created: ok.filter((r) => r.action === 'created').length,
    updated: ok.filter((r) => r.action === 'updated').length,
    failed: results.length - ok.length,
    results,
  };
}
