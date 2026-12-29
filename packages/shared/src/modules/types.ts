import type { PermissionDef } from '../permissions';

export type ModuleStatus = 'core' | 'available' | 'beta' | 'coming_soon' | 'disabled';
export type ModuleCategory =
  | 'core'
  | 'sales'
  | 'operations'
  | 'finance'
  | 'people'
  | 'industry'
  | 'other';

/** One sidebar entry contributed by a module. */
export interface NavItem {
  key: string;
  label: string;
  /** Route path in the web app. Group headers have no path. */
  path?: string;
  /** lucide-react icon name */
  icon?: string;
  /** Permission needed to see this entry. Group headers are visible if any child is. */
  permission?: string;
  children?: NavItem[];
  /** Top-level sidebar block (1 = daily work, 2 = setup, 3 = account). A divider is drawn where it changes. Defaults to 1. */
  section?: number;
}

/**
 * A module manifest. This is the contract every module (core or future business module)
 * implements. Adding a module = adding a manifest to the registry + its API routes + its pages.
 */
export interface ModuleManifest {
  /** Stable module ID, e.g. `core`, `pos`. Never change once released. */
  key: string;
  name: string;
  /** lucide-react icon name */
  icon: string;
  description: string;
  category: ModuleCategory;
  status: ModuleStatus;
  version: string;
  /** Can tenants enable it (subject to their plan)? Core is always on. */
  tenantAvailable: boolean;
  /** Can it be switched on/off per branch? */
  branchScoped: boolean;
  /** True while the module is only a structural placeholder with no business logic. */
  placeholder?: boolean;
  /** Starts switched off for companies even when their plan includes it; the store admin switches it on. */
  optIn?: boolean;
  permissions: PermissionDef[];
  /** Entries shown under the "Applications" sidebar group. */
  navigation: NavItem[];
  /** Main sidebar menus of their own (e.g. Reports), placed right after "Applications". */
  menus?: NavItem[];
}
