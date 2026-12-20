/**
 * Recent bills tab on POS Billing: the bills of the cashier's open shift, newest first,
 * each with a View button that shows the receipt and can print it again.
 */
import { currentLocale } from '../../lib/i18n';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Eye, Printer } from 'lucide-react';
import { Button, EmptyState, ErrorState, Modal, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { printReceipt, receiptHtml, type ReceiptSale } from '../../lib/receipt';
import { useState } from 'react';

interface Bill { id: string; invoiceNo: string; createdAt: string; total: string; customerName: string | null; items: number; payments: string[] }
interface Bills { openedAt: string | null; bills: Bill[]; count: number; total: number }

const PAY_CLS: Record<string, string> = { cash: 'bg-green-50 text-green-700', card: 'bg-violet-50 text-violet-700', fawran: 'bg-orange-50 text-orange-700' };

export function useShiftBills() {
  const me = useTenantMe();
  return useQuery({ queryKey: ['pos', 'shift-bills', me.activeBranchId], queryFn: () => api.get<Bills>('/api/pos/shift/bills'), enabled: !!me.activeBranchId });
}

export function RecentBills() {
  const me = useTenantMe();
  const q = useShiftBills();
  const [view, setView] = useState<string | null>(null);
  const fmt = (n: number | string) => `${me.tenant.currency} ${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const time = (d: string) => new Date(d).toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const r = q.data!;
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-sm text-slate-800">
        <span className="font-semibold">{r.openedAt ? 'This shift' : 'Today'}</span>
        {r.openedAt && <span className="text-slate-600"> · opened {time(r.openedAt)}</span>}
        <span className="block font-medium text-brand-700">{r.count} bill{r.count === 1 ? '' : 's'} · {fmt(r.total)}</span>
      </div>
      {r.bills.length ? (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {r.bills.map((b) => (
            <div key={b.id} className="flex items-center gap-3 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">{b.invoiceNo}</p>
                <p className="text-xs text-slate-500">{time(b.createdAt)} · {b.customerName || 'Walk-in'} · {b.items} item{b.items === 1 ? '' : 's'}</p>
              </div>
              <div className="text-right">
                <p className="whitespace-nowrap font-bold text-slate-900">{fmt(b.total)}</p>
                <span className={clsx('inline-block rounded-full px-2 py-0.5 text-[11px] font-medium', b.payments.length === 1 ? PAY_CLS[b.payments[0].toLowerCase()] ?? 'bg-slate-100 text-slate-600' : 'bg-slate-100 text-slate-600')}>
                  {b.payments.join(' + ')}
                </span>
              </div>
              <Button size="sm" variant="secondary" icon={<Eye className="h-4 w-4" />} onClick={() => setView(b.id)}>View</Button>
            </div>
          ))}
        </div>
      ) : <EmptyState title="No bills yet" description={r.openedAt ? 'Bills you make in this shift show here.' : 'Bills you make today show here.'} />}
      <BillModal id={view} onClose={() => setView(null)} />
    </div>
  );
}

/** The bill as its 80mm receipt, with Print. */
function BillModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const me = useTenantMe();
  const q = useQuery({ queryKey: ['pos', 'sale', id], queryFn: () => api.get<ReceiptSale>(`/api/pos/sales/${id}`), enabled: !!id });
  const s = q.data;
  return (
    <Modal open={!!id} onClose={onClose} title={s ? s.invoiceNo : 'Bill'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button icon={<Printer className="h-4 w-4" />} disabled={!s} onClick={() => s && printReceipt(s, me.tenant.name, me.tenant.currency)}>Print</Button>
      </>}>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} /> : s && (
        <div className="flex justify-center rounded-lg bg-slate-50 p-3">
          <iframe title={`Receipt ${s.invoiceNo}`} sandbox="" srcDoc={receiptHtml(s, me.tenant.name, me.tenant.currency)}
            className="h-[60vh] w-[80mm] max-w-full rounded border border-slate-200 bg-white" />
        </div>
      )}
    </Modal>
  );
}
