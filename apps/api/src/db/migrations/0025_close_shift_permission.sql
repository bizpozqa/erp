-- New permission pos.shift.close, for administrators only: roles that see the sales reports and may also edit roles.
-- permissions and role_permissions have FORCED RLS, so bypass first or the statements match nothing.
SELECT set_config('app.bypass','on',true);--> statement-breakpoint
INSERT INTO permissions (key, module_key, resource, action, label, group_name, is_special, sort_order)
SELECT 'pos.shift.close', 'pos', 'shift', 'close', 'Close the shifts of other cashiers', 'POS Billing', true, 1004
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'pos')
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT rp.tenant_id, rp.role_id, 'pos.shift.close'
FROM role_permissions rp
WHERE rp.permission_key = 'pos.reports.view'
  AND EXISTS (SELECT 1 FROM role_permissions e WHERE e.role_id = rp.role_id AND e.permission_key = 'core.roles.edit')
  AND EXISTS (SELECT 1 FROM permissions WHERE key = 'pos.shift.close')
ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT set_config('app.bypass','',true);
