# Adding a business module

Example: building out the `pos` module, which already exists as a placeholder.

1. **Manifest** (`packages/shared/src/modules/pos.ts`): move it out of `placeholders.ts`, set
   `status: 'available'`, remove `placeholder: true`, and declare permissions and navigation:

   ```ts
   permissions: [
     ...resourcePermissions('pos', 'sales', 'Sales', ['view', 'create', 'edit', 'delete', 'print', 'export'], { refund: 'Issue refunds' }),
     ...resourcePermissions('pos', 'registers', 'Cash registers', ['view', 'edit']),
   ],
   navigation: [{ key: 'pos', label: 'POS Billing', icon: 'ShoppingCart', children: [
     { key: 'pos-sales', label: 'Sales', path: '/apps/pos/sales', permission: 'pos.sales.view' },
   ] }],
   ```

   Add it to `MODULES` in `registry.ts`. Permissions sync on the next API start and appear in the role
   editor automatically.

2. **Tables** (`apps/api/src/db/schema/pos.ts`): every table gets `tenant_id` (and `branch_id` when the
   data belongs to a branch) with composite foreign keys to `branches (tenant_id, id)`. Run
   `pnpm exec drizzle-kit generate`, then add RLS for the new tables in a custom migration:

   ```sql
   ALTER TABLE pos_sales ENABLE ROW LEVEL SECURITY;
   ALTER TABLE pos_sales FORCE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON pos_sales
     USING (app_bypass() OR tenant_id = app_current_tenant())
     WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());
   ```

3. **Routes** (`apps/api/src/modules/pos/*.routes.ts`): guard with `requirePermission('pos.sales.view')`,
   run queries in `withTenant(userCtx(req).tenantId, ...)`, scope by `userCtx(req).activeBranchId`, call
   `audit()` for changes. Register the plugin in `app.ts` under `/api/pos`.

4. **Pages** (`apps/web/src/features/pos/*`): build with the `components/ui` design system, add routes
   in `App.tsx` wrapped in `<Guard perm="pos.sales.view">`.

5. **Plans**: include the module in plans from Platform admin → Plans & packages.

6. **Tests**: copy the isolation patterns in `apps/api/test` for the new endpoints.

No core changes are needed beyond registering the routes and pages.
