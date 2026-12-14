/**
 * Reports menu: Sales Report, Staff wise Sales Report and Sales Analysis. All three read one
 * API call (/api/pos/reports/sales) for the chosen business days and branch, kept in the URL
 * so switching tabs keeps the filters.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { exportRows, type SheetColumn } from '../../lib/excel';

type Tab = 'sales' | 'staff' | 'analysis';
type Money = { bills: number; gross: number; discount: number; net: number; tips: number; collected: number; payments: Record<string, number> };
interface Report {
  from: string; to: string; today: string; branchId: string | null;
  paymentTypes: { id: string; name: string }[];
  totals: Money & { averageBill: number };
  days: (Money & { date: string })[];
  bills: { id: string; invoiceNo: string; businessDate: string; createdAt: string; time: string; branchName: string; cashierName: string; paidBy: string; discount: number; tip: number; total: number }[];
  billsShown: number;
  staff: { userId: string; name: string; services: number; packages: number; products: number; bills: number; amount: number; tips: number }[];
  cashiers: (Money & { userId: string; name: string; days: number })[];
  byType: { kind: string; quantity: number; amount: number }[];
  byCategory: { name: string; quantity: number; amount: number }[];
  topItems: { name: string; kind: string; quantity: number; amount: number }[];
  byHour: { hour: number; bills: number; net: number }[];
}

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'sales', label: 'Sales Report', hint: 'Every bill by business day. A day runs from Day Open to Close, even past midnight.' },
  { key: 'staff', label: 'Staff wise Sales Report', hint: 'Services and packages per staff member, tips they received, and what each cashier took.' },
  { key: 'analysis', label: 'Sales Analysis', hint: 'Trends and what sells: by day, type, category, item, payment and hour.' },
];

// ---- dates ------------------------------------------------------------------------------------

/** Today's date (YYYY-MM-DD) in the company's time zone. */
function todayIn(tz: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA').format(new Date());
  }
}
const shift = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

function presets(today: string) {
  return [
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: shift(today, -1), to: shift(today, -1) },
    { key: '7d', label: 'Last 7 days', from: shift(today, -6), to: today },
    { key: 'month', label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  ];
}

// ---- page -------------------------------------------------------------------------------------

