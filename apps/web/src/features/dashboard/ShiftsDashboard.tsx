/**
 * Phone dashboard for owners and managers: cashier shifts (Open / Closed), by business day
 * (Today, Yesterday, Last Week, Custom) and branch, with the total sale on top.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { fmtStamp, shift, ShiftStatus, todayIn, type ShiftReport } from '../reports/ReportsPage';

type Range = 'today' | 'yesterday' | 'week' | 'custom';
const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' }, { key: 'week', label: 'Last Week' }, { key: 'custom', label: 'Custom' },
];

export function ShiftsDashboard() {
  const me = useTenantMe();
  const today = todayIn(me.tenant.timezone);
  const [view, setView] = useState<'open' | 'closed'>('open');
  const [range, setRange] = useState<Range>('today');
  const [custom, setCustom] = useState({ from: shift(today, -6), to: today });
  const [branchId, setBranchId] = useState('');
  const { from, to } = range === 'today' ? { from: today, to: today }
    : range === 'yesterday' ? { from: shift(today, -1), to: shift(today, -1) }
    : range === 'week' ? { from: shift(today, -6), to: today }
    : custom;
  const q = useQuery({
    queryKey: ['dashboard', 'shifts', view, from, to, branchId],
    queryFn: () => api.get<ShiftReport>('/api/pos/reports/shifts', { status: view, from, to, branchId }),
    refetchInterval: view === 'open' ? 30_000 : false,
  });
  const money = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: me.tenant.currency }).format(v);
  const r = q.data;
  const tab = (on: boolean) => clsx('rounded-lg px-4 py-2 text-[15px] font-semibold', on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600');

  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-xl bg-slate-100 p-1">
        <button type="button" className={tab(view === 'open')} onClick={() => setView('open')}>Open shifts</button>
        <button type="button" className={tab(view === 'closed')} onClick={() => setView('closed')}>Closed shifts</button>
      </div>

      <div className="flex gap-2">
        {RANGES.map((x) => (
          <button key={x.key} type="button" onClick={() => setRange(x.key)}
            className={clsx('flex-1 whitespace-nowrap rounded-xl border border-slate-900 px-1 py-2 text-sm', range === x.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-900')}>
            {x.label}
          </button>
        ))}
      </div>
      {range === 'custom' && (
        <div className="flex gap-2">
          {(['from', 'to'] as const).map((k) => (
            <label key={k} className="flex-1 text-xs text-slate-500">{k === 'from' ? 'From' : 'To'}
              <input type="date" value={custom[k]} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, [k]: e.target.value }))}
                className="mt-0.5 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
          ))}
        </div>
      )}

      <div className="relative rounded-xl border border-slate-200 bg-white">
        <select aria-label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}
          className="w-full appearance-none rounded-xl bg-transparent py-3.5 pl-4 pr-12 text-base text-slate-900 focus:outline-none">
          <option value="">{me.branches.length > 1 ? 'All branches' : 'Select Branch'}</option>
          {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="pointer-events-none absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-2 border-slate-900">
          <ChevronDown className="h-4 w-4" />
        </span>
      </div>

      {q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <>
          <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3.5 text-white">
            <div>
              <p className="text-xs text-slate-400">Total sale ({r.totals.bills} bill{r.totals.bills === 1 ? '' : 's'}, {r.totals.shifts} shift{r.totals.shifts === 1 ? '' : 's'})</p>
              <p className="text-xl font-bold tabular-nums">{money(r.totals.invoiceValue)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-400">Commission</p>
              <p className="text-base font-semibold tabular-nums">{money(r.totals.commission)}</p>
            </div>
          </div>
          {!r.shifts.length ? (
            <div className="rounded-xl border border-slate-200 bg-white">
              <EmptyState title={`No ${view} shifts`} description="Pick another day or branch." />
            </div>
          ) : (
            <div className="space-y-3">
              {r.shifts.map((x) => (
                <div key={x.id} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-slate-900">{x.cashierName}</p>
                      <p className="truncate text-xs text-slate-500">{x.branchName}</p>
                    </div>
                    <ShiftStatus status={x.status} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div><p className="text-xs text-slate-500">Shift start</p><p className="whitespace-nowrap text-[13px] font-semibold text-slate-800">{fmtStamp(x.opened)}</p></div>
                    {x.status === 'closed' && <div><p className="text-xs text-slate-500">Shift closed</p><p className="whitespace-nowrap text-[13px] font-semibold text-slate-800">{fmtStamp(x.closed)}</p></div>}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                    <div><p className="text-xs text-slate-500">Invoice value ({x.bills} bill{x.bills === 1 ? '' : 's'})</p><p className="text-xl font-bold tabular-nums text-slate-900">{money(x.invoiceValue)}</p></div>
                    <div><p className="text-xs text-slate-500">Commission</p><p className="text-xl font-bold tabular-nums text-slate-900">{money(x.commission)}</p></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
