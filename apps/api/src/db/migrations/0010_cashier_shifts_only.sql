-- Only cashiers work in shifts (Day Open / Close): new permission pos.shift.required, given to roles named Cashier.
-- Everyone else, and always the company owner, sells without Day Open. Their open shifts are closed.
SELECT set_config('app.bypass','on',true);
--> statement-breakpoint
INSERT INTO permissions (key, module_key, resource, action, label, group_name, is_special, sort_order)
SELECT 'pos.shift.required', 'pos', 'shift', 'required', 'Works in shifts: must Day Open before selling and Close at the end', 'POS Billing', true, 999
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'pos')
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, 'pos.shift.required'
FROM roles r
WHERE lower(r.name) = 'cashier' AND r.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM permissions WHERE key = 'pos.shift.required')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE pos_shifts sh SET closed_at = now()
WHERE sh.closed_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.permission_key = 'pos.shift.required'
    WHERE u.id = sh.user_id AND NOT u.is_owner
  );
--> statement-breakpoint
SELECT set_config('app.bypass','',true);
