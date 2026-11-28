# Architecture

## Hierarchy

Platform (SaaS owner) → Company (tenant) → Branches → Users → Roles & permissions.

Platform staff (`platform_users`) and company users (`users`) are separate account types with
separate logins (`/admin/login` and `/login` with a company code).

## Request path

1. **Session** (`plugins/auth.ts`): cookie → hashed token → `sessions` row. Loads the user, tenant,
   active branch, effective permissions and enabled modules on every request, so deactivation,
   suspension and role changes take effect immediately.
2. **CSRF** (`plugins/csrf.ts`): state-changing requests must send the session CSRF token
   (anonymous ones a custom header).
3. **Guards** (`plugins/guards.ts`): every route declares `requirePermission(...)`,
   `requireUser` or `requirePlatformPermission(...)`.
4. **Tenant transaction** (`core/db.ts`): `withTenant(tenantId, tx => ...)` sets
   `app.tenant_id` for the transaction; the tenant comes only from the session.
5. **Row-Level Security** (`db/migrations/0001_security.sql`): every tenant table has a policy
   `tenant_id = app_current_tenant()`. Platform work uses `withSystem`, which sets `app.bypass`.

Never use the bare `db` object for tenant data.

## Tenant isolation, three layers

- Application: tenant ID from the session only; records of other tenants answer 404.
- Database: RLS policies, `FORCE ROW LEVEL SECURITY`, runtime role without `BYPASSRLS`.
- Integrity: composite `(tenant_id, id)` foreign keys, so rows of two tenants can never be linked.

## Branch access

- `users.all_branches` (or owner) = company-wide access.
- Otherwise `user_branch_access` lists the branches. The header selector shows only those, and
  `POST /api/auth/switch-branch` re-validates. The active branch lives on the server session.
- Branch-restricted users only see branches, users and dashboard numbers for their branches.
- Future branch-level data: add `branch_id`, filter by `req.auth.branches` / `activeBranchId`, and
  check `isModuleEnabledForBranch` for branch-scoped modules.

## Permissions

- Keys `module.resource.action`, declared in module manifests (`packages/shared/src/modules`).
- Synced to `permissions` at startup (`modules/registry/sync.ts`).
- Roles are per tenant and fully editable; templates are seeded at company creation.
- Effective permissions = union of the user's roles, limited to modules that are in the plan, enabled
  by the company and released. The company owner gets all permissions of enabled modules.
- Escalation rules: nobody grants or assigns permissions they do not hold; nobody edits a role they hold
  or changes their own roles/status; only the owner changes the owner account.

## Subscriptions

`subscription_plans` + `plan_modules` (platform), `subscriptions` (one `is_current` row per tenant,
history kept). Status is computed from dates, so an expired trial is treated as expired immediately.
When not usable, only the owner can sign in, with dashboard, company and subscription pages.
`subscriptions.external_ref` is reserved for a payment gateway.

## Logs

- `audit_logs`: every change with actor, before/after diff, IP; written in the same transaction.
- `login_history`: every sign-in attempt with result and reason.
- `system_logs`: server errors (platform only).
