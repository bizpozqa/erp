/**
 * Syncs the module registry (@biz/shared MODULES) into the database at startup:
 * upserts modules and permissions, removes permissions a module no longer declares.
 * This is what lets a new module plug in without core changes.
 */
import { MODULES } from '@biz/shared';
import { notInArray, sql } from 'drizzle-orm';
import { schema, withSystem } from '../../core/db';

const isReleased = (status: string) => status === 'core' || status === 'available' || status === 'beta';
const excluded = (column: string) => sql.raw(`excluded.${column}`);

export async function syncModuleRegistry() {
  // One statement per table: the database may be far from the app server, so row-by-row
  // upserts would make start-up take many round trips.
  await withSystem(async (tx) => {
    const moduleRows = MODULES.map((m, order) => ({
      key: m.key,
      name: m.name,
      icon: m.icon,
      description: m.description,
      category: m.category,
      status: m.status,
      version: m.version,
      tenantAvailable: m.tenantAvailable,
      branchScoped: m.branchScoped,
      isPlaceholder: !!m.placeholder,
      // Only used when a module is first inserted: released modules start active, the rest
      // wait for a platform admin to activate them on the Apps page.
      platformActive: isReleased(m.status),
      navigation: m.navigation,
      sortOrder: order,
    }));
    await tx.insert(schema.modules).values(moduleRows).onConflictDoUpdate({
      target: schema.modules.key,
      set: {
        name: excluded('name'),
        icon: excluded('icon'),
        description: excluded('description'),
        category: excluded('category'),
        status: excluded('status'),
        version: excluded('version'),
        tenantAvailable: excluded('tenant_available'),
        branchScoped: excluded('branch_scoped'),
        isPlaceholder: excluded('is_placeholder'),
        navigation: excluded('navigation'),
        sortOrder: excluded('sort_order'),
        updatedAt: new Date(),
      },
    });
    const perms = MODULES.flatMap((m) => m.permissions);
    const permRows = perms.map((p, order) => ({
      key: p.key,
      moduleKey: p.module,
      resource: p.resource,
      action: p.action,
      label: p.label,
      groupName: p.group,
      isSpecial: !!p.special,
      sortOrder: order,
    }));
    if (permRows.length) {
      await tx.insert(schema.permissions).values(permRows).onConflictDoUpdate({
        target: schema.permissions.key,
        set: {
          moduleKey: excluded('module_key'),
          resource: excluded('resource'),
          action: excluded('action'),
          label: excluded('label'),
          groupName: excluded('group_name'),
          isSpecial: excluded('is_special'),
          sortOrder: excluded('sort_order'),
        },
      });
    }
    await tx.delete(schema.permissions).where(notInArray(schema.permissions.key, perms.map((p) => p.key)));
    await tx.delete(schema.modules).where(notInArray(schema.modules.key, MODULES.map((m) => m.key)));
  });
}
