/**
 * Phone dashboard for owners and managers: cashier shifts (Open / Closed) and Sales Analysis,
 * by business day (Today, Yesterday, Last Week, Custom) and branch, with the total sale on top.
 */
import { currentLocale } from '../../lib/i18n';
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
  const [view, setView] = useState<'open' | 'closed' | 'analysis'>('open');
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
    enabled: view !== 'analysis',
  });
  const [staffId, setStaffId] = useState('');
  const money = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: me.tenant.currency }).format(v);
  const r = q.data;
  const tab = (on: boolean) => clsx('flex-1 whitespace-nowrap rounded-lg px-1.5 py-2 text-sm font-semibold', on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600');

  return (
    <div className="space-y-3">
      <div className="flex rounded-xl bg-slate-100 p-1">
        <button type="button" className={tab(view === 'open')} onClick={() => setView('open')}>Open shifts</button>
        <button type="button" className={tab(view === 'closed')} onClick={() => setView('closed')}>Closed shifts</button>
        <button type="button" className={tab(view === 'analysis')} onClick={() => setView('analysis')}>Sales Analysis</button>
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

      <Picker label="Branch" value={branchId} onChange={setBranchId}
        options={[{ id: '', name: me.branches.length > 1 ? 'All branches' : 'Select Branch' }, ...me.branches]} />

      {view === 'analysis' ? <Analysis from={from} to={to} branchId={branchId} staffId={staffId} setStaffId={setStaffId} money={money} hourly={range === 'today' || range === 'yesterday'} /> : <>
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
      </>}
    </div>
  );
}

function Picker({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; name: string }[] }) {
  return (
    <div className="relative rounded-xl border border-slate-200 bg-white">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none rounded-xl bg-transparent py-3.5 pl-4 pr-12 text-base text-slate-900 focus:outline-none">
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <span className="pointer-events-none absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-2 border-slate-900">
        <ChevronDown className="h-4 w-4" />
      </span>
    </div>
  );
}

interface Analysis {
  staffOptions: { id: string; name: string }[];
  totals: { sales: number; bills: number; averageBill: number; commission: number };
  byDay: { date: string; amount: number }[];
  byHour: { hour: number; amount: number }[];
  topItems: { name: string; kind: string; quantity: number; amount: number }[];
}

const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(currentLocale(), { weekday: 'short', day: 'numeric' });

function Analysis({ from, to, branchId, staffId, setStaffId, money, hourly }: {
  from: string; to: string; branchId: string; staffId: string; setStaffId: (v: string) => void; money: (v: number) => string; hourly: boolean;
}) {
  const q = useQuery({
    queryKey: ['dashboard', 'analysis', from, to, branchId, staffId],
    queryFn: () => api.get<Analysis>('/api/pos/reports/analysis', { from, to, branchId, staffId }),
  });
  const r = q.data;
  const rows = r ? (hourly ? r.byHour.map((h) => ({ key: String(h.hour), label: hourLabel(h.hour), amount: h.amount })) : r.byDay.map((d) => ({ key: d.date, label: dayLabel(d.date), amount: d.amount }))) : [];
  const max = Math.max(1, ...rows.map((x) => x.amount));
  const best = rows.reduce<(typeof rows)[number] | null>((b, x) => (x.amount > (b?.amount ?? 0) ? x : b), null);
  return (
    <>
      <Picker label="Staff" value={staffId} onChange={setStaffId} options={[{ id: '', name: 'All staff' }, ...(r?.staffOptions ?? [])]} />
      {q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <>
          <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3.5 text-white">
            <div>
              <p className="text-xs text-slate-400">Total sale ({r.totals.bills} bill{r.totals.bills === 1 ? '' : 's'})</p>
              <p className="text-xl font-bold tabular-nums">{money(r.totals.sales)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-400">Commission</p>
              <p className="text-base font-semibold tabular-nums">{money(r.totals.commission)}</p>
            </div>
          </div>
          {!r.totals.bills ? (
            <div className="rounded-xl border border-slate-200 bg-white"><EmptyState title="No sales" description="Pick another day, branch or staff member." /></div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                {[['Bills', String(r.totals.bills)], ['Average bill', money(r.totals.averageBill)], [hourly ? 'Best hour' : 'Best day', best?.label ?? '—']].map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                    <p className="text-xs text-slate-500">{k}</p>
                    <p className="truncate text-sm font-semibold tabular-nums text-slate-900">{v}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
                <p className="mb-2 text-sm font-semibold text-slate-900">Sales by {hourly ? 'hour (12 AM to 11:59 PM)' : 'day'}</p>
                <div className="space-y-1">
                  {rows.map((x) => {
                    const w = (x.amount / max) * 100;
                    const inside = w > 55;
                    return (
                      <div key={x.key} className="grid grid-cols-[48px_1fr] items-center gap-2" title={`${x.label}: ${money(x.amount)}`}>
                        <span className="text-right text-xs text-slate-600">{x.label}</span>
                        <div className="relative h-5">
                          {x.amount > 0 && <div className="h-5 rounded-r-md bg-blue-500" style={{ width: `${Math.max(w, 1.5)}%` }} />}
                          <span className={clsx('absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-xs font-semibold tabular-nums', inside ? 'text-white' : 'text-slate-900')}
                            style={inside ? { right: `calc(${100 - w}% + 8px)` } : { left: `calc(${x.amount > 0 ? w : 0}% + 8px)` }}>
                            {x.amount > 0 ? money(x.amount) : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
                <p className="mb-1 text-sm font-semibold text-slate-900">Top services and products</p>
                {r.topItems.map((i) => (
                  <div key={`${i.kind}:${i.name}`} className="flex justify-between gap-3 border-t border-slate-100 py-2 text-sm">
                    <span className="truncate">{i.name} <span className="text-slate-400">× {i.quantity}</span></span>
                    <span className="font-semibold tabular-nums">{money(i.amount)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
