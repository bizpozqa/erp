import { resourcePermissions } from '../permissions';
import type { ModuleManifest } from './types';

/** POS Billing: counter sales of products, services and packages from Masters. */
export const POS = {
  open: 'pos.module.view',
  salesView: 'pos.sales.view',
  discount: 'pos.sales.discount',
  reports: 'pos.reports.view',
  /** Must press Day Open before selling and Close at the end (cashier shift). Never applies to the company owner. */
  shift: 'pos.shift.required',
  /** Cash Book: daily opening, cash sales, money added or taken out, and the day's closing. */
  cashbook: 'pos.cashbook.manage',
  /** Cancel an invoice after it was billed. Administrators only by default; the company owner always can. */
  cancel: 'pos.sales.cancel',
  /** Close another cashier's open shift from the Shift Report. Administrators only by default; the company owner always can. */
  closeShift: 'pos.shift.close',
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
    ...resourcePermissions('pos', 'sales', 'POS sales', ['view'], { discount: 'Give discounts at checkout', cancel: 'Cancel invoices' }),
    { key: POS.shift, module: 'pos', resource: 'shift', action: 'required', group: 'POS Billing', label: 'Works in shifts: must Day Open before selling and Close at the end', special: true },
    { key: POS.closeShift, module: 'pos', resource: 'shift', action: 'close', group: 'POS Billing', label: 'Close the shifts of other cashiers', special: true },
    { key: POS.reports, module: 'pos', resource: 'reports', action: 'view', group: 'Reports', label: 'View sales reports and analysis' },
    { key: POS.cashbook, module: 'pos', resource: 'cashbook', action: 'manage', group: 'Cash Book', label: 'Open the Cash Book: set the daily opening, add and reduce cash' },
  ],
  navigation: [
    { key: 'pos', label: 'POS Billing', path: '/apps/pos', icon: 'ShoppingCart', permission: POS.open },
    { key: 'pos-my-sales', label: 'My Sales Report', path: '/my-sales', icon: 'BarChart3', permission: POS.open },
  ],
  menus: [
    { key: 'cashbook', label: 'Cash Book', path: '/cashbook', icon: 'Wallet', permission: POS.cashbook },
    {
      key: 'reports',
      label: 'Reports',
      icon: 'BarChart3',
      children: [
        { key: 'report-sales', label: 'Sales Report', path: '/reports/sales', permission: POS.reports },
        { key: 'report-staff', label: 'Staff wise Sales Report', path: '/reports/staff', permission: POS.reports },
        { key: 'report-analysis', label: 'Sales Analysis', path: '/reports/analysis', permission: POS.reports },
        { key: 'report-commission', label: 'Staff Commission Report', path: '/reports/commission', permission: POS.reports },
        { key: 'report-shifts', label: 'Shift Report', path: '/reports/shifts', permission: POS.reports },
        { key: 'report-daily', label: 'Daily Report', path: '/reports/daily', permission: POS.reports },
        { key: 'report-business-day', label: 'Business Day', path: '/reports/business-day', permission: POS.reports },
        { key: 'report-canceled', label: 'Canceled Invoices', path: '/reports/canceled', permission: POS.reports },
      ],
    },
  ],
};
