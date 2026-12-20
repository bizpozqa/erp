/** What differs between the Products, Services and Packages tabs. */
import { P, type CatalogKind } from '@biz/shared';
import type { SheetColumn } from '../../lib/excel';

export interface CatalogRow {
  id: string;
  code: string;
  name: string;
  categoryId: string | null;
  /** Category name. */
  category: string | null;
  description: string | null;
  unit: string | null;
  price: string;
  cost: string | null;
  taxRate: string;
  barcode: string | null;
  durationMinutes: number | null;
  validityDays: number | null;
  /** Services: staff commission, 'percent' or a fixed 'amount' per service. */
  commissionType: 'percent' | 'amount' | null;
  commissionValue: string | null;
  /** Services: the cashier may change the unit price on the bill. */
  openPrice: boolean;
  /** Services: favorites come first on POS Billing and in the list. */
  favorite: boolean;
  status: string;
  /** Products: stock in the current branch; null = not tracked. */
  stock?: number | null;
  componentsText?: string;
  components?: { code: string; name: string; quantity: string }[];
}

export type FieldKey = 'code' | 'name' | 'categoryId' | 'unit' | 'price' | 'cost' | 'taxRate' | 'barcode' | 'durationMinutes' | 'validityDays' | 'commission' | 'openPrice' | 'favorite' | 'components' | 'description' | 'status' | 'stock';

export interface CatalogConfig {
  kind: CatalogKind;
  endpoint: string;
  title: string;
  singular: string;
  codeLabel: string;
  perms: Record<'view' | 'create' | 'edit' | 'delete' | 'export', string>;
  searchHint: string;
  /** Form fields, in order. */
  fields: FieldKey[];
  sheet: SheetColumn[];
  examples: Record<string, unknown>[];
}

const common = (codeTitle: string): Record<string, SheetColumn> => ({
  code: { key: 'code', title: codeTitle, required: true, width: 14 },
  name: { key: 'name', title: 'Name', required: true, width: 30 },
  category: { key: 'category', title: 'Category', width: 18 },
  price: { key: 'price', title: 'Price', required: true, width: 12 },
  cost: { key: 'cost', title: 'Cost', width: 12 },
  taxRate: { key: 'taxRate', title: 'Tax %', width: 8 },
  description: { key: 'description', title: 'Description', width: 40 },
  status: { key: 'status', title: 'Status', width: 10 },
});

const pc = common('SKU');
const sc = common('Code');
const kc = common('Code');

export const CATALOG: Record<CatalogKind, CatalogConfig> = {
  product: {
    kind: 'product',
    endpoint: '/api/products',
    title: 'Products',
    singular: 'product',
    codeLabel: 'SKU',
    perms: P.products,
    searchHint: 'Search SKU, name, category or barcode',
    fields: ['code', 'name', 'categoryId', 'unit', 'price', 'cost', 'taxRate', 'barcode', 'stock', 'status', 'description'],
    sheet: [pc.code, pc.name, pc.category, { key: 'unit', title: 'Unit', width: 8 }, pc.price, pc.cost, pc.taxRate, { key: 'barcode', title: 'Barcode', width: 16 }, { key: 'stock', title: 'Stock', width: 10 }, pc.description, pc.status],
    examples: [
      { code: 'BP01', name: 'POS terminal 15"', category: 'Hardware', unit: 'pcs', price: 2450, cost: 1900, taxRate: 0, barcode: '6291234567890', stock: 12, status: 'Active' },
      { code: 'BP02', name: 'Thermal receipt printer', category: 'Hardware', unit: 'pcs', price: 650, stock: 4, status: 'Active' },
    ],
  },
  service: {
    kind: 'service',
    endpoint: '/api/services',
    title: 'Services',
    singular: 'service',
    codeLabel: 'Code',
    perms: P.services,
    searchHint: 'Search code, name or category',
    fields: ['code', 'name', 'categoryId', 'durationMinutes', 'price', 'cost', 'commission', 'taxRate', 'openPrice', 'status', 'favorite', 'description'],
    sheet: [
      sc.code, sc.name, sc.category, { key: 'durationMinutes', title: 'Duration (minutes)', width: 12 }, sc.price, sc.cost,
      { key: 'commissionType', title: 'Commission type', width: 14, hint: 'Percent or Value' }, { key: 'commissionValue', title: 'Commission', width: 12 },
      sc.taxRate, { key: 'openPrice', title: 'Open price', width: 11, hint: 'Yes or No' }, { key: 'favorite', title: 'Favorite', width: 10, hint: 'Yes or No' }, sc.description, sc.status,
    ],
    examples: [
      { code: 'SV01', name: 'On-site installation', category: 'Installation', durationMinutes: 120, price: 250, commissionType: 'Percent', commissionValue: 10, status: 'Active' },
      { code: 'SV02', name: 'Staff training', category: 'Training', durationMinutes: 90, price: 200, commissionType: 'Value', commissionValue: 20, openPrice: 'No', status: 'Active' },
      { code: 'CUSTOM', name: 'Custom service', price: 0, openPrice: 'Yes', status: 'Active' },
    ],
  },
  package: {
    kind: 'package',
    endpoint: '/api/packages',
    title: 'Packages',
    singular: 'package',
    codeLabel: 'Code',
    perms: P.packages,
    searchHint: 'Search code, name or description',
    fields: ['code', 'name', 'categoryId', 'validityDays', 'price', 'cost', 'taxRate', 'status', 'components', 'description'],
    sheet: [kc.code, kc.name, kc.category, { key: 'components', title: 'Includes', width: 34 }, { key: 'validityDays', title: 'Validity (days)', width: 12 }, kc.price, kc.cost, kc.taxRate, kc.description, kc.status],
    examples: [
      { code: 'PK01', name: 'Starter POS bundle', category: 'Bundles', components: 'BP01:1; BP02:1; SV01:1', validityDays: 365, price: 3100, status: 'Active' },
    ],
  },
};
