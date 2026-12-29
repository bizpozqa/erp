/**
 * Loyalty Stamps: every customer from the till with their stamp card and history, and the
 * settings that say how many stamps give which discount.
 */
import { LOYALTY, type LoyaltyReward } from '@biz/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Spinner, Tabs, Toolbar, toast } from '../../components/ui';
import { api, ApiError, type Page } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { useListState } from '../../lib/hooks';
import { currentLocale } from '../../lib/i18n';
import { ReadyBadges, StampDots, type StampCardData } from './StampCard';

interface CustomerRow { id: string; name: string; mobile: string; updatedAt: string | null; card: StampCardData }
interface Entry { id: string; type: 'earn' | 'reward' | 'adjust'; change: number; stampsAfter: number; rewardPercent: string | null; reason: string | null; by: string | null; createdAt: string; invoiceNo: string | null; discountAmount: string | null }
interface CustomerDetail extends Omit<CustomerRow, 'updatedAt'> { history: Entry[] }

const when = (d: string) => new Date(d).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' });

export function LoyaltyPage({ tab }: { tab: 'customers' | 'settings' }) {
  return (
    <div>
      <PageHeader title="Loyalty Stamps" description="Customers get one stamp for every bill. Enough stamps open a discount at checkout." />
      <Tabs tabs={[{ to: '/apps/loyalty', label: 'Customers', end: true }, { to: '/apps/loyalty/settings', label: 'Settings' }]} />
      {tab === 'customers' ? <CustomersTab /> : <SettingsTab />}
    </div>
  );
}

