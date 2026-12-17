import { parseComponents } from '@biz/shared';
import { Star } from 'lucide-react';
import { useEffect } from 'react';
import clsx from 'clsx';
import { Button, Field, Input, Modal, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import type { CatalogConfig, CatalogRow, FieldKey } from './catalogConfig';

const empty = { code: '', name: '', categoryId: '', unit: '', price: '', cost: '', taxRate: '', barcode: '', durationMinutes: '', validityDays: '', commissionType: 'percent', commissionValue: '', openPrice: 'inactive', favorite: 'no', components: '', description: '', status: 'active', stock: '' };
type Values = typeof empty;

export function CatalogFormModal({ open, onClose, onSaved, item, config, categories, branchName, currency }: {
  currency?: string;
  /** The branch selected at the top; product stock is kept per branch. */
  branchName?: string | null;
  open: boolean; onClose: () => void; onSaved: () => void; item?: CatalogRow | null; config: CatalogConfig;
  /** Categories offered for this kind (from Masters > Categories). */
  categories: { id: string; name: string; status: string }[];
}) {
  const f = useForm<Values>(empty);
  useEffect(() => {
    if (!open) return;
    if (!item) return f.setValues(empty);
    const v = { ...empty };
    for (const k of Object.keys(empty) as (keyof Values)[]) {
      const raw = k === 'components' ? item.componentsText : (item as any)[k];
      v[k] = raw === null || raw === undefined ? '' : String(raw);
    }
    v.openPrice = item.openPrice ? 'active' : 'inactive';
    v.favorite = item.favorite ? 'yes' : 'no';
    if (!v.commissionType) v.commissionType = 'percent';
    f.setValues(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);

  const save = f.submit(async (v) => {
    const body = { ...v, components: config.kind === 'package' ? parseComponents(v.components) : [] };
    if (item) await api.put(`${config.endpoint}/${item.id}`, body);
    else await api.post(config.endpoint, body);
    onSaved();
    onClose();
  }, item ? `${cap(config.singular)} saved` : `${cap(config.singular)} created`);

  const field = (k: FieldKey) => {
    switch (k) {
      case 'code':
        return <Field key={k} label={config.codeLabel} required error={f.errors.code} help="Short unique code, e.g. BP01"><Input {...f.bind('code')} autoFocus /></Field>;
      case 'name':
        return <Field key={k} label="Name" required error={f.errors.name}><Input {...f.bind('name')} /></Field>;
      case 'categoryId': {
        // Inactive categories are offered only to items that already use them.
        const options = categories.filter((c) => c.status === 'active' || c.id === f.values.categoryId);
        return (
          <Field key={k} label="Category" error={f.errors.categoryId} help={categories.length ? undefined : 'No categories yet: add them in the Categories tab.'}>
            <Select {...f.bind('categoryId')}>
              <option value="">No category</option>
              {options.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status !== 'active' ? ' (inactive)' : ''}</option>)}
            </Select>
          </Field>
        );
      }
      case 'unit':
        return <Field key={k} label="Unit" error={f.errors.unit} help="e.g. pcs, box, kg"><Input {...f.bind('unit')} /></Field>;
      case 'price':
        return <Field key={k} label={config.kind === 'package' ? 'Package price' : 'Selling price'} required error={f.errors.price}><Input {...f.bind('price')} type="number" min="0" step="0.01" inputMode="decimal" /></Field>;
      case 'cost':
        return <Field key={k} label="Cost price" error={f.errors.cost}><Input {...f.bind('cost')} type="number" min="0" step="0.01" inputMode="decimal" /></Field>;
      case 'taxRate':
        return <Field key={k} label="Tax %" error={f.errors.taxRate}><Input {...f.bind('taxRate')} type="number" min="0" max="100" step="0.01" placeholder="0" /></Field>;
      case 'stock':
        return (
          <Field key={k} label={`Stock in ${branchName ?? 'this branch'}`} error={f.errors.stock} help="Goes down with each POS sale. Leave empty if you don't track stock for this product.">
            <Input {...f.bind('stock')} type="number" step="any" inputMode="decimal" placeholder="Not tracked" />
          </Field>
        );
      case 'barcode':
        return <Field key={k} label="Barcode" error={f.errors.barcode}><Input {...f.bind('barcode')} /></Field>;
      case 'durationMinutes':
        return <Field key={k} label="Duration (minutes)" error={f.errors.durationMinutes}><Input {...f.bind('durationMinutes')} type="number" min="0" step="1" /></Field>;
      case 'commission': {
        const pct = f.values.commissionType !== 'amount';
        return (
          <Field key={k} label="Staff commission" error={f.errors.commissionValue ?? f.errors.commissionType}
            help={pct ? 'Percent of the service value after discount, for the staff chosen on the bill' : `Fixed value per service${currency ? ` (${currency})` : ''}, for the staff chosen on the bill`}>
            <div className="flex gap-2">
              <Select {...f.bind('commissionType')} className="w-28 shrink-0" aria-label="Commission type">
                <option value="percent">%</option>
                <option value="amount">Value</option>
              </Select>
              <Input {...f.bind('commissionValue')} type="number" min="0" max={pct ? '100' : undefined} step="0.01" inputMode="decimal" placeholder="No commission" aria-label="Commission" />
            </div>
          </Field>
        );
      }
      case 'openPrice':
        return (
          <Field key={k} label="Open price" error={f.errors.openPrice}
            help={f.values.openPrice === 'active' ? 'The cashier can change the unit price on POS Billing.' : 'Sold at the selling price; the cashier cannot change it.'}>
            <Select {...f.bind('openPrice')}><option value="inactive">Inactive</option><option value="active">Active</option></Select>
          </Field>
        );
      case 'favorite': {
        const on = f.values.favorite === 'yes';
        return (
          <Field key={k} label="Favorite" help={on ? 'Shown first on POS Billing, in its own colour.' : 'Mark it to show it first on POS Billing.'}>
            <button type="button" aria-pressed={on} onClick={() => f.set('favorite', on ? 'no' : 'yes')}
              className={clsx('flex h-10 w-full items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition',
                on ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>
              <Star className={clsx('h-4 w-4', on ? 'fill-amber-400 text-amber-500' : 'text-slate-400')} />
              {on ? 'Favorite' : 'Add to favorites'}
            </button>
          </Field>
        );
      }
      case 'validityDays':
        return <Field key={k} label="Validity (days)" error={f.errors.validityDays}><Input {...f.bind('validityDays')} type="number" min="0" step="1" /></Field>;
      case 'components':
        return (
          <Field key={k} label="Includes" error={f.errors.components} className="sm:col-span-2" help="Product or service codes with quantities, separated by ; e.g. BP01:1; SV01:2">
            <Input {...f.bind('components')} placeholder="BP01:1; SV01:1" />
          </Field>
        );
      case 'description':
        return <Field key={k} label="Description" error={f.errors.description} className="sm:col-span-2"><Textarea {...f.bind('description')} /></Field>;
      case 'status':
        return (
          <Field key={k} label="Status" error={f.errors.status}>
            <Select {...f.bind('status')}><option value="active">Active</option><option value="inactive">Inactive</option></Select>
          </Field>
        );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? `Edit ${config.singular}` : `New ${config.singular}`}
      size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}
    >
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {config.fields.map(field)}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
