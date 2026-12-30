/**
 * Starting role templates copied into every new company. They are examples only: companies
 * can rename, change or delete them, and create any number of custom roles.
 */
import { P } from '@biz/shared';

const allCore = Object.values(P).flatMap((g) => Object.values(g)) as string[];

export const ROLE_TEMPLATES: { name: string; description: string; permissions: string[] }[] = [
  {
    name: 'Administrator',
    description: 'Full access to company administration.',
    permissions: [...allCore, 'pos.module.view', 'pos.sales.view', 'pos.sales.discount', 'pos.sales.cancel', 'pos.shift.close', 'pos.reports.view', 'pos.cashbook.manage', 'loyalty.module.view', 'loyalty.stamps.manage', 'inventory.module.view', 'accounting.module.view'],
  },
  {
    name: 'Manager',
    description: 'Runs day-to-day operations across branches.',
    permissions: [
      P.dashboard.view, P.company.view, P.branches.view, P.branches.edit, P.branches.export,
      P.users.view, P.users.create, P.users.edit, P.users.assignBranches, P.users.resetPassword, P.users.export,
      P.roles.view, P.modules.view, P.settingsGeneral.view, P.settingsLocalization.view, P.subscription.view,
      P.audit.view, P.loginHistory.view,
      P.categories.view, P.categories.create, P.categories.edit, P.categories.export,
      P.products.view, P.products.create, P.products.edit, P.products.export,
      P.services.view, P.services.create, P.services.edit, P.services.export,
      P.packages.view, P.packages.create, P.packages.edit, P.packages.export,
      P.paymentTypes.view,
      'pos.module.view', 'pos.sales.view', 'pos.sales.discount', 'pos.reports.view', 'pos.cashbook.manage', 'loyalty.module.view', 'loyalty.stamps.manage', 'inventory.module.view', 'accounting.module.view',
    ],
  },
  {
    name: 'Branch Manager',
    description: 'Manages the branches assigned to them and their staff.',
    permissions: [
      P.dashboard.view, P.branches.view, P.branches.edit, P.users.view, P.users.create, P.users.edit,
      P.users.assignBranches, P.users.resetPassword, P.loginHistory.view, P.categories.view, P.products.view, P.services.view, P.packages.view, P.paymentTypes.view,
      'pos.module.view', 'pos.sales.view', 'pos.sales.discount', 'pos.reports.view', 'pos.cashbook.manage', 'loyalty.module.view', 'loyalty.stamps.manage', 'inventory.module.view',
    ],
  },
  {
    name: 'Supervisor',
    description: 'Oversees staff in a branch.',
    permissions: [P.dashboard.view, P.branches.view, P.users.view, 'pos.module.view', 'inventory.module.view'],
  },
  { name: 'Cashier', description: 'Counter billing staff.', permissions: [P.products.view, P.services.view, P.packages.view, P.paymentTypes.view, 'pos.module.view', 'pos.sales.discount', 'pos.shift.required'] },
  { name: 'Accountant', description: 'Finance and accounts staff.', permissions: [P.dashboard.view, P.company.view, P.subscription.view, P.paymentTypes.view, 'accounting.module.view'] },
  { name: 'Inventory Staff', description: 'Stock and warehouse staff.', permissions: [P.dashboard.view, P.categories.view, P.products.view, P.products.create, P.products.edit, 'inventory.module.view'] },
];
