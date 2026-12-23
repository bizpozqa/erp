/** Header refresh: reloads the data on the current screen without a page reload, so a POS cart or half-filled form is kept. */
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from '../components/ui';
import { useT } from '../lib/i18n';

/** Keeps the icon turning long enough to be seen when the server answers at once. */
const MIN_SPIN_MS = 600;

export function RefreshButton() {
  const qc = useQueryClient();
  const t = useT();
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    setBusy(true);
    try {
      // Offline, queries wait for the connection instead of failing, so say so here.
      if (!navigator.onLine) throw new Error('offline');
      await Promise.all([
        qc.invalidateQueries({}, { throwOnError: true }),
        new Promise((done) => setTimeout(done, MIN_SPIN_MS)),
      ]);
    } catch {
      toast.error('Could not refresh. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={refresh}
      disabled={busy}
      aria-label={t('Refresh')}
      aria-busy={busy}
      className="flex h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-default sm:me-3 sm:px-3"
    >
      <RefreshCw className={clsx('h-4 w-4', busy ? 'animate-spin text-brand-600' : 'text-slate-400')} />
      <span className="hidden sm:inline">{t('Refresh')}</span>
    </button>
  );
}
