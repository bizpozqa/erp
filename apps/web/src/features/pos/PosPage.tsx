/**
 * POS Billing: tiles of products, services and packages by category, a cart on the right,
 * a staff picker for services and packages, and checkout with discount and payment type.
 * The server recalculates every price and total; the numbers here are only a preview.
 */
import { POS } from '@biz/shared';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, HandCoins, Star, Minus, Phone, Plus, Printer, Search, Settings, ShoppingCart, Stamp, UserPlus, UserRound, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, EmptyState, ErrorState, Field, Forbidden, Input, Modal, Select, Spinner, Switch, toast } from '../../components/ui';
import { useDebounced } from '../../lib/hooks';
import { api, ApiError } from '../../lib/api';
import { printReceipt } from '../../lib/receipt';
import { DayOpenScreen, useShift } from './Shift';
import { RecentBills, useShiftBills } from './RecentBills';
import { useAuth, useTenantMe } from '../../lib/auth';
import { useOneTapPay } from './oneTapPay';
import { ReadyBadges, StampDots, type StampCardData } from '../loyalty/StampCard';

type Kind = 'product' | 'service' | 'package';
interface Item { id: string; kind: Kind; code: string; name: string; price: string; openPrice: boolean; favorite: boolean; barcode: string | null; category: string | null; stock: number | null; sold10: number }
interface PayType { id: string; name: string; code: string; method: string; requiresReference: boolean }
interface Staff { id: string; fullName: string }
interface Catalog { items: Item[]; paymentTypes: PayType[]; staff: Staff[]; canDiscount: boolean; defaultStaffId: string | null; tipStaffId: string | null }
/** price: the unit price on the bill as typed (only Open price items can change it). */
interface Line { key: number; item: Item; qty: number; staff: Staff | null; price: string }
const unitOf = (l: Line) => { const n = Number(l.price); return l.price.trim() !== '' && Number.isFinite(n) && n >= 0 ? cents(n) : NaN; };
interface Customer { id: string; name: string; mobile: string }
interface Sale {
  id: string; invoiceNo: string; branchName: string; branchAddress?: string | null; branchPhone?: string | null; cashierName: string; createdAt: string; subtotal: string; discountAmount: string; total: string;
  customerName: string | null; customerMobile: string | null;
  paymentTypeName: string; paymentReference: string | null; amountReceived: string | null; changeDue: string | null; tipAmount: string; tipStaffName: string | null;
  payments: { id: string; paymentTypeName: string; amount: string; reference: string | null }[];
  loyalty: { type: string; stampsAfter: number } | null;
  items: { id: string; name: string; code: string; quantity: string; unitPrice: string; lineTotal: string; staffName: string | null }[];
}

const KIND: Record<Kind, { label: string; cls: string }> = {
  product: { label: 'Product', cls: 'bg-brand-50 text-brand-700' },
  service: { label: 'Service', cls: 'bg-violet-50 text-violet-700' },
  package: { label: 'Package', cls: 'bg-orange-50 text-orange-700' },
};
const cents = (n: number) => Math.round(n * 100) / 100;
let nextKey = 1;

