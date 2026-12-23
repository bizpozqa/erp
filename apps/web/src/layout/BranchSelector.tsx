/**
 * Header branch selector. Lists only the branches the server says this user may access;
 * switching is validated again on the server.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useTenantMe } from '../lib/auth';
import { toast } from '../components/ui';
import { useT } from '../lib/i18n';

export function BranchSelector() {
  const me = useTenantMe();
  const qc = useQueryClient();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const active = me.branches.find((b) => b.id === me.activeBranchId);
  if (!me.branches.length) return <span className="hidden text-sm text-slate-400 sm:inline">{t('No branch assigned')}</span>;
  const single = me.branches.length === 1;

  const choose = async (id: string) => {
    setOpen(false);
    if (id === me.activeBranchId) return;
    try {
      await api.post('/api/auth/switch-branch', { branchId: id });
      await qc.invalidateQueries();
      toast.success(`Switched to ${me.branches.find((b) => b.id === id)?.name}`);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  return (
    <div className="relative min-w-0" ref={ref}>
      <button
        type="button"
        disabled={single}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full max-w-[11rem] items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-white sm:max-w-[16rem]"
        aria-label="Active branch"
        aria-haspopup="listbox"
      >
        <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
        <span className="truncate">{active?.name ?? t('Select branch')}</span>
        {!single && <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}
      </button>
      {open && (
        <ul role="listbox" className="absolute start-0 z-30 mt-1 max-h-72 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          <li className="px-3 py-1.5 text-xs font-medium uppercase tracking-wide text-slate-400">{me.allBranches ? t('All company branches') : t('Your branches')}</li>
          {me.branches.map((b) => (
            <li key={b.id}>
              <button role="option" aria-selected={b.id === me.activeBranchId} onClick={() => choose(b.id)} className="flex w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50">
                <span className="flex-1">
                  {b.name} <span className="text-xs text-slate-400">{b.code}</span>
                </span>
                {b.id === me.activeBranchId && <Check className="h-4 w-4 text-brand-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
