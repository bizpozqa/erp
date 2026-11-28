import clsx from 'clsx';
import type { ReactNode } from 'react';
import { titleCase } from '../../lib/format';

type Tone = 'green' | 'amber' | 'red' | 'slate' | 'blue';
const tones: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/20',
};

export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={clsx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', tones[tone])}>{children}</span>;
}

const STATUS_TONE: Record<string, Tone> = {
  active: 'green', trial: 'blue', open: 'amber', in_progress: 'blue', resolved: 'green', success: 'green', core: 'blue', available: 'green', beta: 'blue',
  inactive: 'slate', cancelled: 'slate', coming_soon: 'slate', disabled: 'slate',
  suspended: 'red', expired: 'red', locked: 'red', failed: 'red', error: 'red', warn: 'amber', info: 'slate',
};

/** Consistent colour for every status word used in the platform. */
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONE[status] ?? 'slate'}>{titleCase(status)}</Badge>;
}
