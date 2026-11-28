import { resourcePermissions } from '../permissions';
import type { ModuleCategory, ModuleManifest, ModuleStatus } from './types';

/**
 * Future business modules, registered as structural placeholders only.
 * They have NO business logic yet. Each one reserves its module ID, declares a minimal
 * "access" permission and a single navigation entry pointing at a placeholder page.
 *
 * When a module is built for real, move it to its own file, replace `placeholder: true`,
 * and declare its full permission set and navigation.
 */
function placeholder(
  key: string,
  name: string,
  icon: string,
  category: ModuleCategory,
  description: string,
  status: ModuleStatus,
  branchScoped = true,
): ModuleManifest {
  return {
    key,
    name,
    icon,
    description,
    category,
    status,
    version: '0.0.0',
    tenantAvailable: status !== 'coming_soon' && status !== 'disabled',
    branchScoped,
    placeholder: true,
    permissions: resourcePermissions(key, 'module', name, ['view']),
    navigation: [{ key, label: name, path: `/apps/${key}`, icon, permission: `${key}.module.view` }],
  };
}

export const placeholderModules: ModuleManifest[] = [
  placeholder('pos', 'POS Billing', 'ShoppingCart', 'sales', 'Point of sale and counter billing.', 'available'),
  placeholder('inventory', 'Inventory', 'Package', 'operations', 'Stock, items and warehouses.', 'available'),
  placeholder('accounting', 'Accounting', 'Calculator', 'finance', 'Ledgers, vouchers and financial statements.', 'available', false),
  placeholder('sales', 'Sales', 'TrendingUp', 'sales', 'Quotations, orders and invoices.', 'coming_soon'),
  placeholder('purchase', 'Purchase', 'Truck', 'operations', 'Suppliers, purchase orders and bills.', 'coming_soon'),
  placeholder('hr', 'HR', 'UserCog', 'people', 'Employees, attendance and leave.', 'coming_soon', false),
  placeholder('payroll', 'Payroll', 'Wallet', 'people', 'Salary processing and payslips.', 'coming_soon', false),
  placeholder('crm', 'CRM', 'Contact', 'sales', 'Customers, leads and follow-ups.', 'coming_soon', false),
  placeholder('restaurant', 'Restaurant', 'UtensilsCrossed', 'industry', 'Tables, kitchen orders and menus.', 'coming_soon'),
  placeholder('laundry', 'Laundry', 'Shirt', 'industry', 'Garment tracking and delivery.', 'coming_soon'),
  placeholder('retail', 'Retail', 'Store', 'industry', 'Retail store operations.', 'coming_soon'),
];
