/**
 * Reports → Business Day: one row per business day with its net profit
 * (sales without tips − staff commission − Cash Book expenses). A date opens that day's details.
 */
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { Card, EmptyState, Modal } from '../../components/ui';
import { currentLocale } from '../../lib/i18n';
import { num, Table, td, th } from './ReportsPage';

interface Figures { bills: number; sales: number; tips: number; commission: number; expenses: number; netProfit: number }
interface Entry { id: string; paidTo: string; reason: string; amount: number }
export interface BusinessDay extends Figures {
  date: string;
  staff: { name: string; services: number; value: number; commission: number }[];
  expenseList: Entry[];
  notExpenses: Entry[];
}
export interface BusinessDayReport { from: string; to: string; today: string; totals: Figures; days: BusinessDay[] }

/** 2026-12-30 → 30/12/2026 */
export const dmy = (d: string) => d.split('-').reverse().join('/');
const weekday = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(currentLocale(), { weekday: 'short' });

export function BusinessDayTab({ r, currency }: { r: BusinessDayReport; currency: string }) {
  const [date, setDate] = useState<string | null>(null);
  const open = r.days.find((d) => d.date === date);
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  const plain = new Intl.NumberFormat('en', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const amt = (v: number) => plain.format(v).replace('-', '−');
  const profit = (v: number) => clsx(td, num, 'font-semibold', v < 0 ? 'text-red-700' : 'text-slate-900');
  const cells = (f: Figures) => (
    <>
      <td className={clsx(td, num)}>{f.bills}</td>
      <td className={clsx(td, num)}>{amt(f.sales)}</td>
      <td className={clsx(td, num)}>{amt(f.commission)}</td>
      <td className={clsx(td, num)}>{amt(f.expenses)}</td>
      <td className={profit(f.netProfit)}><span dir="ltr">{amt(f.netProfit)}</span></td>
    </>
  );

  if (!r.days.length) return <Card><EmptyState title="No sales or expenses in these days" description="Pick other dates or another branch." /></Card>;
  return (
    <>
      <Card title="By business day" padded={false}>
        <p className="px-4 py-3 text-xs text-slate-500 sm:px-5"><span translate="no">{currency}</span> · <span>Sales are after discount and without tips, because tips belong to the staff. Tap a date to see its details.</span></p>
        <Table
          head={<>
            <th className={th}>Date</th><th className={clsx(th, num)}>Bills</th><th className={clsx(th, num)}>Sales</th>
            <th className={clsx(th, num)}>Staff commission</th><th className={clsx(th, num)}>Expenses</th><th className={clsx(th, num)}>Net profit</th>
          </>}
          foot={r.days.length > 1 ? <tr><td className={td}>Total</td>{cells(r.totals)}</tr> : undefined}
        >
          {r.days.map((d) => (
            <tr key={d.date}>
              <td className={td}>
                <button type="button" onClick={() => setDate(d.date)} className="font-medium text-brand-700 hover:underline"><span dir="ltr" translate="no">{dmy(d.date)}</span></button>
                <span className="ms-1.5 text-slate-500">{weekday(d.date)}</span>
              </td>
              {cells(d)}
            </tr>
          ))}
        </Table>
      </Card>
      {open && <DayModal d={open} amt={amt} currency={currency} onClose={() => setDate(null)} />}
    </>
  );
}

function DayModal({ d, amt, currency, onClose }: { d: BusinessDay; amt: (v: number) => string; currency: string; onClose: () => void }) {
  const line = (label: string, value: string, className?: string) => (
    <div className={clsx('flex justify-between gap-4 py-1', className)}><span>{label}</span><span dir="ltr" className="tabular-nums">{value}</span></div>
  );
  const section = (title: string, children: ReactNode) => (
    <section className="overflow-hidden rounded-lg border border-slate-200"><h3 className="px-3 py-2.5 text-sm font-semibold text-slate-900">{title}</h3>{children}</section>
  );
  const none = (text: string) => <p className="px-3 pb-3 text-sm text-slate-500">{text}</p>;
  const entryRows = (list: Entry[]) => list.map((e) => (
    <tr key={e.id}><td className={clsx(td, '!whitespace-normal')}>{e.paidTo}</td><td className={clsx(td, '!whitespace-normal')}>{e.reason}</td><td className={clsx(td, num)}>{amt(e.amount)}</td></tr>
  ));
  const entryHead = <><th className={th}>Paid to</th><th className={th}>Reason</th><th className={clsx(th, num)}>Amount</th></>;
  return (
    <Modal open size="lg" onClose={onClose} title={`${weekday(d.date)} ${dmy(d.date)}`}>
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          {line('Sales', amt(d.sales))}
          {line('Staff commission', `− ${amt(d.commission)}`)}
          {line('Expenses', `− ${amt(d.expenses)}`)}
          {line('Net profit', `${currency} ${amt(d.netProfit)}`, clsx('mt-1 border-t border-slate-200 pt-2 text-base font-semibold', d.netProfit < 0 ? 'text-red-700' : 'text-slate-900'))}
        </div>
        {section('Staff commission', d.staff.length ? (
          <Table head={<><th className={th}>Staff</th><th className={clsx(th, num)}>Services</th><th className={clsx(th, num)}>Service sales</th><th className={clsx(th, num)}>Commission</th></>}>
            {d.staff.map((s, i) => (
              <tr key={i}><td className={td}>{s.name}</td><td className={clsx(td, num)}>{s.services}</td><td className={clsx(td, num)}>{amt(s.value)}</td><td className={clsx(td, num)}>{amt(s.commission)}</td></tr>
            ))}
          </Table>
        ) : none('No commission on this day.'))}
        {section('Expenses', d.expenseList.length ? <Table head={entryHead}>{entryRows(d.expenseList)}</Table> : none('No expenses on this day.'))}
        {(d.tips > 0 || d.notExpenses.length > 0) && section('Not counted in the profit', (
          <Table head={entryHead}>
            {d.tips > 0 && <tr><td className={td}>Tips</td><td className={clsx(td, '!whitespace-normal')}>Paid on top of the bill, for the staff</td><td className={clsx(td, num)}>{amt(d.tips)}</td></tr>}
            {entryRows(d.notExpenses)}
          </Table>
        ))}
      </div>
    </Modal>
  );
}
