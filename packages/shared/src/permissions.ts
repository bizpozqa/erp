/**
 * Permission model shared by the API and the web app.
 *
 * Every permission is a string key: `<module>.<resource>.<action>`, e.g. `core.users.create`.
 * Modules declare their permissions in their manifest (see ./modules). The API syncs every
 * declared permission into the `permissions` table at startup, so a new module never needs
 * a core change to get permissions.
 */

/** Standard actions. Modules may also declare any custom "special" action string. */
export const STANDARD_ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
  'print',
] as const;
export type StandardAction = (typeof STANDARD_ACTIONS)[number];

export interface PermissionDef {
  /** Full key, e.g. `core.users.create` */
  key: string;
  /** Module key that owns this permission, e.g. `core` or `pos` */
  module: string;
  /** Resource / page / menu inside the module, e.g. `users` */
  resource: string;
  /** Action: one of STANDARD_ACTIONS or a module-specific special action */
  action: string;
  /** Human label shown in the role editor */
  label: string;
  /** Group heading in the role editor, e.g. "Users" */
  group: string;
  /** True for non-standard (special) actions */
  special?: boolean;
}

/**
 * Helper for manifests: declares permissions for one resource.
 *
 *   resourcePermissions('core', 'users', 'Users', ['view', 'create'], { reset_password: 'Reset passwords' })
 */
export function resourcePermissions(
  module: string,
  resource: string,
  group: string,
  actions: StandardAction[],
  special: Record<string, string> = {},
): PermissionDef[] {
  const std = actions.map<PermissionDef>((action) => ({
    key: `${module}.${resource}.${action}`,
    module,
    resource,
    action,
    group,
    label: `${capitalize(action)} ${group.toLowerCase()}`,
  }));
  const spc = Object.entries(special).map<PermissionDef>(([action, label]) => ({
    key: `${module}.${resource}.${action}`,
    module,
    resource,
    action,
    group,
    label,
    special: true,
  }));
  return [...std, ...spc];
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Core permission keys as constants, so code never uses bare strings. */
export const P = {
  dashboard: { view: 'core.dashboard.view' },
  company: { view: 'core.company.view', edit: 'core.company.edit' },
  branches: {
    view: 'core.branches.view',
    create: 'core.branches.create',
    edit: 'core.branches.edit',
    delete: 'core.branches.delete',
    export: 'core.branches.export',
  },
  users: {
    view: 'core.users.view',
    create: 'core.users.create',
    edit: 'core.users.edit',
    delete: 'core.users.delete',
    export: 'core.users.export',
    resetPassword: 'core.users.reset_password',
    assignRoles: 'core.users.assign_roles',
    assignBranches: 'core.users.assign_branches',
  },
  roles: {
    view: 'core.roles.view',
    create: 'core.roles.create',
    edit: 'core.roles.edit',
    delete: 'core.roles.delete',
  },
  modules: { view: 'core.modules.view', configure: 'core.modules.configure' },
  settingsGeneral: { view: 'core.settings_general.view', edit: 'core.settings_general.edit' },
  settingsLocalization: {
    view: 'core.settings_localization.view',
    edit: 'core.settings_localization.edit',
  },
  settingsSecurity: { view: 'core.settings_security.view', edit: 'core.settings_security.edit' },
  subscription: { view: 'core.subscription.view' },
  audit: { view: 'core.audit.view', export: 'core.audit.export' },
  loginHistory: { view: 'core.login_history.view' },
  categories: masterPerms('categories'),
  products: masterPerms('products'),
  services: masterPerms('services'),
  packages: masterPerms('packages'),
  paymentTypes: {
    view: 'core.payment_types.view',
    create: 'core.payment_types.create',
    edit: 'core.payment_types.edit',
    delete: 'core.payment_types.delete',
    export: 'core.payment_types.export',
  },
} as const;

/** Master data (categories, products, services, packages): same five actions each. */
function masterPerms<R extends string>(r: R) {
  return {
    view: `core.${r}.view`,
    create: `core.${r}.create`,
    edit: `core.${r}.edit`,
    delete: `core.${r}.delete`,
    export: `core.${r}.export`,
  } as const;
}
