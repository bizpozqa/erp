/**
 * Syncs the module registry (@biz/shared MODULES) into the database at startup:
 * upserts modules and permissions, removes permissions a module no longer declares.
 * This is what lets a new module plug in without core changes.
 */
import { MODULES } from '@biz/shared';
import { notInArray, sql } from 'drizzle-orm';
import { schema, withSystem } from '../../core/db';

export async function syncModuleRegistry() {
  await withSystem(async (tx) => {
    let order = 0;
    for (const m of MODULES) {
      const row = {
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
        navigation: m.navigation,
        sortOrder: order++,
      };
      await tx.insert(schema.modules).values(row).onConflictDoUpdate({ target: schema.modules.key, set: { ...row, updatedAt: new Date() } });
    }
    const perms = MODULES.flatMap((m) => m.permissions);
    let pOrder = 0;
    for (const p of perms) {
      const row = {
        key: p.key,
        moduleKey: p.module,
        resource: p.resource,
        action: p.action,
        label: p.label,
        groupName: p.group,
        isSpecial: !!p.special,
        sortOrder: pOrder++,
      };
      await tx.insert(schema.permissions).values(row).onConflictDoUpdate({ target: schema.permissions.key, set: row });
    }
    await tx.delete(schema.permissions).where(notInArray(schema.permissions.key, perms.map((p) => p.key)));
    await tx.delete(schema.modules).where(notInArray(schema.modules.key, MODULES.map((m) => m.key)));
    return sql``;
  });
}
