/**
 * Reports menu. Sales Report, Staff wise Sales Report, Sales Analysis and Daily Report read one
 * API call (/api/pos/reports/sales) for the chosen business days and branch, kept in the URL
 * so switching tabs keeps the filters.
 */
import { currentLocale } from '../../lib/i18n';
import { POS } from '@biz/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Ban, CalendarDays, Download, Eye, Printer, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, Spinner, Textarea, toast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { exportRows, type SheetColumn } from '../../lib/excel';
import { printReceipt } from '../../lib/receipt';
import { BusinessDayTab, dmy, type BusinessDayReport } from './BusinessDayTab';

type Tab = 'sales' | 'staff' | 'analysis' | 'commission' | 'shifts' | 'daily' | 'business-day' | 'canceled';
type Money = { bills: number; gross: number; discount: number; net: number; tips: number; collected: number; payments: Record<string, number> };
interface Report {
  from: string; to: string; today: string; branchId: string | null;
  paymentTypes: { id: string; name: string }[];
  totals: Money;
  days: (Money & { date: string; services: number; packages: number })[];
  bills: { id: string; invoiceNo: string; businessDate: string; createdAt: string; time: string; branchName: string; cashierName: string; paidBy: string; discount: number; tip: number; total: number }[];
  billsShown: number;
  staff: { userId: string; name: string; services: number; packages: number; products: number; bills: number; amount: number; commission: number; tips: number }[];
  cashiers: (Money & { userId: string; name: string; days: number })[];
  byType: { kind: string; quantity: number; amount: number }[];
  byCategory: { name: string; quantity: number; amount: number }[];
  topItems: { name: string; kind: string; quantity: number; amount: number }[];
  byHour: { hour: number; bills: number; net: number }[];
}

export interface ShiftRow {
  id: string; userId: string; cashierName: string; branchName: string; businessDate: string; status: 'open' | 'closed';
  opened: string; closed: string | null; bills: number; invoiceValue: number; commission: number;
}
export interface ShiftReport {
  status: 'open' | 'closed'; cashiers: { id: string; name: string }[];
  totals: { shifts: number; bills: number; invoiceValue: number; commission: number }; shifts: ShiftRow[];
}

interface CommissionRow {
  id: string; saleId: string; invoiceNo: string; businessDate: string; time: string; branchName: string; service: string; quantity: number;
  staffUserId: string; staffName: string; value: number; discount: number; net: number; tip: number; paidBy: string;
  commissionType: 'percent' | 'amount' | null; commissionRate: number | null; commission: number;
}
type CommissionSum = { services: number; value: number; discount: number; net: number; tips: number; commission: number };
interface CommissionReport {
  from: string; to: string; today: string; staffOptions: { id: string; name: string }[];
  totals: CommissionSum; staff: (CommissionSum & { id: string; name: string })[]; rows: CommissionRow[];
}

interface CanceledReport {
  totals: { invoices: number; value: number };
  invoices: { id: string; invoiceNo: string; businessDate: string | null; branchName: string; cashierName: string; customerName: string | null; paidBy: string; total: number; canceledAt: string; canceledBy: string | null; reason: string | null }[];
}

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'sales', label: 'Sales Report', hint: 'Every bill by business day. A day runs from Day Open to Close, even past midnight.' },
  { key: 'staff', label: 'Staff wise Sales Report', hint: 'Services and packages per staff member, the commission they earned and tips they received.' },
  { key: 'analysis', label: 'Sales Analysis', hint: 'Trends and what sells: by day, type, category, item, payment and hour.' },
  { key: 'commission', label: 'Staff Commission Report', hint: 'Every service a staff member did, after discount, with the commission they earned.' },
  { key: 'shifts', label: 'Shift Report', hint: 'Cashier shifts from Day Open to Close: what each one billed and the commission earned in it.' },
  { key: 'daily', label: 'Daily Report', hint: 'One row per business day: what was sold and how it was paid.' },
  { key: 'business-day', label: 'Business Day', hint: 'What is left each day after staff commission and expenses.' },
  { key: 'canceled', label: 'Canceled Invoices', hint: 'Invoices that were canceled, by the day of cancellation. They do not count in any other report.' },
];

// ---- dates ------------------------------------------------------------------------------------

/** Today's date (YYYY-MM-DD) in the company's time zone. */
export function todayIn(tz: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA').format(new Date());
  }
}
export const shift = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(currentLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
/**
 * Date picker that always reads DD/MM/YYYY. The browser's own date box follows the computer's
 * regional format, so it sits invisible on top and only opens the calendar.
 */
function DateBox({ value, onChange, ...rest }: { id?: string; value: string; min?: string; max?: string; onChange: (v: string) => void }) {
  return (
    <span className="relative inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums text-slate-700 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
      <span dir="ltr" translate="no">{dmy(value)}</span>
      <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden />
      <input {...rest} type="date" value={value} onChange={(e) => e.target.value && onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the browser opens its own */ } }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </span>
  );
}

