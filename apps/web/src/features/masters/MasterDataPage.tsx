/**
 * Masters: one page with a tab each for Products, Services, Packages and Users.
 * Each tab has its own address (/masters/products, …) so the sidebar can link to it.
 */
import { P } from '@biz/shared';
import { Navigate, useParams } from 'react-router-dom';
import { Forbidden, PageHeader, Tabs } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { UsersPage } from '../users/UsersPage';
import { CATALOG } from './catalogConfig';
import { CatalogTab } from './CatalogTab';

const TABS = [
  { key: 'products', label: 'Products', perm: P.products.view },
  { key: 'services', label: 'Services', perm: P.services.view },
  { key: 'packages', label: 'Packages', perm: P.packages.view },
  { key: 'users', label: 'Users', perm: P.users.view },
] as const;

export function MasterDataPage() {
  const { can } = useAuth();
  const { tab } = useParams();
  const visible = TABS.filter((t) => can(t.perm));
  const current = visible.find((t) => t.key === tab);
  if (!visible.length) return <Forbidden />;
  if (!current) return <Navigate to={`/masters/${visible[0].key}`} replace />;
  return (
    <div>
      <PageHeader title="Master data" description="Add, edit and remove the products, services, packages and users your company works with." />
      <Tabs tabs={visible.map((t) => ({ to: `/masters/${t.key}`, label: t.label }))} />
      {current.key === 'products' && <CatalogTab key="product" config={CATALOG.product} />}
      {current.key === 'services' && <CatalogTab key="service" config={CATALOG.service} />}
      {current.key === 'packages' && <CatalogTab key="package" config={CATALOG.package} />}
      {current.key === 'users' && <UsersPage embedded />}
    </div>
  );
}
