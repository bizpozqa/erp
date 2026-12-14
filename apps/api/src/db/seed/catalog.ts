/**
 * Demo services, products and packages for the demo company (ACME), so the POS screen has
 * something to sell. Runs at start-up when SEED_DEMO=true. It only adds what is missing:
 * a category or item whose name/code already exists (even if deleted) is left alone, so
 * running it again never duplicates anything or brings back what someone deleted.
 */
import { and, eq, sql } from 'drizzle-orm';
import { schema, withSystem } from '../../core/db';

const { tenants, branches, categories, catalogItems, packageItems, itemStock } = schema;

const CATEGORIES = [
  { name: 'Hair', appliesTo: 'service', description: 'Cuts, colour and styling' },
  { name: 'Skin & Spa', appliesTo: 'service', description: 'Facials and massages' },
  { name: 'Hair Care', appliesTo: 'product', description: 'Shampoos, serums and styling products' },
  { name: 'Grooming', appliesTo: 'product', description: 'Beard and shaving products' },
  { name: 'Drinks', appliesTo: 'product', description: 'Refreshments for customers' },
  { name: 'Packages', appliesTo: 'package', description: 'Bundles at a better price' },
] as const;

type Kind = 'service' | 'product' | 'package';
interface DemoItem {
  kind: Kind; code: string; name: string; category: string; price: number; cost?: number;
  durationMinutes?: number; unit?: string; barcode?: string; validityDays?: number;
  /** Products: stock in each branch. */
  stock?: number;
  /** Packages: what they contain (by code). */
  components?: [string, number][];
}

const ITEMS: DemoItem[] = [
  { kind: 'service', code: 'SV-HC', name: 'Haircut', category: 'Hair', price: 45, durationMinutes: 30 },
  { kind: 'service', code: 'SV-BT', name: 'Beard Trim', category: 'Hair', price: 25, durationMinutes: 15 },
  { kind: 'service', code: 'SV-COL', name: 'Hair Colour', category: 'Hair', price: 120, durationMinutes: 90 },
  { kind: 'service', code: 'SV-BLW', name: 'Blow Dry', category: 'Hair', price: 35, durationMinutes: 30 },
  { kind: 'service', code: 'SV-FAC', name: 'Classic Facial', category: 'Skin & Spa', price: 90, durationMinutes: 60 },
  { kind: 'service', code: 'SV-HMS', name: 'Head Massage', category: 'Skin & Spa', price: 40, durationMinutes: 20 },
  { kind: 'product', code: 'PR-SHA', name: 'Argan Shampoo 250ml', category: 'Hair Care', price: 38, cost: 22, unit: 'bottle', barcode: '6290000000011', stock: 24 },
  { kind: 'product', code: 'PR-SER', name: 'Hair Serum 100ml', category: 'Hair Care', price: 55, cost: 30, unit: 'bottle', barcode: '6290000000028', stock: 4 },
  { kind: 'product', code: 'PR-WAX', name: 'Styling Wax', category: 'Hair Care', price: 29, cost: 14, unit: 'pcs', barcode: '6290000000035', stock: 15 },
  { kind: 'product', code: 'PR-BOIL', name: 'Beard Oil 30ml', category: 'Grooming', price: 42, cost: 20, unit: 'bottle', barcode: '6290000000042', stock: 10 },
  { kind: 'product', code: 'PR-RAZ', name: 'Razor Set', category: 'Grooming', price: 65, cost: 38, unit: 'set', barcode: '6290000000059', stock: 0 },
  { kind: 'product', code: 'PR-WAT', name: 'Mineral Water', category: 'Drinks', price: 3, cost: 1, unit: 'bottle', barcode: '6290000000066', stock: 48 },
  { kind: 'product', code: 'PR-COF', name: 'Iced Coffee', category: 'Drinks', price: 18, cost: 6, unit: 'cup', stock: 30 },
  { kind: 'package', code: 'PK-GRM', name: 'Groom Package', category: 'Packages', price: 95, validityDays: 30, components: [['SV-HC', 1], ['SV-BT', 1], ['PR-BOIL', 1]] },
  { kind: 'package', code: 'PK-SPA', name: 'Relax & Refresh', category: 'Packages', price: 115, validityDays: 30, components: [['SV-FAC', 1], ['SV-HMS', 1]] },
  { kind: 'package', code: 'PK-HCK', name: 'Hair Care Kit', category: 'Packages', price: 85, validityDays: 90, components: [['PR-SHA', 1], ['PR-SER', 1]] },
];

export async function ensureDemoCatalog(companyCode = 'ACME') {
  return withSystem(async (tx) => {
    const [t] = await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.code, companyCode));
    if (!t) return { added: 0 };
    const tenantId = t.id;

    const catId: Record<string, string> = {};
    for (const c of CATEGORIES) {
      const [found] = await tx
        .select({ id: categories.id, deletedAt: categories.deletedAt })
        .from(categories)
        .where(and(eq(categories.tenantId, tenantId), sql`lower(${categories.name}) = ${c.name.toLowerCase()}`))
        .orderBy(sql`${categories.deletedAt} nulls first`)
        .limit(1);
      if (found) {
        if (!found.deletedAt) catId[c.name] = found.id;
        continue;
      }
      const [row] = await tx.insert(categories).values({ tenantId, name: c.name, appliesTo: c.appliesTo, description: c.description }).returning({ id: categories.id });
      catId[c.name] = row.id;
    }

    const branchIds = (await tx.select({ id: branches.id }).from(branches).where(eq(branches.tenantId, tenantId))).map((b) => b.id);
    const idByCode: Record<string, string> = {};
    const existing = await tx.select({ id: catalogItems.id, code: catalogItems.code }).from(catalogItems).where(eq(catalogItems.tenantId, tenantId));
    for (const e of existing) idByCode[e.code.toUpperCase()] = e.id;

    let added = 0;
    for (const it of ITEMS) {
      if (idByCode[it.code]) continue;
      const [row] = await tx
        .insert(catalogItems)
        .values({
          tenantId, kind: it.kind, code: it.code, name: it.name, categoryId: catId[it.category] ?? null,
          price: it.price.toFixed(2), cost: it.cost === undefined ? null : it.cost.toFixed(2), taxRate: '0',
          unit: it.unit ?? null, barcode: it.barcode ?? null, durationMinutes: it.durationMinutes ?? null,
          validityDays: it.validityDays ?? null, status: 'active',
        })
        .returning({ id: catalogItems.id });
      idByCode[it.code] = row.id;
      added++;
      if (it.kind === 'product' && it.stock !== undefined && branchIds.length) {
        await tx.insert(itemStock).values(branchIds.map((branchId) => ({ tenantId, branchId, itemId: row.id, quantity: String(it.stock) }))).onConflictDoNothing();
      }
      if (it.kind === 'package' && it.components) {
        const comps = it.components.filter(([code]) => idByCode[code]).map(([code, q], position) => ({ tenantId, packageId: row.id, itemId: idByCode[code], quantity: String(q), position }));
        if (comps.length) await tx.insert(packageItems).values(comps);
      }
    }
    return { added };
  });
}