export function PosPage() {
  const { can } = useAuth();
  const me = useTenantMe();
  const cur = me.tenant.currency;
  const fmt = (n: number | string) => `${cur} ${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const shift = useShift();
  const q = useQuery({ queryKey: ['pos', 'catalog', me.activeBranchId], queryFn: () => api.get<Catalog>('/api/pos/catalog'), enabled: !!me.activeBranchId });

  const [type, setType] = useState<'all' | Kind>('all');
  const [cat, setCat] = useState('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const [askStaff, setAskStaff] = useState<{ item: Item } | { line: Line } | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const closeDone = useCallback(() => setDone(null), []);
  const shiftId = useShift().data?.shift?.id ?? null;
  useEffect(() => { if (!shiftId) { setCart([]); setCustomer(null); setCartOpen(false); } }, [shiftId]);
  // Phones: the cart opens full screen from the bottom bar.
  const [cartOpen, setCartOpen] = useState(false);
  const [tab, setTab] = useState<'billing' | 'recent'>('billing');
  const bills = useShiftBills();
  // The picked customer's loyalty stamps; card is null when Loyalty Stamps is off at this branch.
  const stamps = useQuery({
    queryKey: ['pos', 'loyalty', me.activeBranchId, customer?.id],
    queryFn: () => api.get<{ card: StampCardData | null }>(`/api/pos/customers/${customer!.id}/loyalty`),
    enabled: !!customer && !!me.activeBranchId,
    staleTime: 0,
  });
  const card = customer ? stamps.data?.card ?? null : null;

  const items = q.data?.items ?? [];
  const byType = useMemo(() => items.filter((i) => type === 'all' || i.kind === type), [items, type]);
  const cats = useMemo(() => {
    const names = [...new Set(byType.map((i) => i.category ?? 'Other'))].sort();
    return ['All', ...names].map((c) => ({ name: c, count: byType.filter((i) => c === 'All' || (i.category ?? 'Other') === c).length }));
  }, [byType]);
  const activeCat = cats.some((c) => c.name === cat) ? cat : 'All';
  const s = search.trim().toLowerCase();
  const shown = byType.filter((i) => (activeCat === 'All' || (i.category ?? 'Other') === activeCat) && (!s || `${i.name} ${i.code} ${i.barcode ?? ''}`.toLowerCase().includes(s)));

  const add = (item: Item, staff: Staff | null) =>
    setCart((c) => {
      // Open price items get a line each, so the cashier can price each one.
      const same = !item.openPrice && c.find((l) => l.item.id === item.id && (l.staff?.id ?? null) === (staff?.id ?? null));
      return same ? c.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l)) : [...c, { key: nextKey++, item, qty: 1, staff, price: Number(item.price).toFixed(2) }];
    });
  // Cashiers do the services they bill: those go to them straight away ("change" on the line picks someone else).
  const myStaff = q.data?.staff.find((st) => st.id === q.data?.defaultStaffId) ?? null;
  const tap = (item: Item) => (item.kind === 'product' ? add(item, null) : myStaff ? add(item, myStaff) : setAskStaff({ item }));
  // How many of each item are already in the cart, so the tiles show what is left.
  const inCart = new Map<string, number>();
  for (const l of cart) inCart.set(l.item.id, (inCart.get(l.item.id) ?? 0) + l.qty);
  const badPrice = cart.some((l) => Number.isNaN(unitOf(l)));
  const subtotal = cents(cart.reduce((sum, l) => sum + (unitOf(l) || 0) * l.qty, 0));
  const count = cart.reduce((n, l) => n + l.qty, 0);

  if (!can(POS.open)) return <Forbidden />;
  if (!me.activeBranchId) return <EmptyState title="Choose a branch" description="Pick the branch you are billing in from the selector at the top." />;
  if (q.isLoading || shift.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;

  // Only users who work in shifts (cashiers) must Day Open; everyone else sells straight away.
  const dayOpen = !shift.data?.required || !!shift.data?.shift;
  const tabs = (
    <div className="-mx-3 -mt-3 mb-3 flex gap-6 border-b border-slate-200 bg-white px-4 sm:-mx-4" role="tablist" aria-label="POS Billing">
      {([['billing', 'Billing'], ['recent', 'Recent bills']] as const).map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (k === 'recent') bills.refetch(); }}
          className={clsx('-mb-px flex items-center gap-1.5 border-b-2 py-2.5 text-sm font-semibold', tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>
          {k === 'billing' && <ShoppingCart className="h-4 w-4" />}
          {label}
          {k === 'recent' && !!bills.data?.count && <span className="rounded-full bg-brand-100 px-1.5 text-[11px] text-brand-700">{bills.data.count}</span>}
        </button>
      ))}
    </div>
  );
  if (tab === 'recent') return <>{!dayOpen && <DayOpenScreen />}{tabs}<RecentBills /></>;
  return (
    <>
    {tabs}
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      {!dayOpen && <DayOpenScreen />}
      <section className={clsx('min-w-0 flex-1 space-y-3', cart.length > 0 && 'pb-24 lg:pb-0')}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full flex-1 sm:w-auto sm:min-w-[14rem] sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, code or scan barcode" className="h-11 pl-9" aria-label="Search items" autoFocus
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const hit = items.find((i) => i.barcode && i.barcode === search.trim()) ?? (shown.length === 1 ? shown[0] : undefined);
                if (hit) { tap(hit); setSearch(''); }
              }} />
          </div>
          <div className="flex w-full overflow-x-auto rounded-lg bg-slate-200 p-0.5 sm:w-auto" role="group" aria-label="Item type">
            {(['all', 'service', 'product', 'package'] as const).map((t) => (
              <button key={t} type="button" onClick={() => { setType(t); setCat('All'); }} aria-pressed={type === t}
                className={clsx('flex-1 whitespace-nowrap rounded-md px-3 py-2 text-sm font-semibold sm:flex-none sm:py-1.5', type === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
                {t === 'all' ? 'All' : `${KIND[t].label}s`}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Categories">
          {cats.map((c) => (
            <button key={c.name} type="button" onClick={() => setCat(c.name)} aria-pressed={activeCat === c.name}
              className={clsx('min-h-[40px] whitespace-nowrap rounded-full border px-4 text-sm font-semibold', activeCat === c.name ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-200')}>
              {c.name} <span className="font-medium opacity-70">{c.count}</span>
            </button>
          ))}
        </div>
        {shown.length ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
            {shown.map((i) => (
              <button key={i.id} type="button" onClick={() => tap(i)} aria-label={`Add ${i.name}`}
                className={clsx('flex min-h-[120px] flex-col gap-1.5 rounded-xl border p-3 text-left transition hover:shadow-md active:scale-[.98]',
                  i.favorite ? 'border-amber-300 bg-amber-50 hover:border-amber-400' : 'border-slate-200 bg-white hover:border-brand-200')}>
                <span className="flex items-center justify-between gap-1">
                  <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', KIND[i.kind].cls)}>{KIND[i.kind].label}</span>
                  {i.favorite && <Star className="h-4 w-4 fill-amber-400 text-amber-500" aria-label="Favorite" />}
                </span>
                <span className="text-sm font-semibold leading-snug text-slate-900">{i.name}</span>
                <span className="text-xs text-slate-500">{i.code}{i.category ? ` · ${i.category}` : ''}</span>
                <span className="mt-auto flex flex-wrap items-center justify-between gap-1.5">
                  <span className="whitespace-nowrap text-[15px] font-bold text-brand-700">{i.openPrice ? <>{Number(i.price) > 0 ? fmt(i.price) : ''}<span className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Open price</span></> : fmt(i.price)}</span>
                  <StockBadge left={i.stock === null ? null : i.stock - (inCart.get(i.id) ?? 0)} />
                </span>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState title={items.length ? 'No items match' : 'Nothing to sell yet'} description={items.length ? 'Try another category or search.' : 'Add products, services and packages in Masters first.'} />
        )}
      </section>

      <aside aria-label="Cart" className={clsx('flex-col bg-white lg:sticky lg:top-[4.25rem] lg:flex lg:h-[calc(100vh-5rem)] lg:w-[370px] lg:shrink-0 lg:rounded-xl lg:border lg:border-slate-200', cartOpen ? 'fixed inset-0 z-40 flex' : 'hidden')}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900"><ShoppingCart className="h-4 w-4" /> Cart <span className="text-sm font-medium text-slate-500">({count} items)</span></h2>
          <span className="flex items-center gap-3">
            {(cart.length > 0 || customer) && <button type="button" onClick={() => { setCart([]); setCustomer(null); }} className="text-sm font-medium text-red-700 hover:underline">Clear</button>}
            <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setCartOpen(false)}>Add more</Button>
          </span>
        </div>
        <CustomerBar customer={customer} card={card} onPick={() => setPickCustomer(true)} onClear={() => setCustomer(null)} />
        <div className="flex-1 overflow-y-auto px-4">
          {!cart.length && <p className="py-12 text-center text-sm text-slate-500">Tap an item to add it to the bill.</p>}
          {cart.map((l) => (
            <div key={l.key} className="flex gap-3 border-b border-slate-100 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">{l.item.name}</p>
                {l.item.openPrice ? (
                  <label className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    Price
                    <Input value={l.price} type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Price of ${l.item.name}`}
                      onChange={(e) => { const price = e.target.value; setCart((c) => c.map((x) => (x.key === l.key ? { ...x, price } : x))); }}
                      onFocus={(e) => e.target.select()}
                      className={clsx('h-8 w-28 px-2 text-sm', Number.isNaN(unitOf(l)) && 'border-red-400')} />
                    each
                  </label>
                ) : (
                  <p className="text-xs text-slate-500">{fmt(l.item.price)} each</p>
                )}
                {l.staff && (
                  <button type="button" onClick={() => setAskStaff({ line: l })} className="mt-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 hover:bg-violet-100">
                    Staff: {l.staff.fullName} (change)
                  </button>
                )}
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className="text-sm font-semibold">{fmt(cents((unitOf(l) || 0) * l.qty))}</span>
                <div className="flex items-center gap-1">
                  <IconBtn label="Less" onClick={() => setCart((c) => c.map((x) => (x === l ? { ...x, qty: x.qty - 1 } : x)).filter((x) => x.qty > 0))}><Minus className="h-3.5 w-3.5" /></IconBtn>
                  <span className="w-6 text-center text-sm">{l.qty}</span>
                  <IconBtn label="More" onClick={() => setCart((c) => c.map((x) => (x === l ? { ...x, qty: x.qty + 1 } : x)))}><Plus className="h-3.5 w-3.5" /></IconBtn>
                  <IconBtn label="Remove" danger onClick={() => setCart((c) => c.filter((x) => x !== l))}><X className="h-3.5 w-3.5" /></IconBtn>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5 border-t border-slate-200 p-4 text-sm">
          <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{fmt(subtotal)}</span></div>
          <div className="flex justify-between text-lg font-bold text-slate-900"><span>Total</span><span>{fmt(subtotal)}</span></div>
          {badPrice ? <p className="text-xs font-medium text-red-700">Enter a price for every open price item.</p> : <p className="text-xs text-slate-500">Discount is added at checkout.</p>}
          <Button className="mt-2 h-12 w-full text-base" disabled={!cart.length || badPrice} onClick={() => { setCartOpen(false); setCheckout(true); }}>Checkout · {fmt(subtotal)}</Button>
        </div>
      </aside>

      {cart.length > 0 && !cartOpen && (
        <button type="button" onClick={() => setCartOpen(true)}
          className="fixed inset-x-3 bottom-3 z-30 flex h-14 items-center justify-between rounded-2xl bg-brand-600 px-4 text-[15px] font-bold text-white shadow-lg shadow-brand-600/30 lg:hidden">
          <span className="flex items-center gap-2.5">
            <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-white px-1.5 text-sm text-brand-700">{count}</span>
            View cart
          </span>
          <span>{fmt(subtotal)} ›</span>
        </button>
      )}
      <StaffModal
        target={askStaff}
        staff={q.data?.staff ?? []}
        onClose={() => setAskStaff(null)}
        onPick={(st) => {
          if (!askStaff) return;
          if ('item' in askStaff) add(askStaff.item, st);
          else setCart((c) => c.map((x) => (x.key === askStaff.line.key ? { ...x, staff: st } : x)));
          setAskStaff(null);
        }}
      />
      {pickCustomer && (
        <CustomerModal onClose={() => setPickCustomer(false)} onPick={(c) => { setCustomer(c); setPickCustomer(false); }} />
      )}
      {checkout && (
        <CheckoutModal
          cart={cart}
          customer={customer}
          card={card}
          subtotal={subtotal}
          catalog={q.data!}
          fmt={fmt}
          onClose={() => setCheckout(false)}
          onDone={(sale) => {
            setCheckout(false);
            setCart([]);
            setCustomer(null);
            setDone(sale);
            q.refetch(); // stock has changed
            bills.refetch();
          }}
        />
      )}
      <SavedNotice sale={done} fmt={fmt} company={me.tenant.name} currency={cur} onClose={closeDone} />
    </div>
    </>
  );
}

