/**
 * Desktop "Sales & shifts" tab of the dashboard: the same content as the phone dashboard
 * (open and closed cashier shifts, and Sales Analysis by business day, branch and staff),
 * laid out for a wide screen with KPI cards, a shifts table and charts side by side.
 */
import { currentLocale } from '../../lib/i18n';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { Card, EmptyState, ErrorState, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { fmtStamp, shift, ShiftStatus, todayIn, type ShiftReport } from '../reports/ReportsPage';

type Range = 'today' | 'yesterday' | 'week' | 'custom';
type View = 'open' | 'closed' | 'analysis';
const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' }, { key: 'week', label: 'Last Week' }, { key: 'custom', label: 'Custom' },
];
const VIEWS: { key: View; label: string }[] = [
  { key: 'open', label: 'Open shifts' }, { key: 'closed', label: 'Closed shifts' }, { key: 'analysis', label: 'Sales Analysis' },
];

interface Analysis {
  staffOptions: { id: string; name: string }[];
  totals: { sales: number; bills: number; averageBill: number; commission: number };
  byDay: { date: string; amount: number }[];
  byHour: { hour: number; amount: number }[];
  topItems: { name: string; kind: string; quantity: number; amount: number }[];
}

const th = 'whitespace-nowrap border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const td = 'whitespace-nowrap border-b border-slate-100 px-4 py-3 tabular-nums';
const num = 'text-right';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(currentLocale(), { weekday: 'short', day: 'numeric' });

