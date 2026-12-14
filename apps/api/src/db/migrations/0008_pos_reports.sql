-- Reports menu: new permission pos.reports.view, given to every role that can already see POS sales history.
-- The module registry sync adds the permission at start-up, but that runs after migrations, so add it here first.
SELECT set_config('app.bypass','on',true);
--> statement-breakpoint
INSERT INTO permissions (key, module_key, resource, action, label, group_name, is_special, sort_order)
SELECT 'pos.reports.view', 'pos', 'reports', 'view', 'View sales reports and analysis', 'Reports', false, 1000
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'pos')
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT rp.tenant_id, rp.role_id, 'pos.reports.view'
FROM role_permissions rp
WHERE rp.permission_key = 'pos.sales.view'
  AND EXISTS (SELECT 1 FROM permissions WHERE key = 'pos.reports.view')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
SELECT set_config('app.bypass','',true);
