/**
 * Cash Book: one branch, one business day. Daily Opening is typed in by hand, cash from POS
 * sales flows in (green), Add puts cash in (green), Reduce takes cash out (red), and the
 * Daily Closing at the bottom is what should be in the drawer.
 */
import { currentLocale } from '../../lib/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, ErrorState, Field, Input, Modal, PageHeader, Spinner, toast, useConfirm } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';

type Kind = 'sale' | 'add' | 'reduce';
interface Line { id: string; kind: Kind; time: string; title: string; detail: string; by: string | null; amount: number; balance: number; isExpense?: boolean }
interface Book {
  date: string; today: string; branchId: string; branchName: string;
  opening: { amount: number; set: boolean; by: string | null; at: string | null };
  previousClosing: number | null;
  lines: Line[];
  totals: { opening: number; cashSales: number; added: number; reduced: number; closing: number; cashBills: number };
}

const shiftDay = (d: string, days: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
};
const longDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(currentLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export function CashBookPage() {
  const me = useTenantMe();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || '';
  const branchId = params.get('branch') || me.activeBranchId || me.branches[0]?.id || '';
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const key = ['cashbook', branchId, date];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Book>('/api/pos/cashbook', { date, branchId }) });
  const b = q.data;
  const money = (v: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: me.tenant.currency }).format(v);
  const put = (data: Book) => qc.setQueryData(key, data);

  const [entry, setEntry] = useState<null | 'add' | 'reduce'>(null);
  const confirm = useConfirm();

  // ---- Daily Opening ----
  const [editOpening, setEditOpening] = useState(false);
  const [openingText, setOpeningText] = useState('');
  useEffect(() => {
    if (b) {
      setEditOpening(!b.opening.set);
      setOpeningText(b.opening.set ? String(b.opening.amount) : '');
    }
  }, [b?.date, b?.branchId, b?.opening.set, b?.opening.amount]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveOpening = useMutation({
    mutationFn: (amount: number) => api.put<Book>('/api/pos/cashbook/opening', { date: b!.date, branchId: b!.branchId, amount }),
    onSuccess: (data) => { put(data); setEditOpening(false); toast.success('Daily opening saved'); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not save the opening'),
  });
  const submitOpening = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(openingText);
    if (openingText.trim() === '' || !Number.isFinite(n) || n < 0) return toast.error('Enter the cash in the drawer at the start of the day');
    saveOpening.mutate(n);
  };

  const remove = (l: Line) => confirm.ask({
    title: 'Remove this entry?',
    message: <>This removes <b>{l.kind === 'add' ? 'Add' : 'Reduce'} {money(l.amount)}</b> paid to <b>{l.title}</b> ({l.detail}) from the Cash Book.</>,
    confirmLabel: 'Remove', danger: true,
    action: async () => { put(await api.del<Book>(`/api/pos/cashbook/entries/${l.id}`)); toast.success('Entry removed'); },
  });

  const day = b?.date ?? date;
  const isToday = b ? b.date === b.today : true;

  return (
    <div>
      <PageHeader
        title="Cash Book"
        description="Cash in the drawer for one day: the opening, cash from sales, money added or taken out, and the closing."
        actions={b && (
          <div className="flex gap-2">
            <Button className="bg-emerald-600 hover:bg-emerald-700" icon={<Plus className="h-4 w-4" />} onClick={() => setEntry('add')}>Add</Button>
            <Button variant="danger" icon={<Minus className="h-4 w-4" />} onClick={() => setEntry('reduce')}>Reduce</Button>
          </div>
        )}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous day" onClick={() => day && set({ date: shiftDay(day, -1) })} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><ChevronLeft className="h-4 w-4" /></button>
          <input type="date" value={day} max={b?.today} onChange={(e) => e.target.value && set({ date: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
          <button type="button" aria-label="Next day" disabled={isToday} onClick={() => day && set({ date: shiftDay(day, 1) })} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {!isToday && <button type="button" onClick={() => set({ date: '' })} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-200">Today</button>}
        {b && <span className="text-sm text-slate-500">{longDay(b.date)}</span>}
        <div className="flex-1" />
        {me.branches.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-slate-600">Branch
            <select value={branchId} onChange={(e) => set({ branch: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              {me.branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : b && (
        <>
          {/* Daily Opening */}
          <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex-1">
                <div className="text-sm font-semibold text-slate-900">Daily Opening</div>
                <div className="text-xs text-slate-500">
                  {b.opening.set ? <>Cash counted in the drawer at the start of the day{b.opening.by ? `, entered by ${b.opening.by}` : ''}.</> : 'Count the cash in the drawer and enter it to start the day.'}
                </div>
              </div>
              {editOpening ? (
                <form onSubmit={submitOpening} className="flex flex-wrap items-center gap-2">
                  {b.previousClosing !== null && !b.opening.set && (
                    <button type="button" onClick={() => setOpeningText(String(b.previousClosing))} className="text-xs font-medium text-brand-700 hover:underline">
                      Use yesterday&apos;s closing {money(b.previousClosing)}
                    </button>
                  )}
                  <Input type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00" value={openingText} onChange={(e) => setOpeningText(e.target.value)} className="w-40 text-right" autoFocus />
                  <Button type="submit" loading={saveOpening.isPending}>Save</Button>
                  {b.opening.set && <Button variant="ghost" onClick={() => setEditOpening(false)}>Cancel</Button>}
                </form>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="text-2xl font-bold tabular-nums text-slate-900">{money(b.opening.amount)}</span>
                  <Button variant="secondary" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditOpening(true)}>Edit</Button>
                </div>
              )}
            </div>
          </div>

          {/* Summary */}
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Daily Opening" value={money(b.totals.opening)} />
            <Tile label={`Cash sales (${b.totals.cashBills} bill${b.totals.cashBills === 1 ? '' : 's'})`} value={`+ ${money(b.totals.cashSales)}`} tone="in" />
            <Tile label="Added" value={`+ ${money(b.totals.added)}`} tone="in" />
            <Tile label="Reduced" value={`− ${money(b.totals.reduced)}`} tone="out" />
          </div>

          {/* Book */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Paid to / Particulars</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">By</th>
                    <th className="px-4 py-3 text-right">Cash in</th>
                    <th className="px-4 py-3 text-right">Cash out</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="w-10 px-2 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50/50">
                    <td className="px-4 py-3 text-slate-400">—</td>
                    <td className="px-4 py-3 font-medium text-slate-900">Daily Opening</td>
                    <td className="px-4 py-3 text-slate-500">Cash at the start of the day</td>
                    <td className="px-4 py-3 text-slate-500">{b.opening.by ?? ''}</td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{money(b.totals.opening)}</td>
                    <td />
                  </tr>
                  {b.lines.map((l) => (
                    <tr key={`${l.kind}-${l.id}`} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500">{l.time}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <KindBadge kind={l.kind} />
                          <span className="font-medium text-slate-900">{l.title}</span>
                          {l.isExpense === false && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Not an expense</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{l.detail}</td>
                      <td className="px-4 py-3 text-slate-500">{l.by}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-emerald-600">{l.kind !== 'reduce' ? money(l.amount) : ''}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-red-600">{l.kind === 'reduce' ? money(l.amount) : ''}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{money(l.balance)}</td>
                      <td className="px-2 py-3 text-right">
                        {l.kind !== 'sale' && (
                          <button type="button" aria-label="Remove entry" onClick={() => remove(l)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!b.lines.length && (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No cash sales or entries on this day yet.</td></tr>
                  )}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                  <tr>
                    <td colSpan={4} className="px-4 py-3 font-medium text-slate-600">Totals</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-600">{money(b.totals.cashSales + b.totals.added)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-red-600">{money(b.totals.reduced)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Daily Closing */}
          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl bg-slate-900 px-5 py-4 text-white">
            <div className="flex-1">
              <div className="text-xs uppercase tracking-wide text-slate-400">Daily Closing</div>
              <div className="text-sm text-slate-300">
                {money(b.totals.opening)} opening + {money(b.totals.cashSales)} cash sales + {money(b.totals.added)} added − {money(b.totals.reduced)} reduced
              </div>
            </div>
            <div className="text-3xl font-bold tabular-nums">{money(b.totals.closing)}</div>
          </div>
        </>
      )}

      {b && entry && (
        <EntryModal type={entry} book={b} onClose={() => setEntry(null)} onSaved={(data) => { put(data); setEntry(null); }} />
      )}
      {confirm.dialog}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'in' | 'out' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={clsx('mt-1 text-lg font-bold tabular-nums', tone === 'in' ? 'text-emerald-600' : tone === 'out' ? 'text-red-600' : 'text-slate-900')}>{value}</div>
    </div>
  );
}

function KindBadge({ kind }: { kind: Kind }) {
  const s = { sale: ['Sale', 'bg-emerald-50 text-emerald-700'], add: ['Add', 'bg-emerald-50 text-emerald-700'], reduce: ['Reduce', 'bg-red-50 text-red-700'] }[kind];
  return <span className={clsx('rounded-full px-2 py-0.5 text-xs font-medium', s[1])}>{s[0]}</span>;
}

function EntryModal({ type, book, onClose, onSaved }: { type: 'add' | 'reduce'; book: Book; onClose: () => void; onSaved: (b: Book) => void }) {
  const [paidTo, setPaidTo] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [isExpense, setIsExpense] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => api.post<Book>('/api/pos/cashbook/entries', { date: book.date, branchId: book.branchId, type, paidTo, reason, amount: Number(amount), isExpense }),
    onSuccess: (data) => { toast.success(type === 'add' ? 'Cash added' : 'Cash reduced'); onSaved(data); },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fields ?? {}).length) setErrors(e.fields as Record<string, string>);
      else toast.error(e instanceof Error ? e.message : 'Could not save');
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!paidTo.trim()) errs.paidTo = 'Enter who it was paid to';
    if (!reason.trim()) errs.reason = 'Enter the reason for the payment';
    if (!(Number(amount) > 0)) errs.amount = 'Enter an amount above 0';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };
  const add = type === 'add';
  return (
    <Modal
      open
      onClose={onClose}
      title={add ? 'Add cash' : 'Reduce cash'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="cashbook-entry" loading={save.isPending} variant={add ? 'primary' : 'danger'} className={add ? 'bg-emerald-600 hover:bg-emerald-700' : undefined}>Save</Button>
      </>}
    >
      <form id="cashbook-entry" onSubmit={submit} className="space-y-4">
        <div className={clsx('rounded-lg px-3 py-2 text-sm', add ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800')}>
          {add ? 'Puts cash into the drawer' : 'Takes cash out of the drawer'} for {book.branchName} on {longDay(book.date)}.
        </div>
        <Field label="Paid to" required error={errors.paidTo}>
          <Input value={paidTo} onChange={(e) => setPaidTo(e.target.value)} placeholder={add ? 'e.g. Owner' : 'e.g. Al Meera supermarket'} maxLength={120} invalid={!!errors.paidTo} autoFocus />
        </Field>
        <Field label="Reason Payment" required error={errors.reason}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={add ? 'e.g. Change for the drawer' : 'e.g. Cleaning supplies'} maxLength={300} invalid={!!errors.reason} />
        </Field>
        <Field label="Amount" required error={errors.amount}>
          <Input type="number" inputMode="decimal" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" invalid={!!errors.amount} />
        </Field>
        {!add && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Is this an expense?</legend>
            <div className="space-y-2">
              {([[true, 'Yes, an expense', 'Supplies, repairs, rent, salaries. It comes off the net profit.'],
                [false, 'Not an expense', 'Bank deposit, or cash taken by the owner. The net profit stays the same.']] as const).map(([value, label, hint]) => (
                <label key={label} className={clsx('flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5', isExpense === value ? 'border-brand-600 bg-brand-50' : 'border-slate-300 hover:bg-slate-50')}>
                  <input type="radio" name="isExpense" checked={isExpense === value} onChange={() => setIsExpense(value)} className="mt-0.5 h-4 w-4" />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{label}</span>
                    <span className="block text-xs text-slate-600">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
