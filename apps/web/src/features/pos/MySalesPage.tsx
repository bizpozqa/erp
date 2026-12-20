/**
 * My Sales Report: the signed-in user's own figures, one row per business day, made for phones.
 * Bills = bills they rang up; Services, Service amount (after discount) and Commission = lines
 * where they are the staff member.
 */
import { currentLocale } from '../../lib/i18n';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { EmptyState, ErrorState, Input, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { shift, todayIn } from '../reports/ReportsPage';

interface Day { date: string; bills: number; services: number; amount: number; commission: number }
interface Report { from: string; to: string; name: string; days: Day[]; totals: Omit<Day, 'date'> }

export function MySalesPage() {
  const me = useTenantMe();
  const today = todayIn(me.tenant.timezone);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const presets = [
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'week', label: 'This week', from: shift(today, -weekday), to: today },
    { key: 'month', label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  ];
  const [range, setRange] = useState({ key: 'week', from: presets[1].from, to: presets[1].to });
  const q = useQuery({
    queryKey: ['pos', 'my-report', range.from, range.to],
    queryFn: () => api.get<Report>(`/api/pos/my-report?from=${range.from}&to=${range.to}`),
    enabled: range.from <= range.to,
  });
  const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cur = me.tenant.currency;
  const t = q.data?.totals;
  const dayLabel = (d: string) => {
    const x = new Date(`${d}T00:00:00`);
    return { date: x.toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' }), weekday: x.toLocaleDateString(currentLocale(), { weekday: 'short' }) };
  };
  const th = 'px-2 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-slate-500 first:pl-3 first:text-left last:pr-3';
  const td = 'px-2 py-2.5 text-right tabular-nums first:pl-3 first:text-left last:pr-3';

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div>
        <h1 className="text-xl font-bold text-slate-900">My Sales Report</h1>
        <p className="text-sm text-slate-500">{me.user.fullName} · your bills and commission per day</p>
      </div>
      <div className="flex rounded-xl bg-slate-100 p-1" role="group" aria-label="Period">
        {[...presets, { key: 'custom', label: 'Custom', from: range.from, to: range.to }].map((p) => (
          <button key={p.key} type="button" aria-pressed={range.key === p.key} onClick={() => setRange({ key: p.key, from: p.from, to: p.to })}
            className={clsx('flex-1 rounded-lg py-2 text-sm font-medium', range.key === p.key ? 'bg-white font-semibold text-brand-700 shadow-sm' : 'text-slate-600')}>
            {p.label}
          </button>
        ))}
      </div>
      {range.key === 'custom' && (
        <div className="flex gap-2">
          <label className="flex-1 text-xs text-slate-500">From<Input type="date" value={range.from} max={today} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} /></label>
          <label className="flex-1 text-xs text-slate-500">To<Input type="date" value={range.to} max={today} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} /></label>
        </div>
      )}
      {range.from > range.to ? <p className="text-sm text-red-700">The start date is after the end date.</p>
        : q.isLoading ? <Spinner />
        : q.error ? <ErrorState error={q.error} onRetry={q.refetch} />
        : t && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Kpi label="Bills" value={String(t.bills)} />
              <Kpi label="Services" value={String(t.services)} />
              <Kpi label="Service amount" value={`${cur} ${money(t.amount)}`} cls="text-brand-700" />
              <Kpi label="My commission" value={`${cur} ${money(t.commission)}`} cls="text-green-700" />
            </div>
            {q.data!.days.length ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr><th className={th}>Date</th><th className={th}>Bills</th><th className={th}>Services</th><th className={th}>Service amount</th><th className={th}>Commission</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {q.data!.days.map((d) => {
                      const l = dayLabel(d.date);
                      return (
                        <tr key={d.date}>
                          <td className={td}><span className="block whitespace-nowrap font-semibold text-slate-900">{l.date}</span><span className="text-xs text-slate-400">{l.weekday}</span></td>
                          <td className={td}>{d.bills}</td>
                          <td className={td}>{d.services}</td>
                          <td className={td}>{money(d.amount)}</td>
                          <td className={clsx(td, 'font-semibold text-green-700')}>{money(d.commission)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-slate-200 bg-slate-50 font-bold">
                    <tr><td className={td}>Total</td><td className={td}>{t.bills}</td><td className={td}>{t.services}</td><td className={td}>{money(t.amount)}</td><td className={clsx(td, 'text-green-700')}>{money(t.commission)}</td></tr>
                  </tfoot>
                </table>
              </div>
            ) : <EmptyState title="No sales in this period" description="Bills you make and services you do will show here." />}
            <p className="px-1 pb-4 text-xs text-slate-500">Amounts in {cur}. Service amount is the price of the services you did after discount; commission is what you earned on them.</p>
          </>
        )}
    </div>
  );
}

function Kpi({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={clsx('mt-0.5 text-lg font-bold', cls ?? 'text-slate-900')}>{value}</p>
    </div>
  );
}