export function ReportsPage({ tab }: { tab: Tab }) {
  const me = useTenantMe();
  const [params, setParams] = useSearchParams();
  const today = todayIn(me.tenant.timezone);
  const from = params.get('from') || today;
  const to = params.get('to') || from;
  const branchId = params.get('branch') || '';
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const q = useQuery({
    queryKey: ['reports', 'sales', from, to, branchId],
    queryFn: () => api.get<Report>('/api/pos/reports/sales', { from, to, branchId }),
  });
  const money = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: me.tenant.currency }).format(v);
  const info = TABS.find((t) => t.key === tab)!;
  const qs = params.toString() ? `?${params.toString()}` : '';
  const r = q.data;

  const exportSheet = async () => {
    if (!r) return;
    const name = `${tab}-report-${from}${to !== from ? `-to-${to}` : ''}.xlsx`;
    const payCols: SheetColumn[] = r.paymentTypes.map((p) => ({ key: `pay_${p.id}`, title: p.name, width: 14 }));
    const withPay = <T extends { payments: Record<string, number> }>(row: T) => ({ ...row, ...Object.fromEntries(r.paymentTypes.map((p) => [`pay_${p.id}`, row.payments[p.id] ?? 0])) });
    if (tab === 'staff') {
      await exportRows([
        { key: 'name', title: 'Staff', width: 24 }, { key: 'services', title: 'Services' }, { key: 'packages', title: 'Packages' },
        { key: 'bills', title: 'Bills' }, { key: 'amount', title: 'Sales' }, { key: 'tips', title: 'Tips' },
      ], r.staff, name);
    } else if (tab === 'analysis') {
      await exportRows([
        { key: 'name', title: 'Item', width: 28 }, { key: 'kind', title: 'Type' }, { key: 'quantity', title: 'Quantity' }, { key: 'amount', title: 'Amount' },
      ], r.topItems, name);
    } else {
      await exportRows([
        { key: 'date', title: 'Business day', width: 14 }, { key: 'bills', title: 'Bills' }, { key: 'gross', title: 'Gross' }, { key: 'discount', title: 'Discount' },
        { key: 'net', title: 'Net sales' }, ...payCols, { key: 'tips', title: 'Tips' }, { key: 'collected', title: 'Collected' },
      ], r.days.map(withPay), name);
    }
  };

  return (
    <div>
      <PageHeader
        title={info.label}
        description={info.hint}
        actions={<Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportSheet} disabled={!r || !r.totals.bills}>Export Excel</Button>}
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map((t) => (
          <NavLink key={t.key} to={`/reports/${t.key}${qs}`}
            className={({ isActive }) => clsx('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium', isActive ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>
            {t.label}
          </NavLink>
        ))}
      </nav>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap gap-1">
          {presets(today).map((p) => {
            const on = p.from === from && p.to === to;
            return (
              <button key={p.key} type="button" onClick={() => set({ from: p.from, to: p.to })}
                className={clsx('rounded-lg px-3 py-1.5 text-sm font-medium', on ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
                {p.label}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">From
          <input type="date" value={from} max={today} onChange={(e) => e.target.value && set({ from: e.target.value, to: e.target.value > to ? e.target.value : to })}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">To
          <input type="date" value={to} min={from} onChange={(e) => e.target.value && set({ to: e.target.value })}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
        </label>
        <div className="flex-1" />
        <label className="flex items-center gap-2 text-sm text-slate-600">Branch
          <select value={branchId} onChange={(e) => set({ branch: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">All my branches</option>
            {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      </div>

      {q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="Net sales" value={money(r.totals.net)} hint={`${r.totals.bills} bill${r.totals.bills === 1 ? '' : 's'}`} />
            <Kpi label="Discount" value={money(r.totals.discount)} hint="given at checkout" />
            <Kpi label="Average bill" value={money(r.totals.averageBill)} hint="net sales ÷ bills" />
            <Kpi label="Tips" value={money(r.totals.tips)} hint="paid on top, for staff" />
            <Kpi label="Collected" value={money(r.totals.collected)} hint="all payments, change given back" />
          </div>
          {!r.totals.bills ? (
            <Card><EmptyState title="No sales in these days" description="Pick other dates or another branch." /></Card>
          ) : tab === 'sales' ? <SalesTab r={r} money={money} /> : tab === 'staff' ? <StaffTab r={r} money={money} /> : <AnalysisTab r={r} money={money} />}
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900 sm:text-xl">{value}</p>
      <p className="text-xs text-slate-400">{hint}</p>
    </div>
  );
}

// ---- tables -----------------------------------------------------------------------------------

const th = 'whitespace-nowrap border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const td = 'whitespace-nowrap border-b border-slate-100 px-3 py-2.5 tabular-nums';
const num = 'text-right';

function Table({ head, children, foot }: { head: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead><tr>{head}</tr></thead>
        <tbody className="[&_tr:hover_td]:bg-slate-50">{children}</tbody>
        {foot && <tfoot className="[&_td]:bg-slate-50 [&_td]:font-semibold">{foot}</tfoot>}
      </table>
    </div>
  );
}

type TabProps = { r: Report; money: (v: number) => string };

function SalesTab({ r, money }: TabProps) {
  const payCells = (m: Money) => r.paymentTypes.map((p) => <td key={p.id} className={clsx(td, num)}>{money(m.payments[p.id] ?? 0)}</td>);
  const row = (label: ReactNode, m: Money) => (
    <>
      <td className={td}>{label}</td>
      <td className={clsx(td, num)}>{m.bills}</td>
      <td className={clsx(td, num)}>{money(m.gross)}</td>
      <td className={clsx(td, num)}>{money(m.discount)}</td>
      <td className={clsx(td, num, 'font-semibold')}>{money(m.net)}</td>
      {payCells(m)}
      <td className={clsx(td, num)}>{money(m.tips)}</td>
    </>
  );
  return (
    <div className="space-y-4">
      <Card title="By business day" padded={false}>
        <Table
          head={<>
            <th className={th}>Business day</th><th className={clsx(th, num)}>Bills</th><th className={clsx(th, num)}>Gross</th>
            <th className={clsx(th, num)}>Discount</th><th className={clsx(th, num)}>Net sales</th>
            {r.paymentTypes.map((p) => <th key={p.id} className={clsx(th, num)}>{p.name}</th>)}
            <th className={clsx(th, num)}>Tips</th>
          </>}
          foot={r.days.length > 1 ? <tr>{row('Total', r.totals)}</tr> : undefined}
        >
          {[...r.days].reverse().map((d) => <tr key={d.date}>{row(fmtDay(d.date), d)}</tr>)}
        </Table>
      </Card>
      <Card title={`Bills (${r.totals.bills}${r.billsShown < r.totals.bills ? `, latest ${r.billsShown} shown` : ''})`} padded={false}>
        <Table head={<>
          <th className={th}>Invoice</th><th className={th}>Business day</th><th className={th}>Time (branch)</th><th className={th}>Branch</th>
          <th className={th}>Cashier</th><th className={th}>Paid by</th><th className={clsx(th, num)}>Discount</th><th className={clsx(th, num)}>Tip</th><th className={clsx(th, num)}>Total</th>
        </>}>
          {r.bills.map((b) => (
            <tr key={b.id}>
              <td className={clsx(td, 'font-medium text-brand-700')}>{b.invoiceNo}</td>
              <td className={td}>{fmtDay(b.businessDate)}</td>
              <td className={td}>{b.time}</td>
              <td className={td}>{b.branchName}</td>
              <td className={td}>{b.cashierName}</td>
              <td className={td}>{b.paidBy}</td>
              <td className={clsx(td, num)}>{b.discount ? money(b.discount) : '—'}</td>
              <td className={clsx(td, num)}>{b.tip ? money(b.tip) : '—'}</td>
              <td className={clsx(td, num, 'font-semibold')}>{money(b.total)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

function StaffTab({ r, money }: TabProps) {
  const staffTotal = r.staff.reduce((n, s) => n + s.amount, 0) || 1;
  const staffMax = Math.max(1, ...r.staff.map((s) => s.amount));
  return (
    <div className="space-y-4">
      <Card title="Service staff" padded={false}>
        <p className="px-4 pt-3 text-xs text-slate-500 sm:px-5">Services and packages done by each staff member (the staff chosen on the bill), and tips given to them.</p>
        {r.staff.length ? (
          <Table head={<>
            <th className={th}>Staff</th><th className={clsx(th, num)}>Services</th><th className={clsx(th, num)}>Packages</th><th className={clsx(th, num)}>Bills</th>
            <th className={clsx(th, num)}>Sales</th><th className={clsx(th, num)}>Tips</th><th className={clsx(th, num)}>Share</th>
          </>}>
            {r.staff.map((s) => (
              <tr key={s.userId}>
                <td className={clsx(td, 'font-medium')}>{s.name}</td>
                <td className={clsx(td, num)}>{s.services}</td>
                <td className={clsx(td, num)}>{s.packages}</td>
                <td className={clsx(td, num)}>{s.bills}</td>
                <td className={clsx(td, num, 'font-semibold')}>{money(s.amount)}</td>
                <td className={clsx(td, num)}>{money(s.tips)}</td>
                <td className={clsx(td, 'w-48')}>
                  <div className="flex items-center justify-end gap-2">
                    <div className="h-3.5 w-24 rounded bg-slate-100"><div className="h-full rounded-r bg-brand-600" style={{ width: `${Math.max(2, (s.amount / staffMax) * 100)}%` }} title={`${s.name}: ${money(s.amount)}`} /></div>
                    <span className="w-10 text-right">{Math.round((s.amount / staffTotal) * 100)}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <p className="p-5 text-sm text-slate-500">No services or packages in these days.</p>}
      </Card>
      <Card title="Cashiers" padded={false}>
        <p className="px-4 pt-3 text-xs text-slate-500 sm:px-5">Bills each cashier took between Day Open and Close.</p>
        <Table head={<>
          <th className={th}>Cashier</th><th className={clsx(th, num)}>Days</th><th className={clsx(th, num)}>Bills</th><th className={clsx(th, num)}>Discount</th>
          <th className={clsx(th, num)}>Net sales</th>{r.paymentTypes.map((p) => <th key={p.id} className={clsx(th, num)}>{p.name}</th>)}<th className={clsx(th, num)}>Tips</th>
        </>}>
          {r.cashiers.map((c) => (
            <tr key={c.userId}>
              <td className={clsx(td, 'font-medium')}>{c.name}</td>
              <td className={clsx(td, num)}>{c.days}</td>
              <td className={clsx(td, num)}>{c.bills}</td>
              <td className={clsx(td, num)}>{money(c.discount)}</td>
              <td className={clsx(td, num, 'font-semibold')}>{money(c.net)}</td>
              {r.paymentTypes.map((p) => <td key={p.id} className={clsx(td, num)}>{money(c.payments[p.id] ?? 0)}</td>)}
              <td className={clsx(td, num)}>{money(c.tips)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

// ---- charts -----------------------------------------------------------------------------------

/** Vertical bars, one series. Values sit above each bar; hover shows the full figure. */
function Columns({ data }: { data: { key: string; label: string; value: number; short: string; tip: string }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div>
      <div className="flex h-48 items-end gap-2 border-b border-slate-300 px-1">
        {data.map((d) => (
          <div key={d.key} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={d.tip}>
            <span className="mb-1 truncate text-[11px] tabular-nums text-slate-600">{d.value ? d.short : ''}</span>
            <div className="w-full max-w-12 rounded-t bg-brand-600 group-hover:bg-brand-700" style={{ height: `${d.value ? Math.max(2, (d.value / max) * 85) : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="flex gap-2 px-1 pt-1.5">
        {data.map((d) => <div key={d.key} className="min-w-0 flex-1 truncate text-center text-[11px] text-slate-500">{d.label}</div>)}
      </div>
    </div>
  );
}

/** Horizontal bars, one series, value at the end of each row. */
function Bars({ rows, money }: { rows: { name: string; amount: number; sub?: string }[]; money: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((x) => x.amount));
  if (!rows.length) return <p className="text-sm text-slate-500">Nothing sold.</p>;
  return (
    <div className="space-y-2">
      {rows.map((x) => (
        <div key={x.name} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm" title={`${x.name}: ${money(x.amount)}${x.sub ? ` (${x.sub})` : ''}`}>
          <span className="truncate text-slate-700">{x.name}</span>
          <div className="h-3.5 rounded bg-slate-100"><div className="h-full rounded-r bg-brand-600" style={{ width: `${Math.max(1, (x.amount / max) * 100)}%` }} /></div>
          <span className="w-28 text-right tabular-nums text-slate-900">{money(x.amount)}</span>
        </div>
      ))}
    </div>
  );
}

const KIND = { service: 'Services', product: 'Products', package: 'Packages' } as Record<string, string>;
const compact = (v: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

function AnalysisTab({ r, money }: TabProps) {
  // Every day in the range gets a bar, also days with no sales (up to about two months).
  const days: string[] = [];
  for (let d = r.from; d <= r.to && days.length < 62; d = shift(d, 1)) days.push(d);
  const byDay = new Map(r.days.map((d) => [d.date, d]));
  const hours = r.byHour.length ? Array.from({ length: r.byHour.at(-1)!.hour - r.byHour[0]!.hour + 1 }, (_, i) => r.byHour[0]!.hour + i) : [];
  const byHour = new Map(r.byHour.map((h) => [h.hour, h]));
  return (
    <div className="space-y-4">
      <Card title="Net sales by business day">
        <Columns data={days.map((d) => {
          const m = byDay.get(d);
          return { key: d, label: fmtDay(d), value: m?.net ?? 0, short: compact(m?.net ?? 0), tip: `${fmtDay(d)}: ${money(m?.net ?? 0)} from ${m?.bills ?? 0} bills` };
        })} />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="By type"><p className="-mt-1 mb-3 text-xs text-slate-500">Line amounts before the bill discount</p>
          <Bars money={money} rows={r.byType.map((t) => ({ name: KIND[t.kind] ?? t.kind, amount: t.amount, sub: `${t.quantity} sold` }))} />
        </Card>
        <Card title="By payment"><p className="-mt-1 mb-3 text-xs text-slate-500">What customers paid with, change given back</p>
          <Bars money={money} rows={r.paymentTypes.map((p) => ({ name: p.name, amount: r.totals.payments[p.id] ?? 0 }))} />
        </Card>
        <Card title="Top items"><p className="-mt-1 mb-3 text-xs text-slate-500">Best-selling services, products and packages</p>
          <Bars money={money} rows={r.topItems.map((t) => ({ name: t.name, amount: t.amount, sub: `${t.quantity} × ${(KIND[t.kind] ?? t.kind).toLowerCase().replace(/s$/, '')}` }))} />
        </Card>
        <Card title="By category"><p className="-mt-1 mb-3 text-xs text-slate-500">Categories from Masters</p>
          <Bars money={money} rows={r.byCategory.slice(0, 10).map((c) => ({ name: c.name, amount: c.amount, sub: `${c.quantity} sold` }))} />
        </Card>
      </div>
      <Card title="Busy hours">
        <p className="-mt-1 mb-3 text-xs text-slate-500">Net sales by the hour the bill was made (branch time)</p>
        <Columns data={hours.map((h) => {
          const m = byHour.get(h);
          return { key: String(h), label: hourLabel(h), value: m?.net ?? 0, short: compact(m?.net ?? 0), tip: `${hourLabel(h)}: ${money(m?.net ?? 0)} from ${m?.bills ?? 0} bills` };
        })} />
      </Card>
    </div>
  );
}
