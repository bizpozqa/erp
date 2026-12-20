import { P, resourcePermissions } from '../permissions';
import type { ModuleManifest } from './types';

/**
 * The core platform module. Always enabled for every tenant and never sold separately.
 * Its navigation is the main sidebar structure.
 */
export const coreModule: ModuleManifest = {
  key: 'core',
  name: 'Core Platform',
  icon: 'LayoutGrid',
  description: 'Company, branches, users, roles, master data, settings, subscription and activity logs.',
  category: 'core',
  status: 'core',
  version: '1.0.0',
  tenantAvailable: true,
  branchScoped: false,
  permissions: [
    ...resourcePermissions('core', 'dashboard', 'Dashboard', ['view']),
    ...resourcePermissions('core', 'company', 'Company profile', ['view', 'edit']),
    ...resourcePermissions('core', 'branches', 'Branches', ['view', 'create', 'edit', 'delete', 'export']),
    ...resourcePermissions('core', 'users', 'Users', ['view', 'create', 'edit', 'delete', 'export'], {
      reset_password: 'Reset user passwords',
      assign_roles: 'Assign roles to users',
      assign_branches: 'Assign branches to users',
    }),
    ...resourcePermissions('core', 'roles', 'Roles & permissions', ['view', 'create', 'edit', 'delete']),
    ...resourcePermissions('core', 'modules', 'Modules', ['view'], {
      configure: 'Enable and configure modules',
    }),
    ...resourcePermissions('core', 'settings_general', 'General settings', ['view', 'edit']),
    ...resourcePermissions('core', 'settings_localization', 'Localization', ['view', 'edit']),
    ...resourcePermissions('core', 'settings_security', 'Security settings', ['view', 'edit']),
    ...resourcePermissions('core', 'subscription', 'Subscription', ['view']),
    ...resourcePermissions('core', 'audit', 'Audit logs', ['view', 'export']),
    ...resourcePermissions('core', 'login_history', 'Login history', ['view']),
    ...resourcePermissions('core', 'categories', 'Categories', ['view', 'create', 'edit', 'delete', 'export']),
    ...resourcePermissions('core', 'products', 'Products', ['view', 'create', 'edit', 'delete', 'export']),
    ...resourcePermissions('core', 'services', 'Services', ['view', 'create', 'edit', 'delete', 'export']),
    ...resourcePermissions('core', 'packages', 'Packages', ['view', 'create', 'edit', 'delete', 'export']),
    ...resourcePermissions('core', 'payment_types', 'Payment types', ['view', 'create', 'edit', 'delete', 'export']),
  ],
  navigation: [
    { key: 'dashboard', label: 'Dashboard', path: '/', icon: 'LayoutDashboard', permission: P.dashboard.view },
    {
      key: 'business',
      label: 'Business',
      icon: 'Building2',
      children: [
        { key: 'company', label: 'Company Profile', path: '/business/company', permission: P.company.view },
        { key: 'branches', label: 'Branches', path: '/business/branches', permission: P.branches.view },
      ],
    },
    {
      key: 'access',
      label: 'Users & Access',
      icon: 'Users',
      children: [
        { key: 'users', label: 'Users', path: '/access/users', permission: P.users.view },
      ],
    },
    {
      key: 'masters',
      label: 'Masters',
      icon: 'Database',
      children: [
        { key: 'master-categories', label: 'Categories', path: '/masters/categories', permission: P.categories.view },
        { key: 'master-services', label: 'Services', path: '/masters/services', permission: P.services.view },
        { key: 'master-products', label: 'Products', path: '/masters/products', permission: P.products.view },
        { key: 'master-packages', label: 'Packages', path: '/masters/packages', permission: P.packages.view },
        { key: 'master-payment-types', label: 'Payment Types', path: '/masters/payment-types', permission: P.paymentTypes.view },
        { key: 'master-users', label: 'Users', path: '/masters/users', permission: P.users.view },
        { key: 'roles', label: 'Roles & Permissions', path: '/access/roles', permission: P.roles.view },
      ],
    },
    {
      key: 'modules',
      label: 'Modules',
      icon: 'Boxes',
      children: [
        // Every store user sees the Apps page; switching apps on/off still needs modules.configure.
        { key: 'module-overview', label: 'Apps', path: '/modules' },
        { key: 'module-config', label: 'Module Configuration', path: '/modules/configuration', permission: P.modules.configure },
      ],
    },
    {
      key: 'settings',
      label: 'Settings',
      icon: 'Settings',
      children: [
        { key: 'settings-general', label: 'General Settings', path: '/settings/general', permission: P.settingsGeneral.view },
        { key: 'settings-localization', label: 'Localization', path: '/settings/localization', permission: P.settingsLocalization.view },
        { key: 'settings-security', label: 'Security Settings', path: '/settings/security', permission: P.settingsSecurity.view },
      ],
    },
    {
      key: 'subscription',
      label: 'Subscription',
      icon: 'CreditCard',
      children: [
        { key: 'current-plan', label: 'Current Plan', path: '/subscription/plan', permission: P.subscription.view },
        { key: 'subscription-details', label: 'Subscription Details', path: '/subscription/details', permission: P.subscription.view },
      ],
    },
    {
      key: 'activity',
      label: 'Activity',
      icon: 'Activity',
      children: [
        { key: 'audit-logs', label: 'Audit Logs', path: '/activity/audit', permission: P.audit.view },
        { key: 'login-history', label: 'Login History', path: '/activity/logins', permission: P.loginHistory.view },
      ],
    },
  ],
};
