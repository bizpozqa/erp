import { PageHeader } from '../../components/ui';
import { AuditTable } from '../activity/AuditLogsPage';
import { LoginTable } from '../activity/LoginHistoryPage';

export function PlatformAuditPage() {
  return (
    <div className="space-y-6">
      <div>
        <PageHeader title="Audit logs" description="Every change on the platform and in every company." />
        <AuditTable url="/api/platform/audit" showTenant />
      </div>
      <div>
        <h2 className="mb-3 text-base font-semibold text-slate-900">Login history</h2>
        <LoginTable url="/api/platform/logins" showTenant />
      </div>
    </div>
  );
}
