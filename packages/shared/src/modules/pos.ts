import { resourcePermissions } from '../permissions';
import type { ModuleManifest } from './types';

/** POS Billing: counter sales of products, services and packages from Masters. */
export const POS = {
  open: 'pos.module.view',
  salesView: 'pos.sales.view',
  discount: 'pos.sales.discount',
} as const;

export const posModule: ModuleManifest = {
  key: 'pos',
  name: 'POS Billing',
  icon: 'ShoppingCart',
  description: 'Point of sale and counter billing.',
  category: 'sales',
  status: 'available',
  version: '1.0.0',
  tenantAvailable: true,
  branchScoped: true,
  permissions: [
    // Kept as `pos.module.view` so roles that already open POS keep working: it lets staff sell.
    { key: POS.open, module: 'pos', resource: 'module', action: 'view', group: 'POS Billing', label: 'Open POS billing and make sales' },
    ...resourcePermissions('pos', 'sales', 'POS sales', ['view'], { discount: 'Give discounts at checkout' }),
  ],
  navigation: [{ key: 'pos', label: 'POS Billing', path: '/apps/pos', icon: 'ShoppingCart', permission: POS.open }],
};
