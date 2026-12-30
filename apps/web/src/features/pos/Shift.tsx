/**
 * Day Open / Close for the POS till. A cashier opens the day before selling; sales from Day
 * Open until Close count as that day's sales. Close shows the cashier's own report first.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Power } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { currentLocale, useT } from '../../lib/i18n';

export interface ShiftInfo { id: string; businessDate: string; openedAt: string; userName: string }
interface Top { name: string; quantity: number; amount: number }
export interface ShiftReport {
  cashier: string; businessDate: string; openedAt: string; closedAt: string; bills: number; sales: number; discount: number; tips: number;
  payments: { name: string; method: string; amount: number }[];
  topService: Top | null; topProduct: Top | null; topPackage: Top | null;
}

export function useShift() {
  const me = useTenantMe();
  return useQuery({
    queryKey: ['pos', 'shift', me.activeBranchId],
    queryFn: () => api.get<{ shift: ShiftInfo | null; required: boolean }>('/api/pos/shift'),
    enabled: !!me.activeBranchId,
    // An administrator can close this shift from the Shift Report; the till then asks for Day Open.
    refetchInterval: 30_000,
  });
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const timeOf = (d: Date | string) => new Date(d).toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' });

/** Covers the till until the day is opened. Shows today's date and a live clock. */
export function DayOpenScreen() {
  const me = useTenantMe();
  const qc = useQueryClient();
  const now = useNow();
  const branch = me.branches.find((b) => b.id === me.activeBranchId)?.name ?? '';
  const open = useMutation({
    mutationFn: () => api.post('/api/pos/shift/open'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pos', 'shift'] }),
  });
  return (
    <div className="fixed inset-x-0 bottom-0 top-14 z-[15] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Day open">
      <div className="w-full max-w-sm rounded-2xl bg-white px-6 py-7 text-center shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{branch} · {me.user.fullName}</p>
        <p className="mt-3 text-5xl font-extrabold tabular-nums text-slate-900">{now.toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>
        <p className="mt-1 text-[15px] text-slate-600">{now.toLocaleDateString(currentLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        {open.error && <div className="mt-4 text-left"><Alert tone="error">{(open.error as Error).message}</Alert></div>}
        <button type="button" onClick={() => open.mutate()} disabled={open.isPending}
          className="mt-6 h-14 w-full rounded-xl bg-green-600 text-lg font-extrabold text-white hover:bg-green-700 disabled:opacity-60">
          {open.isPending ? 'Opening…' : 'Day Open'}
        </button>
        <p className="mt-2.5 text-xs text-slate-500">Sales from Day Open until Close count as today's sales.</p>
      </div>
    </div>
  );
}

/** "Close" next to the branch name in the header; opens the cashier's report and closes the day. */
export function DayCloseButton() {
  const shift = useShift();
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!shift.data?.shift) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-sm font-bold text-red-700 hover:bg-red-100">
        <Power className="h-3.5 w-3.5" /> {t('Close')}
      </button>
      {open && <CloseDayModal shift={shift.data.shift} onClose={() => setOpen(false)} />}
    </>
  );
}

function CloseDayModal({ shift, onClose }: { shift: ShiftInfo; onClose: () => void }) {
  const me = useTenantMe();
  const qc = useQueryClient();
  const now = useNow();
  const cur = me.tenant.currency;
  const fmt = (n: number) => `${cur} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const branch = me.branches.find((b) => b.id === me.activeBranchId)?.name ?? '';
  const report = useQuery({ queryKey: ['pos', 'shift-report', shift.id], queryFn: () => api.get<ShiftReport>('/api/pos/shift/report'), refetchOnWindowFocus: false });
  const close = useMutation({
    mutationFn: () => api.post<ShiftReport>('/api/pos/shift/close'),
    onSuccess: () => { onClose(); qc.invalidateQueries({ queryKey: ['pos'] }); },
  });
  const r = report.data;
  const top = (label: string, t: Top | null | undefined) => (
    <div className="flex justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
      <span className="text-slate-600">{label}</span>
      <span className="text-right font-semibold text-slate-900">{t ? `${t.name} (${t.quantity})` : '—'}</span>
    </div>
  );
  return (
    <Modal open onClose={onClose} title="Close day: my report"
      footer={<><Button variant="secondary" onClick={onClose}>Keep selling</Button><Button variant="danger" onClick={() => close.mutate()} loading={close.isPending} disabled={!r}>Close day</Button></>}>
      <p className="-mt-1 mb-4 text-sm text-slate-500">{me.user.fullName} · {branch} · from {timeOf(shift.openedAt)} to {timeOf(now)}</p>
      {report.isLoading && <Spinner />}
      {report.error && <Alert tone="error">{(report.error as Error).message}</Alert>}
      {r && (
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-brand-50 p-3"><p className="text-xs font-semibold text-brand-700">Sales ({r.bills} {r.bills === 1 ? 'bill' : 'bills'})</p><p className="text-xl font-extrabold text-slate-900">{fmt(r.sales)}</p></div>
            <div className="rounded-xl bg-red-50 p-3"><p className="text-xs font-semibold text-red-700">Discount given</p><p className="text-xl font-extrabold text-slate-900">{fmt(r.discount)}</p></div>
          </div>
          <div className="rounded-xl border border-slate-200 px-3 py-1">
            {r.payments.map((p) => (
              <div key={p.name} className="flex justify-between border-b border-slate-100 py-2"><span className="text-slate-600">{p.name}</span><span className="font-bold">{fmt(p.amount)}</span></div>
            ))}
            <div className="flex justify-between py-2"><span className="text-slate-600">Tips</span><span className="font-bold">{fmt(r.tips)}</span></div>
          </div>
          <div className="rounded-xl border border-slate-200 px-3 py-1">
            {top('Top service', r.topService)}
            {top('Top product', r.topProduct)}
            {top('Top package', r.topPackage)}
          </div>
          {close.error && <Alert tone="error">{(close.error as Error).message}</Alert>}
        </div>
      )}
    </Modal>
  );
}
