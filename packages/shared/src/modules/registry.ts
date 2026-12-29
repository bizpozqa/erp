import type { PermissionDef } from '../permissions';
import { coreModule } from './core';
import { placeholderModules } from './placeholders';
import { loyaltyModule } from './loyalty';
import { posModule } from './pos';
import type { ModuleManifest, NavItem } from './types';

/**
 * The module registry: the single list of every module the platform knows about.
 * To add a module, add its manifest here. The API syncs this list into the `modules`
 * and `permissions` tables at startup.
 */
export const MODULES: ModuleManifest[] = [coreModule, posModule, loyaltyModule, ...placeholderModules];

export const CORE_MODULE_KEY = 'core';

export function getModule(key: string): ModuleManifest | undefined {
  return MODULES.find((m) => m.key === key);
}

export const ALL_PERMISSIONS: PermissionDef[] = MODULES.flatMap((m) => m.permissions);
export const ALL_PERMISSION_KEYS = new Set(ALL_PERMISSIONS.map((p) => p.key));

/** Module key for a permission key (`pos.module.view` -> `pos`). */
export function moduleOfPermission(key: string): string {
  return key.split('.')[0];
}

/**
 * Builds the sidebar for a user: core navigation, then one "Applications" group with every
 * enabled business module, keeping only entries the user has permission for.
 */
export function buildNavigation(opts: {
  permissions: Set<string>;
  enabledModules: Set<string>;
}): NavItem[] {
  const filter = (items: NavItem[]): NavItem[] =>
    items.flatMap((item) => {
      if (item.children) {
        const children = filter(item.children);
        return children.length ? [{ ...item, children }] : [];
      }
      if (item.permission && !opts.permissions.has(item.permission)) return [];
      return [item];
    });

  const nav = filter(coreModule.navigation);
  const apps = MODULES.filter((m) => m.key !== CORE_MODULE_KEY && opts.enabledModules.has(m.key))
    .flatMap((m) => m.navigation);
  const appItems = filter(apps);
  let at = 1;
  if (appItems.length) {
    // Insert applications right after the dashboard.
    nav.splice(at++, 0, { key: 'applications', label: 'Applications', icon: 'AppWindow', children: appItems });
  }
  // Then any main menus that enabled modules add (e.g. Reports).
  const menus = filter(MODULES.filter((m) => m.key !== CORE_MODULE_KEY && opts.enabledModules.has(m.key)).flatMap((m) => m.menus ?? []));
  nav.splice(at, 0, ...menus);
  return nav;
}