export function SalesDashboard() {
  const me = useTenantMe();
  const today = todayIn(me.tenant.timezone);
  const [view, setView] = useState<View>('open');
  const [range, setRange] = useState<Range>('today');
  const [custom, setCustom] = useState({ from: shift(today, -6), to: today });
  const [branchId, setBranchId] = useState('');
  const [staffId, setStaffId] = useState('');
  const { from, to } = range === 'today' ? { from: today, to: today }
    : range === 'yesterday' ? { from: shift(today, -1), to: shift(today, -1) }
    : range === 'week' ? { from: shift(today, -6), to: today }
    : custom;
  const money = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: me.tenant.currency }).format(v);

  const shifts = useQuery({
    queryKey: ['dashboard', 'shifts', view, from, to, branchId],
    queryFn: () => api.get<ShiftReport>('/api/pos/reports/shifts', { status: view, from, to, branchId }),
    refetchInterval: view === 'open' ? 30_000 : false,
    enabled: view !== 'analysis',
  });
  const analysis = useQuery({
    queryKey: ['dashboard', 'analysis', from, to, branchId, staffId],
    queryFn: () => api.get<Analysis>('/api/pos/reports/analysis', { from, to, branchId, staffId }),
    enabled: view === 'analysis',
  });

  const select = 'rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-8 text-sm text-slate-800 focus:border-brand-500 focus:outline-none';
  return (
    <div className="space-y-5">
      {/* Filter bar: view on the left, day range, branch and staff on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex rounded-lg bg-slate-100 p-1">
          {VIEWS.map((v) => (
            <button key={v.key} type="button" onClick={() => setView(v.key)}
              className={clsx('whitespace-nowrap rounded-md px-4 py-1.5 text-sm font-semibold', view === v.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-slate-300">
            {RANGES.map((x, i) => (
              <button key={x.key} type="button" onClick={() => setRange(x.key)}
                className={clsx('whitespace-nowrap px-3.5 py-2 text-sm', i > 0 && 'border-l border-slate-300', range === x.key ? 'bg-slate-900 font-semibold text-white' : 'bg-white text-slate-700 hover:bg-slate-50')}>
                {x.label}
              </button>
            ))}
          </div>
          {range === 'custom' && (['from', 'to'] as const).map((k) => (
            <input key={k} type="date" aria-label={k === 'from' ? 'From' : 'To'} value={custom[k]} max={today}
              onChange={(e) => e.target.value && setCustom((c) => ({ ...c, [k]: e.target.value }))}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          ))}
          <select aria-label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className={select}>
            <option value="">All branches</option>
            {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          {view === 'analysis' && (
            <select aria-label="Staff" value={staffId} onChange={(e) => setStaffId(e.target.value)} className={select}>
              <option value="">All staff</option>
              {(analysis.data?.staffOptions ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      </div>

      {view === 'analysis'
        ? <AnalysisView q={analysis} money={money} hourly={range === 'today' || range === 'yesterday'} />
        : <ShiftsView q={shifts} view={view} money={money} />}
    </div>
  );
}

function Kpi({ label, value, hint, dark }: { label: string; value: ReactNode; hint?: ReactNode; dark?: boolean }) {
  return (
    <div className={clsx('rounded-xl border p-5', dark ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white')}>
      <p className={clsx('text-sm', dark ? 'text-slate-400' : 'text-slate-500')}>{label}</p>
      <p className={clsx('mt-2 truncate text-2xl font-semibold tabular-nums', dark ? 'text-white' : 'text-slate-900')}>{value}</p>
      {hint && <p className={clsx('mt-1 text-xs', dark ? 'text-slate-400' : 'text-slate-500')}>{hint}</p>}
    </div>
  );
}

function ShiftsView({ q, view, money }: { q: { data?: ShiftReport; isLoading: boolean; isError: boolean; error: unknown; refetch: () => void }; view: 'open' | 'closed'; money: (v: number) => string }) {
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  if (!r) return null;
  const t = r.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi dark label="Total sale" value={money(t.invoiceValue)} hint={`${plural(t.bills, 'bill')}, ${plural(t.shifts, 'shift')}`} />
        <Kpi label={view === 'open' ? 'Open shifts' : 'Closed shifts'} value={t.shifts} hint={view === 'open' ? 'cashiers billing now' : 'in these days'} />
        <Kpi label="Bills" value={t.bills} hint={t.bills ? `average ${money(t.invoiceValue / t.bills)}` : 'no bills yet'} />
        <Kpi label="Commission" value={money(t.commission)} hint="earned by staff" />
      </div>
      <Card title={view === 'open' ? 'Open shifts' : 'Closed shifts'} padded={false}
        actions={view === 'open' ? <span className="text-xs text-slate-500">Refreshes every 30 seconds</span> : undefined}>
        {!r.shifts.length ? <EmptyState title={`No ${view} shifts`} description="Pick another day or branch." /> : (
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead><tr>
                <th className={th}>Cashier</th><th className={th}>Branch</th><th className={th}>Status</th><th className={th}>Shift start</th>
                {view === 'closed' && <th className={th}>Shift closed</th>}
                <th className={clsx(th, num)}>Bills</th><th className={clsx(th, num)}>Invoice value</th><th className={clsx(th, num)}>Commission</th>
              </tr></thead>
              <tbody className="[&_tr:hover_td]:bg-slate-50">
                {r.shifts.map((x) => (
                  <tr key={x.id}>
                    <td className={clsx(td, 'font-semibold text-slate-900')}>{x.cashierName}</td>
                    <td className={clsx(td, 'text-slate-600')}>{x.branchName}</td>
                    <td className={td}><ShiftStatus status={x.status} /></td>
                    <td className={td}>{fmtStamp(x.opened)}</td>
                    {view === 'closed' && <td className={td}>{fmtStamp(x.closed)}</td>}
                    <td className={clsx(td, num)}>{x.bills}</td>
                    <td className={clsx(td, num, 'font-semibold text-slate-900')}>{money(x.invoiceValue)}</td>
                    <td className={clsx(td, num)}>{money(x.commission)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function AnalysisView({ q, money, hourly }: { q: { data?: Analysis; isLoading: boolean; isError: boolean; error: unknown; refetch: () => void }; money: (v: number) => string; hourly: boolean }) {
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  if (!r) return null;
  const rows = hourly ? r.byHour.map((h) => ({ key: String(h.hour), label: hourLabel(h.hour), amount: h.amount })) : r.byDay.map((d) => ({ key: d.date, label: dayLabel(d.date), amount: d.amount }));
  const best = rows.reduce<(typeof rows)[number] | null>((b, x) => (x.amount > (b?.amount ?? 0) ? x : b), null);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        <Kpi dark label="Total sale" value={money(r.totals.sales)} hint={plural(r.totals.bills, 'bill')} />
        <Kpi label="Bills" value={r.totals.bills} />
        <Kpi label="Average bill" value={money(r.totals.averageBill)} />
        <Kpi label={hourly ? 'Best hour' : 'Best day'} value={best?.label ?? '—'} hint={best ? money(best.amount) : undefined} />
        <Kpi label="Commission" value={money(r.totals.commission)} hint="earned by staff" />
      </div>
      {!r.totals.bills ? <Card><EmptyState title="No sales" description="Pick another day, branch or staff member." /></Card> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card title={`Sales by ${hourly ? 'hour (12 AM to 11:59 PM)' : 'day'}`} className="lg:col-span-2">
            <ColumnChart rows={rows} money={money} />
          </Card>
          <Card title="Top services and products" padded={false}>
            <ul className="divide-y divide-slate-100">
              {r.topItems.map((i, n) => (
                <li key={`${i.kind}:${i.name}`} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{n + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-800">{i.name} <span className="text-slate-400">× {i.quantity}</span></span>
                  <span className="font-semibold tabular-nums text-slate-900">{money(i.amount)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}

/** Vertical bars for a wide card: value on hover, axis labels below. */
function ColumnChart({ rows, money }: { rows: { key: string; label: string; amount: number }[]; money: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((x) => x.amount));
  const step = rows.length > 12 ? 3 : 1;
  return (
    <div>
      <div className="flex h-64 items-end gap-1 border-b border-slate-200">
        {rows.map((x) => (
          <div key={x.key} className="group relative flex h-full flex-1 items-end justify-center" title={`${x.label}: ${money(x.amount)}`}>
            {x.amount > 0 && <div className="w-full max-w-10 rounded-t-md bg-blue-500 group-hover:bg-blue-600" style={{ height: `${Math.max((x.amount / max) * 100, 1.5)}%` }} />}
            {x.amount > 0 && (
              <span className="pointer-events-none absolute -top-1 left-1/2 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-xs font-semibold text-white group-hover:block">
                {money(x.amount)}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1">
        {rows.map((x, i) => (
          <span key={x.key} className="flex flex-1 justify-center overflow-visible whitespace-nowrap text-[11px] text-slate-500">{i % step === 0 ? x.label : ''}</span>
        ))}
      </div>
    </div>
  );
}