/** Daily = today, Weekly = this week from Sunday, Monthly = this month. Custom = the From/To dates. */
function presets(today: string) {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return [
    { key: 'daily', label: 'Daily', from: today, to: today },
    { key: 'weekly', label: 'Weekly', from: shift(today, -weekday), to: today },
    { key: 'monthly', label: 'Monthly', from: `${today.slice(0, 8)}01`, to: today },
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

  const staffId = params.get('staff') || '';
  const isCommission = tab === 'commission';
  const isShifts = tab === 'shifts';
  const isBusinessDay = tab === 'business-day';
  const isCanceled = tab === 'canceled';
  const shiftView = params.get('view') === 'closed' ? 'closed' : 'open';
  const cashierId = params.get('cashier') || '';
  const q = useQuery({
    queryKey: ['reports', 'sales', from, to, branchId],
    queryFn: () => api.get<Report>('/api/pos/reports/sales', { from, to, branchId }),
    enabled: !isCommission && !isShifts && !isBusinessDay && !isCanceled,
  });
  const bq = useQuery({
    queryKey: ['reports', 'business-day', from, to, branchId],
    queryFn: () => api.get<BusinessDayReport>('/api/pos/reports/business-day', { from, to, branchId }),
    enabled: isBusinessDay,
  });
  const sq = useQuery({
    queryKey: ['reports', 'shifts', shiftView, from, to, branchId, cashierId],
    queryFn: () => api.get<ShiftReport>('/api/pos/reports/shifts', shiftView === 'open' ? { status: 'open', branchId } : { status: 'closed', from, to, branchId, userId: cashierId }),
    enabled: isShifts,
    refetchInterval: isShifts && shiftView === 'open' ? 30_000 : false,
  });
  const cq = useQuery({
    queryKey: ['reports', 'commission', from, to, branchId, staffId],
    queryFn: () => api.get<CommissionReport>('/api/pos/reports/commission', { from, to, branchId, staffId }),
    enabled: isCommission,
  });
  const xq = useQuery({
    queryKey: ['reports', 'canceled', from, to, branchId],
    queryFn: () => api.get<CanceledReport>('/api/pos/reports/canceled', { from, to, branchId }),
    enabled: isCanceled,
  });
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const money = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: me.tenant.currency }).format(v);
  const info = TABS.find((t) => t.key === tab)!;
  const qs = params.toString() ? `?${params.toString()}` : '';
  const r = q.data;

  const exportSheet = async () => {
    if (isShifts) {
      if (!sq.data) return;
      await exportRows([
        { key: 'cashierName', title: 'Cashier', width: 22 }, { key: 'branchName', title: 'Branch', width: 18 }, { key: 'status', title: 'Status' },
        { key: 'opened', title: 'Shift start', width: 20 }, { key: 'closed', title: 'Shift closed', width: 20 }, { key: 'bills', title: 'Invoices' },
        { key: 'invoiceValue', title: 'Invoice value' }, { key: 'commission', title: 'Commission' },
      ], sq.data.shifts.map((x) => ({ ...x, status: x.status === 'open' ? 'Open' : 'Closed' })), `shifts-${shiftView}${shiftView === 'closed' ? `-${from}${to !== from ? `-to-${to}` : ''}` : ''}.xlsx`);
      return;
    }
    if (isCommission) {
      if (!cq.data) return;
      await exportRows([
        { key: 'businessDate', title: 'Business day', width: 12 }, { key: 'time', title: 'Time', width: 10 }, { key: 'invoiceNo', title: 'Invoice', width: 14 },
        { key: 'staffName', title: 'Staff', width: 20 }, { key: 'service', title: 'Service', width: 26 }, { key: 'quantity', title: 'Qty', width: 6 },
        { key: 'value', title: 'Value' }, { key: 'discount', title: 'Discount' }, { key: 'net', title: 'Net item value' }, { key: 'tip', title: 'Tip' },
        { key: 'paidBy', title: 'Payment', width: 16 }, { key: 'rate', title: 'Commission %/value', width: 16 }, { key: 'commission', title: 'Commission' },
      ], cq.data.rows.map((x) => ({ ...x, rate: rateText(x, money) })), `staff-commission-${from}${to !== from ? `-to-${to}` : ''}.xlsx`);
      return;
    }
    if (isBusinessDay) {
      if (!bq.data) return;
      const rows = bq.data.days.map((d) => ({ ...d, date: dmy(d.date) }));
      await exportRows([
        { key: 'date', title: 'Date', width: 14 }, { key: 'bills', title: 'Bills' }, { key: 'sales', title: 'Sales' }, { key: 'commission', title: 'Staff commission', width: 18 },
        { key: 'expenses', title: 'Expenses' }, { key: 'netProfit', title: 'Net profit' },
      ], rows.length > 1 ? [...rows, { ...bq.data.totals, date: 'Total' }] : rows, `business-day-${from}${to !== from ? `-to-${to}` : ''}.xlsx`);
      return;
    }
    if (isCanceled) {
      if (!xq.data) return;
      await exportRows([
        { key: 'invoiceNo', title: 'Invoice', width: 14 }, { key: 'businessDate', title: 'Business day', width: 12 }, { key: 'canceledAt', title: 'Canceled on', width: 20 },
        { key: 'canceledBy', title: 'Canceled by', width: 20 }, { key: 'reason', title: 'Reason', width: 30 }, { key: 'branchName', title: 'Branch', width: 18 },
        { key: 'cashierName', title: 'Cashier', width: 20 }, { key: 'customerName', title: 'Customer', width: 20 }, { key: 'paidBy', title: 'Paid by', width: 16 }, { key: 'total', title: 'Total' },
      ], xq.data.invoices, `canceled-invoices-${from}${to !== from ? `-to-${to}` : ''}.xlsx`);
      return;
    }
    if (!r) return;
    const name = `${tab}-report-${from}${to !== from ? `-to-${to}` : ''}.xlsx`;
    const payCols: SheetColumn[] = r.paymentTypes.map((p) => ({ key: `pay_${p.id}`, title: p.name, width: 14 }));
    const withPay = <T extends { payments: Record<string, number> }>(row: T) => ({ ...row, ...Object.fromEntries(r.paymentTypes.map((p) => [`pay_${p.id}`, row.payments[p.id] ?? 0])) });
    if (tab === 'staff') {
      await exportRows([
        { key: 'name', title: 'Staff', width: 24 }, { key: 'services', title: 'Services' }, { key: 'packages', title: 'Packages' },
        { key: 'bills', title: 'Bills' }, { key: 'amount', title: 'Sales' }, { key: 'commission', title: 'Commission' }, { key: 'tips', title: 'Tips' },
      ], r.staff, name);
    } else if (tab === 'daily') {
      const rows = [...r.days].reverse().map((d) => withPay({ ...dailyRow(d), date: dmy(d.date) }));
      if (r.days.length > 1) rows.push(withPay({ ...dailyRow({ ...r.totals, services: sum(r.days, 'services'), packages: sum(r.days, 'packages') }), date: 'Total' }));
      await exportRows([
        { key: 'date', title: 'Date', width: 14 }, { key: 'services', title: 'Service Count' }, { key: 'packages', title: 'Package' }, { key: 'bills', title: 'Bill Count' },
        { key: 'sales', title: 'Sales' }, ...payCols,
      ], rows, name);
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
        actions={<Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportSheet} disabled={isCanceled ? !xq.data?.invoices.length : isShifts ? !sq.data?.shifts.length : isCommission ? !cq.data?.rows.length : isBusinessDay ? !bq.data?.days.length : !r || !r.totals.bills}>Export Excel</Button>}
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map((t) => (
          <NavLink key={t.key} to={`/reports/${t.key}${qs}`}
            className={({ isActive }) => clsx('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium', isActive ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>
            {t.label}
          </NavLink>
        ))}
      </nav>

      {isShifts && (
        <div className="mb-4 inline-flex rounded-lg bg-slate-100 p-1">
          {(['open', 'closed'] as const).map((v) => (
            <button key={v} type="button" onClick={() => set({ view: v === 'open' ? '' : v })}
              className={clsx('rounded-md px-4 py-1.5 text-sm font-medium', shiftView === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
              {v === 'open' ? 'Open shifts' : 'Closed shifts'}
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        {!(isShifts && shiftView === 'open') && (<>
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
          <button type="button" onClick={() => (document.getElementById('report-from') as HTMLInputElement | null)?.showPicker?.()}
            className={clsx('rounded-lg px-3 py-1.5 text-sm font-medium', !presets(today).some((p) => p.from === from && p.to === to) ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
            Custom
          </button>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">From
          <DateBox id="report-from" value={from} max={today} onChange={(v) => set({ from: v, to: v > to ? v : to })} />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">To
          <DateBox value={to} min={from} onChange={(v) => set({ to: v })} />
        </label>
        </>)}
        {isShifts && shiftView === 'open' && <span className="text-sm text-slate-500">Shifts that are open right now. Updates every 30 seconds.</span>}
        <div className="flex-1" />
        {isShifts && shiftView === 'closed' && (
          <label className="flex items-center gap-2 text-sm text-slate-600">Cashier
            <select value={cashierId} onChange={(e) => set({ cashier: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">All cashiers</option>
              {(sq.data?.cashiers ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        {isCommission && (
          <label className="flex items-center gap-2 text-sm text-slate-600">Staff
            <select value={staffId} onChange={(e) => set({ staff: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">All staff</option>
              {(cq.data?.staffOptions ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              {staffId && cq.data && !cq.data.staffOptions.some((x) => x.id === staffId) && <option value={staffId}>Chosen staff</option>}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-600">Branch
          <select value={branchId} onChange={(e) => set({ branch: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">All my branches</option>
            {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      </div>

      {isShifts ? (
        sq.isLoading ? <Spinner /> : sq.isError ? <ErrorState error={sq.error} onRetry={() => sq.refetch()} /> : sq.data && <ShiftsTab r={sq.data} money={money} />
      ) : isCommission ? (
        cq.isLoading ? <Spinner /> : cq.isError ? <ErrorState error={cq.error} onRetry={() => cq.refetch()} /> : cq.data && <CommissionTab r={cq.data} money={money} onInvoice={setInvoiceId} />
      ) : isBusinessDay ? (
        bq.isLoading ? <Spinner /> : bq.isError ? <ErrorState error={bq.error} onRetry={() => bq.refetch()} /> : bq.data && <BusinessDayTab r={bq.data} currency={me.tenant.currency} />
      ) : isCanceled ? (
        xq.isLoading ? <Spinner /> : xq.isError ? <ErrorState error={xq.error} onRetry={() => xq.refetch()} /> : xq.data && <CanceledTab r={xq.data} money={money} onInvoice={setInvoiceId} />
      ) : q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <>
          {tab === 'daily' ? (
          <div className="mb-4 grid grid-cols-2 gap-3 lg:flex lg:[&>*]:flex-1">
            <Kpi label="Sales" value={money(dailyRow({ ...r.totals, services: 0, packages: 0 }).sales)} hint={`${r.totals.bills} bill${r.totals.bills === 1 ? '' : 's'}, after discount`} />
            {/* One box per payment type; together they add up to Sales. */}
            {r.paymentTypes.map((p) => <Kpi key={p.id} label={p.name} value={money(r.totals.payments[p.id] ?? 0)} hint="received" />)}
            <Kpi label="Services" value={String(sum(r.days, 'services'))} hint={`${sum(r.days, 'packages')} package${sum(r.days, 'packages') === 1 ? '' : 's'}`} />
          </div>
          ) : (
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Net sales" value={money(r.totals.net)} hint={`${r.totals.bills} bill${r.totals.bills === 1 ? '' : 's'}`} />
            <Kpi label="Discount" value={money(r.totals.discount)} hint="given at checkout" />
            <Kpi label="Tips" value={money(r.totals.tips)} hint="paid on top, for staff" />
            <Kpi label="Collected" value={money(r.totals.collected)} hint="all payments, change given back" />
          </div>
          )}
          {!r.totals.bills ? (
            <Card><EmptyState title="No sales in these days" description="Pick other dates or another branch." /></Card>
          ) : tab === 'sales' ? <SalesTab r={r} money={money} onInvoice={setInvoiceId} /> : tab === 'staff' ? <StaffTab r={r} money={money} /> : tab === 'daily' ? <DailyTab r={r} money={money} /> : <AnalysisTab r={r} money={money} />}
        </>
      )}
      <InvoiceModal key={invoiceId ?? ''} id={invoiceId} money={money} onClose={() => setInvoiceId(null)} />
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

export const th = 'whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
export const td = 'whitespace-nowrap border-b border-slate-100 px-2.5 py-2.5 tabular-nums';
export const num = 'text-right';

export function Table({ head, children, foot }: { head: ReactNode; children: ReactNode; foot?: ReactNode }) {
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

/**
 * Daily Report figures. Sales is after discount and includes tips, which are paid on top of the bill
 * (Sales = what was paid in Cash, Card, Fawran…).
 */
type DayIn = Money & { services: number; packages: number };
const round2 = (n: number) => Math.round(n * 100) / 100;
function dailyRow(m: DayIn) {
  return { ...m, sales: round2(m.net + m.tips) };
}
const sum = (days: Report['days'], k: 'services' | 'packages') => days.reduce((n, d) => n + d[k], 0);

function DailyTab({ r, money }: TabProps) {
  const row = (label: ReactNode, m: DayIn) => {
    const d = dailyRow(m);
    return (
      <>
        <td className={td}>{label}</td>
        <td className={clsx(td, num)}>{d.services}</td>
        <td className={clsx(td, num)}>{d.packages}</td>
        <td className={clsx(td, num)}>{d.bills}</td>
        <td className={clsx(td, num, 'font-semibold')}>{money(d.sales)}</td>
        {r.paymentTypes.map((p) => <td key={p.id} className={clsx(td, num)}>{money(d.payments[p.id] ?? 0)}</td>)}
      </>
    );
  };
  return (
    <Card title="By business day" padded={false}>
      <p className="px-4 pt-3 text-xs text-slate-500 sm:px-5">A business day runs from Day Open to Close, even past midnight. Sales are after discount and include tips.</p>
      <Table
        head={<>
          <th className={th}>Date</th><th className={clsx(th, num)}>Service Count</th><th className={clsx(th, num)}>Package</th><th className={clsx(th, num)}>Bill Count</th>
          <th className={clsx(th, num)}>Sales</th>
          {r.paymentTypes.map((p) => <th key={p.id} className={clsx(th, num)}>{p.name}</th>)}
        </>}
        foot={r.days.length > 1 ? <tr>{row('Total', { ...r.totals, services: sum(r.days, 'services'), packages: sum(r.days, 'packages') })}</tr> : undefined}
      >
        {[...r.days].reverse().map((d) => <tr key={d.date}>{row(dmy(d.date), d)}</tr>)}
      </Table>
    </Card>
  );
}

function SalesTab({ r, money, onInvoice }: TabProps & { onInvoice: (id: string) => void }) {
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
              <td className={td}><button type="button" onClick={() => onInvoice(b.id)} className="font-medium text-brand-700 hover:underline">{b.invoiceNo}</button></td>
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
        <p className="px-4 pt-3 text-xs text-slate-500 sm:px-5">Services and packages done by each staff member (the staff chosen on the bill), the commission they earned, and tips given to them.</p>
        {r.staff.length ? (
          <Table head={<>
            <th className={th}>Staff</th><th className={clsx(th, num)}>Services</th><th className={clsx(th, num)}>Packages</th><th className={clsx(th, num)}>Bills</th>
            <th className={clsx(th, num)}>Sales</th><th className={clsx(th, num)}>Commission</th><th className={clsx(th, num)}>Tips</th><th className={clsx(th, num)}>Share</th>
          </>}>
            {r.staff.map((s) => (
              <tr key={s.userId}>
                <td className={clsx(td, 'font-medium')}>{s.name}</td>
                <td className={clsx(td, num)}>{s.services}</td>
                <td className={clsx(td, num)}>{s.packages}</td>
                <td className={clsx(td, num)}>{s.bills}</td>
                <td className={clsx(td, num, 'font-semibold')}>{money(s.amount)}</td>
                <td className={clsx(td, num)}>{money(s.commission)}</td>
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

// ---- staff commission -------------------------------------------------------------------------

const rateText = (x: { commissionType: string | null; commissionRate: number | null }, money: (v: number) => string) =>
  x.commissionType === 'percent' ? `${x.commissionRate}%` : x.commissionType === 'amount' ? `${money(x.commissionRate ?? 0)} each` : '—';

function CommissionTab({ r, money, onInvoice }: { r: CommissionReport; money: (v: number) => string; onInvoice: (id: string) => void }) {
  const t = r.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Services" value={String(t.services)} hint="done by staff" />
        <Kpi label="Value" value={money(t.value)} hint="before discount" />
        <Kpi label="Net item value" value={money(t.net)} hint={`after ${money(t.discount)} discount`} />
        <Kpi label="Tips" value={money(t.tips)} hint="given to these staff" />
        <Kpi label="Commission" value={money(t.commission)} hint="to pay staff" />
      </div>
      {!r.rows.length ? <Card><EmptyState title="No services in these days" description="Pick other dates, another branch or another staff member." /></Card> : (
        <>
          {r.staff.length > 1 && (
            <Card title="By staff" padded={false}>
              <Table head={<>
                <th className={th}>Staff</th><th className={clsx(th, num)}>Services</th><th className={clsx(th, num)}>Value</th><th className={clsx(th, num)}>Discount</th>
                <th className={clsx(th, num)}>Net item value</th><th className={clsx(th, num)}>Tips</th><th className={clsx(th, num)}>Commission</th>
              </>} foot={<tr><td className={td}>Total</td><td className={clsx(td, num)}>{t.services}</td><td className={clsx(td, num)}>{money(t.value)}</td><td className={clsx(td, num)}>{money(t.discount)}</td><td className={clsx(td, num)}>{money(t.net)}</td><td className={clsx(td, num)}>{money(t.tips)}</td><td className={clsx(td, num)}>{money(t.commission)}</td></tr>}>
                {r.staff.map((x) => (
                  <tr key={x.id}>
                    <td className={clsx(td, 'font-medium')}>{x.name}</td><td className={clsx(td, num)}>{x.services}</td><td className={clsx(td, num)}>{money(x.value)}</td>
                    <td className={clsx(td, num)}>{money(x.discount)}</td><td className={clsx(td, num)}>{money(x.net)}</td><td className={clsx(td, num)}>{money(x.tips)}</td>
                    <td className={clsx(td, num, 'font-semibold')}>{money(x.commission)}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
          <Card title={`Invoices (${new Set(r.rows.map((x) => x.saleId)).size})`} padded={false}>
            <Table head={<>
              <th className={th}>Date &amp; time</th><th className={th}>Invoice</th><th className={th}>Staff</th><th className={th}>Service</th>
              <th className={clsx(th, num)}>Value</th><th className={clsx(th, num)}>Discount</th><th className={clsx(th, num)}>Net value</th><th className={clsx(th, num)}>Tip</th>
              <th className={th}>Payment</th><th className={clsx(th, num)}>Comm. %</th><th className={clsx(th, num)}>Commission</th><th className={th} />
            </>}>
              {r.rows.map((x) => (
                <tr key={x.id}>
                  <td className={td}>{fmtDay(x.businessDate)}<span className="block text-xs text-slate-500">{x.time}</span></td>
                  <td className={clsx(td, 'font-medium text-slate-700')}>{x.invoiceNo}</td>
                  <td className={td}>{x.staffName}</td>
                  <td className={td}>{x.service}{x.quantity !== 1 && <span className="text-slate-500"> × {x.quantity}</span>}</td>
                  <td className={clsx(td, num)}>{money(x.value)}</td>
                  <td className={clsx(td, num)}>{x.discount ? money(x.discount) : '—'}</td>
                  <td className={clsx(td, num)}>{money(x.net)}</td>
                  <td className={clsx(td, num)}>{x.tip ? money(x.tip) : '—'}</td>
                  <td className={td}>{x.paidBy}</td>
                  <td className={clsx(td, num)}>{rateText(x, money)}</td>
                  <td className={clsx(td, num, 'font-semibold')}>{money(x.commission)}</td>
                  <td className={clsx(td, 'py-1.5')}><Button size="sm" variant="secondary" icon={<Eye className="h-4 w-4" />} onClick={() => onInvoice(x.saleId)}>Show invoice</Button></td>
                </tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}

interface Invoice {
  status: string; canceledAt: string | null; canceledByName: string | null; cancelReason: string | null;
  id: string; invoiceNo: string; branchName: string; branchAddress: string | null; branchPhone: string | null; cashierName: string; createdAt: string; businessDate: string | null;
  customerName: string | null; customerMobile: string | null;
  subtotal: string; discountAmount: string; tipAmount: string; tipStaffName: string | null; total: string; changeDue: string | null;
  items: { id: string; name: string; kind: string; quantity: string; unitPrice: string; lineTotal: string; discountAmount: string; netAmount: string | null; staffName: string | null; commissionAmount: string }[];
  payments: { id: string; paymentTypeName: string; amount: string; reference: string | null }[];
}

/** One invoice as it was billed, with each line's discount share and staff commission. */
function InvoiceModal({ id, money, onClose }: { id: string | null; money: (v: number) => string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['pos', 'sale', id], queryFn: () => api.get<Invoice>(`/api/pos/sales/${id}`), enabled: !!id });
  const s = q.data;
  const me = useTenantMe();
  const m = (v: string | number | null) => money(Number(v ?? 0));
  const { can } = useAuth();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const cancel = useMutation({
    mutationFn: () => api.post<Invoice>(`/api/pos/sales/${id}/cancel`, { reason }),
    onSuccess: (sale) => {
      qc.setQueryData(['pos', 'sale', id], sale);
      setAsking(false);
      toast.success('Invoice canceled');
      // Totals, stock, stamps and Cash Book all change.
      void qc.invalidateQueries();
    },
  });

  if (s && asking) {
    return (
      <Modal key="cancel" open onClose={() => !cancel.isPending && setAsking(false)} title={`Cancel ${s.invoiceNo}?`}
        footer={<>
          <Button variant="secondary" onClick={() => setAsking(false)} disabled={cancel.isPending}>Keep invoice</Button>
          <Button variant="danger" onClick={() => cancel.mutate()} loading={cancel.isPending}>Yes, cancel invoice</Button>
        </>}>
        <div className="space-y-4 text-sm text-slate-600">
          <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 font-semibold text-slate-900"><span>Total</span><span className="tabular-nums">{m(s.total)}</span></div>
          <p>The invoice comes out of sales, commission, tips, shifts and the Cash Book of its business day. Stock and loyalty stamps are put back. This cannot be undone.</p>
          <p>Money is not refunded automatically. Give it back to the customer yourself.</p>
          <Field label="Reason (optional)"><Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {cancel.error && <Alert tone="error">{(cancel.error as Error).message}</Alert>}
        </div>
      </Modal>
    );
  }

  const footer = (
    <>
      {s?.status === 'completed' && can(POS.cancel) && <Button variant="danger" className="me-auto" icon={<Ban className="h-4 w-4" />} onClick={() => setAsking(true)}>Cancel</Button>}
      <Button variant="secondary" onClick={onClose}>Close</Button>
      <Button icon={<Printer className="h-4 w-4" />} disabled={!s} onClick={() => s && printReceipt(s, me.tenant.name, me.tenant.currency)}>Print (80mm)</Button>
    </>
  );
  return (
    <Modal open={!!id} onClose={onClose} title={s ? `Invoice ${s.invoiceNo}` : 'Invoice'} size="lg" footer={footer}>
      {q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} /> : s && (
        <div className="space-y-4 text-sm">
          {s.status === 'canceled' && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
              <p className="font-semibold">Canceled</p>
              <p><span>{s.canceledByName ?? '—'}</span> · <span>{s.canceledAt ? new Date(s.canceledAt).toLocaleString() : '—'}</span></p>
              {s.cancelReason && <p translate="no">{s.cancelReason}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-slate-600 sm:grid-cols-4">
            <div><p className="text-xs text-slate-400">Date</p>{new Date(s.createdAt).toLocaleString()}</div>
            <div><p className="text-xs text-slate-400">Business day</p>{s.businessDate ? fmtDay(s.businessDate) : '—'}</div>
            <div><p className="text-xs text-slate-400">Branch</p>{s.branchName}</div>
            <div><p className="text-xs text-slate-400">Cashier</p>{s.cashierName}</div>
          </div>
          <Table head={<>
            <th className={th}>Item</th><th className={th}>Staff</th><th className={clsx(th, num)}>Qty</th><th className={clsx(th, num)}>Value</th>
            <th className={clsx(th, num)}>Discount</th><th className={clsx(th, num)}>Net</th><th className={clsx(th, num)}>Commission</th>
          </>}>
            {s.items.map((i) => (
              <tr key={i.id}>
                <td className={td}>{i.name}</td><td className={td}>{i.staffName ?? '—'}</td><td className={clsx(td, num)}>{Number(i.quantity)}</td>
                <td className={clsx(td, num)}>{m(i.lineTotal)}</td><td className={clsx(td, num)}>{Number(i.discountAmount) ? m(i.discountAmount) : '—'}</td>
                <td className={clsx(td, num)}>{m(i.netAmount ?? Number(i.lineTotal) - Number(i.discountAmount))}</td>
                <td className={clsx(td, num)}>{Number(i.commissionAmount) ? m(i.commissionAmount) : '—'}</td>
              </tr>
            ))}
          </Table>
          <div className="ml-auto max-w-xs space-y-1">
            <Line label="Subtotal" value={m(s.subtotal)} />
            {!!Number(s.discountAmount) && <Line label="Discount" value={`− ${m(s.discountAmount)}`} />}
            {!!Number(s.tipAmount) && <Line label={`Tip${s.tipStaffName ? ` (${s.tipStaffName})` : ''}`} value={m(s.tipAmount)} />}
            <Line label="Total" value={m(s.total)} bold />
            {s.payments.map((p) => <Line key={p.id} label={`Paid by ${p.paymentTypeName}${p.reference ? ` (${p.reference})` : ''}`} value={m(p.amount)} />)}
            {!!Number(s.changeDue) && <Line label="Change" value={m(s.changeDue)} />}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return <div className={clsx('flex justify-between gap-4', bold ? 'border-t border-slate-200 pt-1 font-semibold text-slate-900' : 'text-slate-600')}><span>{label}</span><span className="tabular-nums">{value}</span></div>;
}

// ---- canceled invoices -------------------------------------------------------------------------

function CanceledTab({ r, money, onInvoice }: { r: CanceledReport; money: (v: number) => string; onInvoice: (id: string) => void }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Canceled invoices" value={String(r.totals.invoices)} hint="in these days" />
        <Kpi label="Canceled value" value={money(r.totals.value)} hint="tips included" />
      </div>
      {!r.invoices.length ? <Card><EmptyState title="No canceled invoices" description="Pick other dates or another branch." /></Card> : (
        <Card padded={false}>
          <Table head={<>
            <th className={th}>Invoice</th><th className={th}>Business day</th><th className={th}>Canceled on</th><th className={th}>Canceled by</th><th className={th}>Reason</th>
            <th className={th}>Branch</th><th className={th}>Cashier</th><th className={th}>Paid by</th><th className={clsx(th, num)}>Total</th>
          </>}>
            {r.invoices.map((x) => (
              <tr key={x.id}>
                <td className={td}><button type="button" onClick={() => onInvoice(x.id)} className="font-medium text-brand-700 hover:underline">{x.invoiceNo}</button></td>
                <td className={td}>{x.businessDate ? fmtDay(x.businessDate) : '—'}</td>
                <td className={td}>{fmtStamp(x.canceledAt)}</td>
                <td className={td}>{x.canceledBy ?? '—'}</td>
                <td className={clsx(td, 'min-w-40 max-w-xs !whitespace-normal break-words')} translate="no">{x.reason ?? '—'}</td>
                <td className={td}>{x.branchName}</td>
                <td className={td}>{x.cashierName}</td>
                <td className={td}>{x.paidBy}</td>
                <td className={clsx(td, num, 'font-semibold')}>{money(x.total)}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}

// ---- shifts -----------------------------------------------------------------------------------

/** "2026-12-14 07:05 PM" (branch time) shown as "Mon, Dec 14 · 07:05 PM". */
export const fmtStamp = (v: string | null) => (v ? `${fmtDay(v.slice(0, 10))} · ${v.slice(11)}` : '—');

export function ShiftStatus({ status }: { status: 'open' | 'closed' }) {
  return status === 'open'
    ? <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700"><span className="h-1.5 w-1.5 rounded-full bg-green-500" />Shift open</span>
    : <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Closed</span>;
}

/** Asks before closing another cashier's shift. */
function CloseShiftModal({ shift: x, money, onClose }: { shift: ShiftRow; money: (v: number) => string; onClose: () => void }) {
  const qc = useQueryClient();
  const close = useMutation({
    mutationFn: () => api.post(`/api/pos/shifts/${x.id}/close`),
    onSuccess: () => { toast.success('Shift closed'); onClose(); void qc.invalidateQueries(); },
  });
  const row = 'flex justify-between gap-3 border-b border-slate-100 px-3 py-2 last:border-0';
  const val = 'font-semibold tabular-nums text-slate-900';
  return (
    <Modal open onClose={() => !close.isPending && onClose()} title="Close shift"
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={close.isPending}>Keep open</Button>
        <Button variant="danger" onClick={() => close.mutate()} loading={close.isPending}>Close shift</Button>
      </>}>
      <div className="space-y-3 text-sm text-slate-600">
        <div className="rounded-xl border border-slate-200">
          <div className={row}><span>Cashier</span><span className={val} translate="no">{x.cashierName}</span></div>
          <div className={row}><span>Branch</span><span className={val} translate="no">{x.branchName}</span></div>
          <div className={row}><span>Shift start</span><span className={val}>{fmtStamp(x.opened)}</span></div>
          <div className={row}><span>Invoice value ({x.bills} bill{x.bills === 1 ? '' : 's'})</span><span className={val}>{money(x.invoiceValue)}</span></div>
          <div className={row}><span>Commission</span><span className={val}>{money(x.commission)}</span></div>
        </div>
        <p>To sell again, the cashier must press Day Open.</p>
        {close.error && <Alert tone="error">{(close.error as Error).message}</Alert>}
      </div>
    </Modal>
  );
}

function ShiftsTab({ r, money }: { r: ShiftReport; money: (v: number) => string }) {
  const t = r.totals;
  const { can } = useAuth();
  const [closing, setClosing] = useState<ShiftRow | null>(null);
  if (r.status === 'open') {
    if (!r.shifts.length) return <Card><EmptyState title="No shifts open" description="Cashiers appear here after they press Day Open." /></Card>;
    return (
      <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {r.shifts.map((x) => (
          <div key={x.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-slate-900">{x.cashierName}</p>
                <p className="truncate text-xs text-slate-500">{x.branchName}</p>
              </div>
              <ShiftStatus status={x.status} />
            </div>
            <p className="mt-3 text-xs text-slate-500">Shift start</p>
            <p className="text-sm font-medium text-slate-800">{fmtStamp(x.opened)}</p>
            <div className="mt-3 flex items-end gap-3 border-t border-slate-100 pt-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500">Invoice value ({x.bills} bill{x.bills === 1 ? '' : 's'})</p>
                <p className="text-lg font-semibold tabular-nums text-slate-900">{money(x.invoiceValue)}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500">Commission</p>
                <p className="text-lg font-semibold tabular-nums text-slate-900">{money(x.commission)}</p>
              </div>
              {can(POS.closeShift) && (
                <button type="button" title="Close shift" aria-label="Close shift" onClick={() => setClosing(x)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:border-red-600 hover:bg-red-600 hover:text-white">
                  <X className="h-[18px] w-[18px]" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {closing && <CloseShiftModal shift={r.shifts.find((x) => x.id === closing.id) ?? closing} money={money} onClose={() => setClosing(null)} />}
      </>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Closed shifts" value={String(t.shifts)} hint="in these days" />
        <Kpi label="Invoices" value={String(t.bills)} hint="billed in them" />
        <Kpi label="Invoice value" value={money(t.invoiceValue)} hint="tips included" />
        <Kpi label="Commission" value={money(t.commission)} hint="earned by staff" />
      </div>
      {!r.shifts.length ? <Card><EmptyState title="No closed shifts" description="Pick other dates, another branch or another cashier." /></Card> : (
        <Card padded={false}>
          <Table head={<>
            <th className={th}>Cashier</th><th className={th}>Branch</th><th className={th}>Status</th><th className={th}>Shift start</th><th className={th}>Shift closed</th>
            <th className={clsx(th, num)}>Invoices</th><th className={clsx(th, num)}>Invoice value</th><th className={clsx(th, num)}>Commission</th>
          </>}>
            {r.shifts.map((x) => (
              <tr key={x.id}>
                <td className={clsx(td, 'font-medium')}>{x.cashierName}</td>
                <td className={td}>{x.branchName}</td>
                <td className={td}><ShiftStatus status={x.status} /></td>
                <td className={td}>{fmtStamp(x.opened)}</td>
                <td className={td}>{fmtStamp(x.closed)}</td>
                <td className={clsx(td, num)}>{x.bills}</td>
                <td className={clsx(td, num, 'font-semibold')}>{money(x.invoiceValue)}</td>
                <td className={clsx(td, num)}>{money(x.commission)}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