function CustomersTab() {
  const list = useListState();
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['loyalty', 'customers', list.page, list.debouncedSearch],
    queryFn: () => api.get<Page<CustomerRow>>('/api/loyalty/customers', { page: list.page, pageSize: 20, search: list.debouncedSearch }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card padded={false}>
      <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search by name or mobile number" />
      <DataTable
        rows={q.data?.items}
        rowKey={(r) => r.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={q.refetch}
        onRowClick={(r) => setOpen(r.id)}
        empty={<EmptyState title="No customers yet" description="Customers added on POS Billing show here by themselves." />}
        columns={[
          { key: 'name', header: 'Customer', cell: (r) => <div translate="no"><p className="font-medium text-slate-900">{r.name}</p><p className="text-xs text-slate-500">{r.mobile}</p></div> },
          { key: 'stamps', header: 'Stamps', cell: (r) => <StampDots card={r.card} small /> },
          { key: 'reward', header: 'Reward', cell: (r) => <div className="flex flex-wrap gap-1"><ReadyBadges card={r.card} /></div> },
          { key: 'updated', header: 'Last change', hideOnMobile: true, cell: (r) => <span className="whitespace-nowrap text-slate-500">{r.updatedAt ? when(r.updatedAt) : '—'}</span> },
        ]}
      />
      {q.data && <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      {open && <CustomerModal id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

const TYPE = { earn: ['Stamp earned', 'blue'], reward: ['Reward used', 'green'], adjust: ['Corrected', 'amber'] } as const;

function CustomerModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const me = useTenantMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['loyalty', 'customer', id], queryFn: () => api.get<CustomerDetail>(`/api/loyalty/customers/${id}`) });
  const c = q.data;
  const [count, setCount] = useState('1');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const adjust = async (sign: 1 | -1) => {
    const n = Number(count);
    const e: Record<string, string> = {};
    if (!Number.isInteger(n) || n < 1 || n > 100) e.change = 'Enter how many stamps';
    if (reason.trim().length < 2) e.reason = 'Enter the reason';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const data = await api.post<CustomerDetail>(`/api/loyalty/customers/${id}/adjust`, { change: sign * n, reason: reason.trim() });
      qc.setQueryData(['loyalty', 'customer', id], data);
      qc.invalidateQueries({ queryKey: ['loyalty', 'customers'] });
      setCount('1'); setReason('');
      toast.success('Stamps updated');
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      toast.error(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={c ? `${c.name} · ${c.mobile}` : 'Customer'} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : c && (
        <div className="space-y-5">
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <StampDots card={c.card} />
            <div className="flex flex-wrap gap-1"><ReadyBadges card={c.card} /></div>
          </div>
          {can(LOYALTY.manage) && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-800">Correct the stamps</p>
              <div className="flex items-start gap-2">
                <Field label="Stamps" error={errors.change} className="w-24">
                  <Input type="number" min="1" max="100" step="1" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} invalid={!!errors.change} />
                </Field>
                <Field label="Reason" error={errors.reason} className="flex-1">
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Moved from paper card" maxLength={300} invalid={!!errors.reason} />
                </Field>
              </div>
              <div className="flex gap-2">
                <Button size="sm" icon={<Plus className="h-4 w-4" />} loading={saving} onClick={() => adjust(1)}>Add stamps</Button>
                <Button size="sm" variant="secondary" icon={<Minus className="h-4 w-4" />} disabled={saving} onClick={() => adjust(-1)}>Take away</Button>
              </div>
            </div>
          )}
          <div>
            <p className="mb-2 text-sm font-semibold text-slate-800">History</p>
            {c.history.length ? (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                {c.history.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={TYPE[h.type][1]}>{TYPE[h.type][0]}</Badge>
                        {h.invoiceNo && <span className="font-medium text-slate-700">{h.invoiceNo}</span>}
                        {h.rewardPercent && <span className="text-emerald-700" translate="no">{Number(h.rewardPercent)}% (− {me.tenant.currency} {h.discountAmount})</span>}
                        {h.reason && <span className="text-slate-600" translate="no">{h.reason}</span>}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500" translate="no">{when(h.createdAt)}{h.by ? ` · ${h.by}` : ''}</p>
                    </div>
                    <span className="whitespace-nowrap text-end font-semibold tabular-nums text-slate-900" dir="ltr">{h.change > 0 ? `+${h.change}` : h.change < 0 ? `−${-h.change}` : '0'} → {h.stampsAfter}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">No stamps yet.</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}

interface RewardLine { stamps: string; percent: string }

function SettingsTab() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['loyalty', 'settings'], queryFn: () => api.get<{ rewards: LoyaltyReward[] }>('/api/loyalty/settings') });
  const [lines, setLines] = useState<RewardLine[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (q.data) setLines(q.data.rewards.map((r) => ({ stamps: String(r.stamps), percent: String(r.percent) }))); }, [q.data]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const edit = can(LOYALTY.manage);
  const set = (i: number, patch: Partial<RewardLine>) => { setError(''); setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l))); };

  const save = async () => {
    const rewards = lines.map((l) => ({ stamps: Number(l.stamps), percent: Number(l.percent) }));
    if (rewards.some((r) => !Number.isInteger(r.stamps) || r.stamps < 1 || r.stamps > 100)) return setError('Stamps must be a whole number from 1 to 100.');
    if (rewards.some((r) => !(r.percent >= 1 && r.percent <= 100))) return setError('The discount must be from 1% to 100%.');
    if (new Set(rewards.map((r) => r.stamps)).size !== rewards.length) return setError('Each reward needs a different number of stamps.');
    setSaving(true);
    try {
      qc.setQueryData(['loyalty', 'settings'], await api.put('/api/loyalty/settings', { rewards }));
      qc.invalidateQueries({ queryKey: ['loyalty', 'customers'] });
      toast.success('Loyalty settings saved');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Stamp rewards" className="max-w-2xl">
      <div className="space-y-3">
        {lines.map((l, i) => (
          <div key={i} className="flex items-center gap-2 text-sm font-medium text-slate-700 sm:gap-3">
            <Input type="number" min="1" max="100" step="1" inputMode="numeric" className="w-20 text-center" value={l.stamps} disabled={!edit} onChange={(e) => set(i, { stamps: e.target.value })} aria-label="Stamps needed" />
            <span>stamps</span>
            <span className="text-slate-400">=</span>
            <Input type="number" min="1" max="100" step="1" inputMode="decimal" className="w-20 text-center" value={l.percent} disabled={!edit} onChange={(e) => set(i, { percent: e.target.value })} aria-label="Discount percent" />
            <span>% discount</span>
            {edit && lines.length > 1 && (
              <button type="button" aria-label="Remove reward" onClick={() => { setError(''); setLines((ls) => ls.filter((_, n) => n !== i)); }} className="ms-auto rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
            )}
          </div>
        ))}
        {edit && lines.length < 6 && <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((ls) => [...ls, { stamps: '', percent: '' }])}>Add reward</Button>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <ul className="list-disc space-y-1 border-t border-slate-100 ps-5 pt-4 text-sm text-slate-500">
          <li>A customer gets one stamp for every completed bill they are picked on.</li>
          <li>Each reward can be used once per card. A bill that uses a reward gets no stamp.</li>
          <li>Using the highest reward starts a new card. Extra stamps carry over.</li>
        </ul>
        {edit && <div className="flex justify-end"><Button onClick={save} loading={saving}>Save changes</Button></div>}
      </div>
    </Card>
  );
}
