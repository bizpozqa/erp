/**
 * Platform (SaaS owner) side. Platform staff are separate accounts (`platform_users`) with a
 * fixed role set; they never use tenant roles.
 */
export const PLATFORM_PERMISSIONS = {
  dashboard: 'platform.dashboard.view',
  tenantsView: 'platform.tenants.view',
  tenantsManage: 'platform.tenants.manage',
  tenantsStatus: 'platform.tenants.status',
  plansView: 'platform.plans.view',
  plansManage: 'platform.plans.manage',
  appsView: 'platform.apps.view',
  appsManage: 'platform.apps.manage',
  subscriptionsView: 'platform.subscriptions.view',
  subscriptionsManage: 'platform.subscriptions.manage',
  usersView: 'platform.users.view',
  usersManage: 'platform.users.manage',
  settingsView: 'platform.settings.view',
  settingsEdit: 'platform.settings.edit',
  logsView: 'platform.logs.view',
  auditView: 'platform.audit.view',
  supportView: 'platform.support.view',
  notificationsSend: 'platform.notifications.send',
} as const;

const all = Object.values(PLATFORM_PERMISSIONS);

export type PlatformRole = 'super_admin' | 'support';

export const PLATFORM_ROLES: Record<PlatformRole, { label: string; permissions: string[] }> = {
  super_admin: { label: 'Super Admin', permissions: all },
  support: {
    label: 'Support',
    permissions: [
      PLATFORM_PERMISSIONS.dashboard,
      PLATFORM_PERMISSIONS.tenantsView,
      PLATFORM_PERMISSIONS.plansView,
      PLATFORM_PERMISSIONS.appsView,
      PLATFORM_PERMISSIONS.subscriptionsView,
      PLATFORM_PERMISSIONS.usersView,
      PLATFORM_PERMISSIONS.logsView,
      PLATFORM_PERMISSIONS.auditView,
      PLATFORM_PERMISSIONS.supportView,
    ],
  },
};

const PP = PLATFORM_PERMISSIONS;

export const PLATFORM_NAV = [
  { key: 'p-dashboard', label: 'Platform Dashboard', path: '/admin', icon: 'LayoutDashboard', permission: PP.dashboard },
  {
    key: 'p-tenants',
    label: 'Companies',
    icon: 'Building2',
    children: [
      { key: 'p-tenant-list', label: 'Companies / Tenants', path: '/admin/tenants', permission: PP.tenantsView },
      { key: 'p-tenant-new', label: 'Create New Company', path: '/admin/tenants/new', permission: PP.tenantsManage },
      { key: 'p-tenant-status', label: 'Company Status', path: '/admin/tenants/status', permission: PP.tenantsView },
    ],
  },
  {
    key: 'p-billing',
    label: 'Subscriptions',
    icon: 'CreditCard',
    children: [
      { key: 'p-subscriptions', label: 'Subscription Management', path: '/admin/subscriptions', permission: PP.subscriptionsView },
      { key: 'p-plans', label: 'Plans & Packages', path: '/admin/plans', permission: PP.plansView },
    ],
  },
  { key: 'p-apps', label: 'Apps', path: '/admin/apps', icon: 'AppWindow', permission: PP.appsView },
  { key: 'p-users', label: 'Global User Management', path: '/admin/users', icon: 'Users', permission: PP.usersView },
  {
    key: 'p-system',
    label: 'System',
    icon: 'Server',
    children: [
      { key: 'p-settings', label: 'Platform Settings', path: '/admin/settings', permission: PP.settingsView },
      { key: 'p-system-logs', label: 'System Logs', path: '/admin/system-logs', permission: PP.logsView },
      { key: 'p-audit', label: 'Audit Logs', path: '/admin/audit', permission: PP.auditView },
      { key: 'p-notifications', label: 'System Notifications', path: '/admin/notifications', permission: PP.notificationsSend },
    ],
  },
  { key: 'p-support', label: 'Support / Assistance', path: '/admin/support', icon: 'LifeBuoy', permission: PP.supportView },
];