/** Stock left in this branch: green, amber when 5 or fewer, red when none. Hidden when not tracked. */
function StockBadge({ left }: { left: number | null }) {
  if (left === null) return null;
  const [text, cls] = left <= 0 ? ['Out of stock', 'bg-red-50 text-red-700'] : left <= 5 ? [`Only ${left} left`, 'bg-amber-50 text-amber-700'] : [`Stock: ${left}`, 'bg-green-50 text-green-700'];
  return <span className={clsx('whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold', cls)}>{text}</span>;
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className={clsx('flex h-8 w-8 items-center justify-center rounded-lg border bg-white', danger ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-slate-300 hover:bg-slate-50')}>
      {children}
    </button>
  );
}

function StaffModal({ target, staff, onClose, onPick }: { target: { item: Item } | { line: Line } | null; staff: Staff[]; onClose: () => void; onPick: (s: Staff) => void }) {
  const [q, setQ] = useState('');
  const item = target ? ('item' in target ? target.item : target.line.item) : null;
  const list = staff.filter((s) => !q || s.fullName.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={!!target} onClose={onClose} title="Choose the staff member" footer={<Button variant="secondary" onClick={onClose}>Cancel</Button>}>
      {item && <p className="-mt-1 mb-3 text-sm text-slate-500">{item.name}</p>}
      {staff.length > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" className="mb-3" aria-label="Search staff" />}
      {!staff.length && <Alert tone="warning">No active staff work in this branch. Assign users to the branch in Users.</Alert>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {list.map((s) => (
          <button key={s.id} type="button" onClick={() => onPick(s)}
            className="flex min-h-[52px] items-center gap-3 rounded-lg border border-slate-200 p-2.5 text-left hover:border-brand-600 hover:bg-brand-50">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">
              {s.fullName.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
            </span>
            <span className="text-sm font-medium text-slate-800">{s.fullName}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** The bill's customer at the top of the cart: walk-in until one is picked or added. */
function CustomerBar({ customer, card, onPick, onClear }: { customer: Customer | null; card: StampCardData | null; onPick: () => void; onClear: () => void }) {
  return (
    <div className="border-b border-slate-200 px-4 py-2.5">
      {customer ? (
        <div className="rounded-lg bg-brand-50 px-3 py-2">
        <div className="flex items-center gap-2.5">
          <UserRound className="h-4 w-4 shrink-0 text-brand-700" />
          <button type="button" onClick={onPick} className="min-w-0 flex-1 text-left" aria-label="Change customer">
            <p className="truncate text-sm font-semibold text-slate-900">{customer.name}</p>
            <p className="text-xs text-slate-600">{customer.mobile}</p>
          </button>
          <IconBtn label="Remove customer" onClick={onClear}><X className="h-3.5 w-3.5" /></IconBtn>
        </div>
        {card && <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-brand-100 pt-2"><StampDots card={card} small /><ReadyBadges card={card} /></div>}
        </div>
      ) : (
        <button type="button" onClick={onPick}
          className="flex h-11 w-full items-center gap-2 rounded-lg border border-dashed border-brand-200 px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">
          <UserPlus className="h-4 w-4" /> Add customer <span className="ml-auto text-xs font-medium text-slate-500">Walk-in</span>
        </button>
      )}
    </div>
  );
}

/**
 * Find a customer by name or mobile number, or add a new one with name and mobile.
 * What was typed in the search fills the new-customer form.
 */
function CustomerModal({ onClose, onPick }: { onClose: () => void; onPick: (c: Customer) => void }) {
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim(), 250);
  const list = useQuery({ queryKey: ['pos', 'customers', term], queryFn: () => api.get<{ items: Customer[] }>(`/api/pos/customers?q=${encodeURIComponent(term)}`) });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const items = list.data?.items ?? [];

  const startAdding = () => {
    const t = q.trim();
    const looksLikeNumber = /^[+\d][\d\s-]*$/.test(t);
    setName(looksLikeNumber ? '' : t);
    setMobile(looksLikeNumber ? t : '');
    setErrors({}); setError('');
    setAdding(true);
  };
  const save = async () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = 'Enter the customer name';
    if (!/^\+?\d{6,15}$/.test(mobile.trim().replace(/(?!^\+)\D/g, ''))) e.mobile = 'Enter a valid mobile number';
    setErrors(e); setError('');
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      onPick(await api.post<Customer>('/api/pos/customers', { name: name.trim(), mobile: mobile.trim() }));
      toast.success('Customer added');
    } catch (err) {
      if (err instanceof ApiError) { setError(err.message); setErrors(err.fields); } else setError('The customer could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  if (adding) {
    return (
      <Modal open onClose={onClose} title="New customer"
        footer={<><Button variant="secondary" onClick={() => setAdding(false)}>Back to search</Button><Button onClick={save} loading={saving}>Save and use</Button></>}>
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); save(); }}>
          <Field label="Name" required error={errors.name}>
            <Input value={name} onChange={(ev) => setName(ev.target.value)} placeholder="Customer name" autoFocus={!name} invalid={!!errors.name} className="h-11" />
          </Field>
          <Field label="Mobile number" required error={errors.mobile}>
            <Input value={mobile} onChange={(ev) => setMobile(ev.target.value)} placeholder="e.g. 5555 1234" type="tel" inputMode="tel" autoFocus={!!name} invalid={!!errors.mobile} className="h-11" />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <button type="submit" className="hidden" />
        </form>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Customer"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button icon={<UserPlus className="h-4 w-4" />} onClick={startAdding}>New customer</Button></>}>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search by name or mobile number" className="h-11 pl-9" aria-label="Search customers" autoFocus
          onKeyDown={(ev) => { if (ev.key === 'Enter' && term === q.trim()) { if (items.length === 1) onPick(items[0]); else if (!items.length && q.trim()) startAdding(); } }} />
      </div>
      {list.isLoading ? <Spinner /> : list.error ? <Alert tone="error">The customers could not be loaded.</Alert> : items.length ? (
        <div className="space-y-1.5">
          {!term && <p className="text-xs font-medium text-slate-500">Recent customers</p>}
          {items.map((c) => (
            <button key={c.id} type="button" onClick={() => onPick(c)}
              className="flex min-h-[52px] w-full items-center gap-3 rounded-lg border border-slate-200 p-2.5 text-left hover:border-brand-600 hover:bg-brand-50">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                {c.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{c.name}</span>
              <span className="flex items-center gap-1 text-sm text-slate-600"><Phone className="h-3.5 w-3.5" />{c.mobile}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="py-6 text-center text-sm text-slate-500">
          <p>{term ? `No customer matches "${term}".` : 'No customers yet.'}</p>
          <Button variant="secondary" className="mt-3" icon={<UserPlus className="h-4 w-4" />} onClick={startAdding}>Add {term ? `"${term}"` : 'a customer'}</Button>
        </div>
      )}
    </Modal>
  );
}

/** Quick tip amounts drawn as banknotes, each in its own colour. */
const TIP_NOTES = [
  { value: 10, tint: '#bbf7d0', ink: '#166534' },
  { value: 20, tint: '#bfdbfe', ink: '#1e3a8a' },
  { value: 30, tint: '#fde68a', ink: '#78350f' },
  { value: 40, tint: '#fecaca', ink: '#7f1d1d' },
  { value: 50, tint: '#ddd6fe', ink: '#4c1d95' },
];

interface PayLine { key: number; typeId: string; amount: string; reference: string }

/** Works out what each payment line pays. A blank amount pays "the rest", so a one-payment bill needs no typing. */
function effectiveAmounts(lines: PayLine[], due: number) {
  const typed = lines.reduce((sum, l) => sum + (l.amount === '' ? 0 : Number(l.amount) || 0), 0);
  let blankUsed = false;
  return lines.map((l) => {
    if (l.amount !== '') return Number(l.amount) || 0;
    if (blankUsed) return 0;
    blankUsed = true;
    return Math.max(0, cents(due - typed));
  });
}

function CheckoutModal({ cart, customer, card, subtotal, catalog, fmt, onClose, onDone }: {
  cart: Line[]; customer: Customer | null; card: StampCardData | null; subtotal: number; catalog: Catalog; fmt: (n: number | string) => string; onClose: () => void; onDone: (s: Sale) => void;
}) {
  const [typedMode, setMode] = useState<'percent' | 'amount'>('percent');
  const [disc, setDisc] = useState('');
  const [tipOn, setTipOn] = useState(false);
  const [tip, setTip] = useState('');
  const [tipNote, setTipNote] = useState(0);
  const [tipStaff, setTipStaff] = useState(catalog.tipStaffId ?? '');
  const firstCash = catalog.paymentTypes.find((p) => p.method === 'cash') ?? catalog.paymentTypes[0];
  const [lines, setLines] = useState<PayLine[]>(firstCash ? [{ key: nextKey++, typeId: firstCash.id, amount: '', reference: '' }] : []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState(false);
  const closeSettings = () => setSettings(false);
  // Quick payment: pick Cash or Card, then Pay takes the whole bill and saves the sale.
  // "Split payment" goes back to the payment lines for this bill only.
  const [oneTap, setOneTap] = useOneTapPay();
  const [split, setSplit] = useState(false);
  const quick = oneTap && !split;
  const [picked, setPicked] = useState<PayType | null>(null);
  const [pickedRef, setPickedRef] = useState('');

  // A loyalty reward takes the place of the typed discount.
  const ready = card?.rewards.filter((r) => r.state === 'ready') ?? [];
  const [rewardAt, setRewardAt] = useState<number | null>(null);
  const reward = ready.find((r) => r.stamps === rewardAt) ?? null;
  const mode = reward ? 'percent' : typedMode;
  const dv = reward ? reward.percent : Number(disc) || 0;
  const discError = mode === 'percent' && dv > 100 ? 'A percentage discount cannot be more than 100%.' : mode === 'amount' && dv > subtotal ? 'The discount cannot be more than the subtotal.' : '';
  const discount = discError ? 0 : cents(mode === 'percent' ? (subtotal * dv) / 100 : dv);
  const total = cents(subtotal - discount);
  const tipAmount = tipOn ? Math.max(0, cents(Number(tip) || 0)) : 0;
  const due = cents(total + tipAmount);
  const eff = effectiveAmounts(lines, due);
  const typeOf = (id: string) => catalog.paymentTypes.find((p) => p.id === id);
  const paid = cents(eff.reduce((a, v) => a + v, 0));
  const nonCash = cents(lines.reduce((a, l, i) => a + (typeOf(l.typeId)?.method === 'cash' ? 0 : eff[i]), 0));
  const remaining = Math.max(0, cents(due - paid));
  const change = Math.max(0, cents(paid - due));
  // Staff on this bill first, then everyone else in the branch.
  const billStaff = [...new Map(cart.filter((l) => l.staff).map((l) => [l.staff!.id, l.staff!])).values()];
  const otherStaff = catalog.staff.filter((s) => !billStaff.some((b) => b.id === s.id));

  const update = (key: number, patch: Partial<PayLine>) => { setError(''); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))); };
  const pickTipNote = (v: number) => { setTipNote(v); setTip(String(v)); };
  const currency = fmt(0).replace(/[\d.,\s]/g, '') || '';

  const complete = async (whole?: PayType) => {
    if (saving) return;
    setError('');
    if (discError) return setError('Fix the discount first.');
    let payments: { paymentTypeId: string; amount: number; reference: string | null }[];
    if (whole || due === 0) {
      if (due > 0 && whole?.requiresReference && !pickedRef.trim()) return setError(`Enter the ${whole.name} reference number.`);
      payments = whole && due > 0 ? [{ paymentTypeId: whole.id, amount: due, reference: (whole.requiresReference && pickedRef.trim()) || null }] : [];
    } else {
      if (!lines.length) return setError('Add at least one payment.');
      const missingRef = lines.find((l) => typeOf(l.typeId)?.requiresReference && !l.reference.trim());
      if (missingRef) return setError(`Enter the ${typeOf(missingRef.typeId)!.name} reference number.`);
      if (remaining > 0) return setError(`${fmt(remaining)} is still to pay.`);
      if (nonCash > due) return setError('Card and other non-cash payments cannot be more than the bill. Only cash can give change.');
      payments = lines.map((l, i) => ({ paymentTypeId: l.typeId, amount: eff[i], reference: l.reference.trim() || null })).filter((p) => p.amount > 0);
      if (!payments.length) return setError('Add at least one payment.');
    }
    setSaving(true);
    try {
      const sale = await api.post<Sale>('/api/pos/sales', {
        customerId: customer?.id ?? null,
        items: cart.map((l) => ({ itemId: l.item.id, quantity: l.qty, staffUserId: l.staff?.id ?? null, ...(l.item.openPrice ? { unitPrice: unitOf(l) } : {}) })),
        loyaltyReward: reward?.stamps ?? null,
        discount: !reward && dv > 0 ? { type: mode, value: dv } : null,
        tip: tipAmount > 0 ? { amount: tipAmount, staffUserId: tipStaff || null } : null,
        payments,
      });
      onDone(sale);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The sale could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const tapPayment = (p: PayType) => {
    setError('');
    if (!quick) return setLines((ls) => [...ls, { key: nextKey++, typeId: p.id, amount: '', reference: '' }]);
    if (p.id !== picked?.id) setPickedRef('');
    setPicked(p);
  };

  return (
    // While the settings pop-up is open, Escape closes only that one.
    <Modal open onClose={settings ? closeSettings : onClose} title="Checkout"
      footer={<><Button variant="secondary" onClick={onClose} className={quick && due > 0 ? 'h-12' : undefined}>Back</Button>{quick && due > 0
        ? <Button onClick={() => picked && complete(picked)} disabled={!picked} loading={saving} className="h-12 flex-1 bg-green-600 text-base hover:bg-green-700 disabled:!bg-green-300">Pay · {fmt(due)}</Button>
        : <Button onClick={() => complete()} loading={saving} className="bg-green-600 hover:bg-green-700">Complete sale · {fmt(due)}</Button>}</>}>
      <div className="space-y-5 text-sm">
        <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-slate-600">
          <UserRound className="h-4 w-4 shrink-0" />
          {customer ? <span><b className="text-slate-900">{customer.name}</b> · {customer.mobile}</span> : <span>Walk-in customer</span>}
        </p>
        <button type="button" onClick={() => setSettings(true)} aria-label="Checkout settings" title="Checkout settings"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-yellow-400 text-yellow-950 shadow-sm hover:bg-yellow-500">
          <Settings className="h-5 w-5" />
        </button>
        </div>
        {ready.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="flex items-center gap-2 font-semibold text-emerald-800"><Stamp className="h-[18px] w-[18px]" /> Loyalty reward</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ready.map((r) => {
                const on = reward?.stamps === r.stamps;
                return (
                  <button key={r.stamps} type="button" aria-pressed={on} onClick={() => { setError(''); setRewardAt(on ? null : r.stamps); }}
                    className={clsx('flex min-h-[48px] items-center justify-center gap-2 rounded-lg border px-3 font-bold', on ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100')}>
                    {on && <CheckCircle2 className="h-4 w-4" />}{`${r.percent}% off (${r.stamps} stamps)`}
                  </button>
                );
              })}
            </div>
            {reward && <p className="text-xs text-emerald-800">The reward is this bill's discount. Tap it again to take it off.</p>}
          </div>
        )}
        {catalog.canDiscount && !reward && (
          <div>
            <p className="mb-2 font-semibold text-slate-800">Discount</p>
            <div className="flex items-center gap-2">
              <div className="flex rounded-lg bg-slate-200 p-0.5" role="group" aria-label="Discount type">
                {(['percent', 'amount'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
                    className={clsx('rounded-md px-4 py-2 text-sm font-semibold', mode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
                    {m === 'percent' ? '%' : 'Amount'}
                  </button>
                ))}
              </div>
              <Input type="number" min="0" step="0.01" inputMode="decimal" value={disc} onChange={(e) => setDisc(e.target.value)} placeholder={mode === 'percent' ? 'e.g. 10 (%)' : 'e.g. 50'} className="h-11" aria-label="Discount value" invalid={!!discError} />
            </div>
            {discError && <p className="mt-1 text-xs text-red-700">{discError}</p>}
          </div>
        )}

        {!tipOn ? (
          <button type="button" onClick={() => setTipOn(true)}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-dashed border-amber-400 bg-amber-50 px-3.5 font-semibold text-amber-700 hover:bg-amber-100">
            <HandCoins className="h-[18px] w-[18px]" /> Add tip
          </button>
        ) : (
          <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-semibold text-amber-700"><HandCoins className="h-[18px] w-[18px]" /> Tip</span>
              <button type="button" onClick={() => { setTipOn(false); setTip(''); setTipNote(0); setTipStaff(catalog.tipStaffId ?? ''); }} className="text-sm font-medium text-red-700 hover:underline">Remove tip</button>
            </div>
            <div className="grid grid-cols-5 gap-2" role="group" aria-label="Quick tip amounts">
              {TIP_NOTES.map((n) => (
                <button key={n.value} type="button" onClick={() => pickTipNote(n.value)} aria-pressed={tipNote === n.value} aria-label={`Tip ${currency} ${n.value}`}
                  style={{ color: n.ink, background: `linear-gradient(135deg, ${n.tint}, #fff 55%, ${n.tint})`, borderColor: `${n.ink}55`,
                    boxShadow: `inset 0 0 0 3px #fff, inset 0 0 0 4px ${n.ink}33${tipNote === n.value ? `, 0 0 0 3px ${n.ink}` : ''}` }}
                  className={clsx('relative flex h-[52px] items-center justify-center rounded-md border transition', tipNote === n.value && '-translate-y-px')}>
                  <span className="absolute left-1.5 top-0.5 text-[8px] font-bold tracking-wide opacity-80">{currency}</span>
                  <span className="absolute bottom-0.5 right-1.5 text-[8px] font-bold opacity-80">{n.value}</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/60 text-[15px] font-extrabold">{n.value}</span>
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <label className="flex-1 text-xs font-medium text-slate-700">Tip amount
                <Input type="number" min="0" step="0.01" inputMode="decimal" value={tip} onChange={(e) => { setTip(e.target.value); setTipNote(0); }} placeholder="0.00" className="mt-1" />
              </label>
              <label className="flex-1 text-xs font-medium text-slate-700">Tip goes to
                <Select value={tipStaff} onChange={(e) => setTipStaff(e.target.value)} className="mt-1">
                  <option value="">Shared (all staff)</option>
                  {billStaff.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                  {otherStaff.length > 0 && billStaff.length > 0 && <option disabled>──────────</option>}
                  {otherStaff.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                </Select>
              </label>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold text-slate-800">Payment</p>
            {oneTap && due > 0 && (
              <button type="button" disabled={saving} onClick={() => { setError(''); setSplit(!split); }} className="text-sm font-semibold text-brand-700 hover:underline">
                {split ? 'Back to quick payment' : 'Split payment'}
              </button>
            )}
          </div>
          <p className="mb-2 text-xs text-slate-500">{quick ? 'Select a payment type, then tap Pay.' : 'Tap a payment type to add it. Use more than one to split the bill; an empty amount pays the rest.'}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {catalog.paymentTypes.map((p) => (
              <button key={p.id} type="button" disabled={saving} onClick={() => tapPayment(p)} aria-pressed={quick ? picked?.id === p.id : undefined}
                className={clsx('flex min-h-[52px] items-center justify-center gap-1.5 rounded-lg border text-[15px] font-bold disabled:opacity-60',
                  quick && picked?.id === p.id ? 'border-brand-600 bg-brand-50 text-brand-700 ring-2 ring-brand-600' : 'border-slate-300 bg-white text-slate-700 hover:border-brand-600 hover:bg-brand-50')}>
                {quick && picked?.id === p.id && <CheckCircle2 className="h-[18px] w-[18px]" />}
                <span>{!quick && '+ '}{p.name}</span>
              </button>
            ))}
          </div>
          {!catalog.paymentTypes.length && <Alert tone="warning">No payment types yet. Add them in Masters › Payment Types.</Alert>}
          {quick && picked?.requiresReference && (
            <Input value={pickedRef} onChange={(e) => { setError(''); setPickedRef(e.target.value); }} className="mt-2.5 h-11" autoFocus
              placeholder={`${picked.name} reference number (required)`} aria-label={`${picked.name} reference number`} />
          )}
          <div className="mt-2.5 space-y-2">
            {!quick && lines.map((l, i) => {
              const pt = typeOf(l.typeId);
              return (
                <div key={l.key} className="space-y-2 rounded-lg border border-slate-200 p-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-20 shrink-0 font-bold text-slate-800">{pt?.name}</span>
                    <Input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`${pt?.name} amount`} value={l.amount}
                      onChange={(e) => update(l.key, { amount: e.target.value })} placeholder={`${eff[i].toFixed(2)} (the rest)`} className="h-11" />
                    <IconBtn label={`Remove ${pt?.name} payment`} danger onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><X className="h-3.5 w-3.5" /></IconBtn>
                  </div>
                  {pt?.requiresReference && (
                    <Input value={l.reference} onChange={(e) => update(l.key, { reference: e.target.value })} placeholder={`${pt.name} reference number (required)`} aria-label={`${pt.name} reference number`} />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-1 rounded-lg bg-slate-50 p-3">
          <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{fmt(subtotal)}</span></div>
          <div className="flex justify-between text-slate-600"><span>Discount{discount > 0 && mode === 'percent' ? ` (${dv}%)` : ''}</span><span>− {fmt(discount)}</span></div>
          {tipAmount > 0 && <div className="flex justify-between text-amber-700"><span>Tip{tipStaff ? ` (${catalog.staff.find((s) => s.id === tipStaff)?.fullName})` : ''}</span><span>+ {fmt(tipAmount)}</span></div>}
          <div className="flex justify-between text-lg font-bold text-slate-900"><span>To pay</span><span>{fmt(due)}</span></div>
          {!quick && <div className="flex justify-between text-slate-600"><span>Paid</span><span>{fmt(paid)}</span></div>}
          {quick ? null : remaining > 0
            ? <div className="flex justify-between font-bold text-red-700"><span>Still to pay</span><span>{fmt(remaining)}</span></div>
            : <div className="flex justify-between font-bold text-green-700"><span>Change to give</span><span>{fmt(change)}</span></div>}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      <Modal open={settings} onClose={closeSettings} title="Checkout settings" footer={<Button onClick={closeSettings}>Done</Button>}>
        <div className="flex items-start justify-between gap-4 text-sm">
          <div>
            <p className="font-semibold text-slate-900">Select Cash / Card, then Pay</p>
            <p className="mt-1 text-slate-500">Pay takes the full amount and saves the sale. No amounts to type.</p>
          </div>
          <Switch label="Select Cash / Card, then Pay" checked={oneTap} onChange={(on) => { setOneTap(on); setSplit(false); setError(''); }} />
        </div>
        <p className="mt-4 text-xs text-slate-500">This setting is saved on this device only.</p>
      </Modal>
    </Modal>
  );
}

/**
 * After a sale the till is ready for the next customer at once; this notification at the
 * bottom confirms the invoice (and the change to give) and offers to print. It hides itself.
 */
function SavedNotice({ sale, fmt, company, currency, onClose }: { sale: Sale | null; fmt: (n: number | string) => string; company: string; currency: string; onClose: () => void }) {
  useEffect(() => {
    if (!sale) return;
    const t = setTimeout(onClose, 8000);
    return () => clearTimeout(t);
  }, [sale, onClose]);
  if (!sale) return null;
  const change = Number(sale.changeDue);
  return (
    <div role="status" aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[60] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl bg-green-900 px-3.5 py-3 text-white shadow-2xl">
      <CheckCircle2 className="h-7 w-7 shrink-0 text-green-400" />
      <div className="min-w-0 flex-1 text-sm leading-snug">
        <p className="font-bold">Invoice {sale.invoiceNo} saved</p>
        <p className="truncate text-[13px] text-white/85">
          {fmt(sale.total)} · {sale.payments.map((p) => p.paymentTypeName).join(' + ') || 'No payment'}
          {change > 0 && <> · <span className="font-semibold text-green-300">Change {fmt(change)}</span></>}
        </p>
        {sale.loyalty && <p className="text-[13px] font-semibold text-green-300">{sale.loyalty.type === 'reward' ? 'Loyalty reward used' : `Stamp added: ${sale.loyalty.stampsAfter} now`}</p>}
      </div>
      <button type="button" onClick={() => printReceipt(sale, company, currency)}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/40 px-3 text-[13px] font-semibold hover:bg-white/10">
        <Printer className="h-4 w-4" /> Print
      </button>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="shrink-0 rounded-lg p-1 text-white/80 hover:bg-white/10"><X className="h-4 w-4" /></button>
    </div>
  );
}
