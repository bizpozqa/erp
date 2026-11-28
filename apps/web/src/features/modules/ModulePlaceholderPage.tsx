/** Landing page for an enabled business module that has no implementation yet. */
import { getModule } from '@biz/shared';
import { Construction } from 'lucide-react';
import { Navigate, useParams } from 'react-router-dom';
import { Card, EmptyState, Forbidden, PageHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';

export function ModulePlaceholderPage() {
  const { key = '' } = useParams();
  const { can } = useAuth();
  const m = getModule(key);
  if (!m || m.key === 'core') return <Navigate to="/" replace />;
  if (!can(`${m.key}.module.view`)) return <Forbidden />;
  return (
    <div>
      <PageHeader title={m.name} description={m.description} />
      <Card>
        <EmptyState icon={<Construction className="h-6 w-6" />} title={`${m.name} is coming soon`} description="This module is registered and its access rules work, but its screens have not been built yet." />
      </Card>
    </div>
  );
}
