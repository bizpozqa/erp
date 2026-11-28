import { PageHeader } from '../../components/ui';
import { TenantTable } from './TenantsPage';

/** Companies needing attention: defaults to suspended accounts; change the filter for others. */
export function TenantStatusPage() {
  return (
    <div>
      <PageHeader title="Company status" description="Review suspended and inactive companies. Open one to activate, deactivate or suspend it." />
      <TenantTable initialStatus="suspended" />
    </div>
  );
}
