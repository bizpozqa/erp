/**
 * Routes. Every page is wrapped in <Guard perm=...> so a user who types a URL they may not
 * open sees an access-denied page. (The API enforces the same rules independently.)
 */
import { LOYALTY, P, PLATFORM_PERMISSIONS as PP, POS } from '@biz/shared';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Forbidden, Spinner } from './components/ui';
import { ActivityAuditPage } from './features/activity/AuditLogsPage';
import { LoginHistoryPage } from './features/activity/LoginHistoryPage';
import { ChangePasswordPage } from './features/auth/ChangePasswordPage';
import { ForgotPasswordPage, ResetPasswordPage } from './features/auth/PasswordResetPages';
import { LoginPage } from './features/auth/LoginPage';
import { PlatformLoginPage } from './features/auth/PlatformLoginPage';
import { BranchDetailPage } from './features/branches/BranchDetailPage';
import { BranchesPage } from './features/branches/BranchesPage';
import { CompanyProfilePage } from './features/company/CompanyProfilePage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { MasterDataPage } from './features/masters/MasterDataPage';
import { ModuleConfigPage } from './features/modules/ModuleConfigPage';
import { ModuleOverviewPage } from './features/modules/ModuleOverviewPage';
import { ModulePlaceholderPage } from './features/modules/ModulePlaceholderPage';
import { AppsPage } from './features/site/AppsPage';
import { ContactPage, FeaturesPage, HomePage, PricingPage } from './features/site/MarketingPages';
import { SignupPage, VerifyEmailPage } from './features/site/SignupPages';
import { PosPage } from './features/pos/PosPage';
import { MySalesPage } from './features/pos/MySalesPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { CashBookPage } from './features/cashbook/CashBookPage';
import { LoyaltyPage } from './features/loyalty/LoyaltyPage';
import { AppsAdminPage } from './features/platform/AppsAdminPage';
import { PlatformAuditPage } from './features/platform/PlatformAuditPage';
import { PlatformDashboardPage } from './features/platform/PlatformDashboardPage';
import { GlobalUsersPage } from './features/platform/GlobalUsersPage';
import { PlansPage } from './features/platform/PlansPage';
import { PlatformNotificationsPage } from './features/platform/PlatformNotificationsPage';
import { PlatformSettingsPage } from './features/platform/PlatformSettingsPage';
import { SubscriptionsAdminPage } from './features/platform/SubscriptionsAdminPage';
import { SupportRequestsPage } from './features/platform/SupportRequestsPage';
import { SystemLogsPage } from './features/platform/SystemLogsPage';
import { TenantCreatePage } from './features/platform/TenantCreatePage';
import { TenantDetailPage } from './features/platform/TenantDetailPage';
import { TenantsPage } from './features/platform/TenantsPage';
import { TenantStatusPage } from './features/platform/TenantStatusPage';
import { ProfilePage } from './features/profile/ProfilePage';
import { RoleEditorPage } from './features/roles/RoleEditorPage';
import { RolesPage } from './features/roles/RolesPage';
import { GeneralSettingsPage, LocalizationSettingsPage, SecuritySettingsPage } from './features/settings/SettingsPages';
import { CurrentPlanPage, SubscriptionDetailsPage } from './features/subscription/SubscriptionPages';
import { SupportPage } from './features/support/SupportPage';
import { UserDetailPage } from './features/users/UserDetailPage';
import { UsersPage } from './features/users/UsersPage';
import { AppShell } from './layout/AppShell';
import { PlatformShell } from './layout/PlatformShell';
import { useAuth } from './lib/auth';
import { PUBLIC_SITE } from './lib/site';

function Guard({ perm, children }: { perm?: string; children: ReactNode }) {
  const { can } = useAuth();
  if (perm && !can(perm)) return <Forbidden />;
  return <>{children}</>;
}

function RequireTenant() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  // On printmybill.com, visitors who are not signed in see the public website's home page at "/".
  if (!me) return PUBLIC_SITE && loc.pathname === '/' ? <HomePage /> : <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (me.kind !== 'user') return <Navigate to="/admin" replace />;
  if (me.user.mustChangePassword && loc.pathname !== '/change-password') return <Navigate to="/change-password" replace />;
  return <AppShell />;
}

function RequirePlatform() {
  const { me, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/admin/login" replace />;
  if (me.kind !== 'platform') return <Navigate to="/" replace />;
  return <PlatformShell />;
}

function PublicOnly({ children, platform }: { children: ReactNode; platform?: boolean }) {
  const { me, loading } = useAuth();
  if (loading) return <Spinner />;
  if (me) return <Navigate to={me.kind === 'platform' ? '/admin' : '/'} replace />;
  return <>{children}</>;
}

/** Restricted owners (expired subscription) land on the subscription page. */
function Home() {
  const { me, can } = useAuth();
  if (me?.kind === 'user' && me.restricted) return <Navigate to="/subscription/details" replace />;
  // Staff without the dashboard (e.g. cashiers) start on the POS till.
  if (me?.kind === 'user' && !can(P.dashboard.view) && can('pos.module.view')) return <Navigate to="/apps/pos" replace />;
  return <Guard perm={P.dashboard.view}>{can(P.dashboard.view) ? <DashboardPage /> : null}</Guard>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {PUBLIC_SITE && (
        <>
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/apps" element={<AppsPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/singup" element={<Navigate to="/signup" replace />} />
        </>
      )}
      <Route path="/admin/login" element={<PublicOnly platform><PlatformLoginPage /></PublicOnly>} />

      <Route path="/admin" element={<RequirePlatform />}>
        <Route index element={<Guard perm={PP.dashboard}><PlatformDashboardPage /></Guard>} />
        <Route path="tenants" element={<Guard perm={PP.tenantsView}><TenantsPage /></Guard>} />
        <Route path="tenants/new" element={<Guard perm={PP.tenantsManage}><TenantCreatePage /></Guard>} />
        <Route path="tenants/status" element={<Guard perm={PP.tenantsView}><TenantStatusPage /></Guard>} />
        <Route path="tenants/:id" element={<Guard perm={PP.tenantsView}><TenantDetailPage /></Guard>} />
        <Route path="subscriptions" element={<Guard perm={PP.subscriptionsView}><SubscriptionsAdminPage /></Guard>} />
        <Route path="plans" element={<Guard perm={PP.plansView}><PlansPage /></Guard>} />
        <Route path="apps" element={<Guard perm={PP.appsView}><AppsAdminPage /></Guard>} />
        <Route path="users" element={<Guard perm={PP.usersView}><GlobalUsersPage /></Guard>} />
        <Route path="settings" element={<Guard perm={PP.settingsView}><PlatformSettingsPage /></Guard>} />
        <Route path="system-logs" element={<Guard perm={PP.logsView}><SystemLogsPage /></Guard>} />
        <Route path="audit" element={<Guard perm={PP.auditView}><PlatformAuditPage /></Guard>} />
        <Route path="notifications" element={<Guard perm={PP.notificationsSend}><PlatformNotificationsPage /></Guard>} />
        <Route path="support" element={<Guard perm={PP.supportView}><SupportRequestsPage /></Guard>} />
        <Route path="change-password" element={<ChangePasswordPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>

      <Route path="/" element={<RequireTenant />}>
        <Route index element={<Home />} />
        <Route path="business/company" element={<Guard perm={P.company.view}><CompanyProfilePage /></Guard>} />
        <Route path="business/branches" element={<Guard perm={P.branches.view}><BranchesPage /></Guard>} />
        <Route path="business/branches/:id" element={<Guard perm={P.branches.view}><BranchDetailPage /></Guard>} />
        <Route path="access/users" element={<Guard perm={P.users.view}><UsersPage /></Guard>} />
        <Route path="access/users/:id" element={<Guard perm={P.users.view}><UserDetailPage /></Guard>} />
        <Route path="access/roles" element={<Guard perm={P.roles.view}><RolesPage /></Guard>} />
        <Route path="access/roles/:id" element={<Guard perm={P.roles.view}><RoleEditorPage /></Guard>} />
        <Route path="masters" element={<MasterDataPage />} />
        <Route path="masters/:tab" element={<MasterDataPage />} />
        <Route path="modules" element={<ModuleOverviewPage />} />
        <Route path="modules/configuration" element={<Guard perm={P.modules.configure}><ModuleConfigPage /></Guard>} />
        <Route path="apps/pos" element={<PosPage />} />
        <Route path="my-sales" element={<Guard perm={POS.open}><MySalesPage /></Guard>} />
        <Route path="apps/loyalty" element={<Guard perm={LOYALTY.view}><LoyaltyPage tab="customers" /></Guard>} />
        <Route path="apps/loyalty/settings" element={<Guard perm={LOYALTY.view}><LoyaltyPage tab="settings" /></Guard>} />
        <Route path="apps/:key" element={<ModulePlaceholderPage />} />
        <Route path="reports" element={<Navigate to="/reports/sales" replace />} />
        <Route path="reports/sales" element={<Guard perm={POS.reports}><ReportsPage tab="sales" /></Guard>} />
        <Route path="reports/staff" element={<Guard perm={POS.reports}><ReportsPage tab="staff" /></Guard>} />
        <Route path="reports/analysis" element={<Guard perm={POS.reports}><ReportsPage tab="analysis" /></Guard>} />
        <Route path="reports/commission" element={<Guard perm={POS.reports}><ReportsPage tab="commission" /></Guard>} />
        <Route path="reports/shifts" element={<Guard perm={POS.reports}><ReportsPage tab="shifts" /></Guard>} />
        <Route path="reports/daily" element={<Guard perm={POS.reports}><ReportsPage tab="daily" /></Guard>} />
        <Route path="reports/business-day" element={<Guard perm={POS.reports}><ReportsPage tab="business-day" /></Guard>} />
        <Route path="reports/canceled" element={<Guard perm={POS.reports}><ReportsPage tab="canceled" /></Guard>} />
        <Route path="cashbook" element={<Guard perm={POS.cashbook}><CashBookPage /></Guard>} />
        <Route path="settings/general" element={<Guard perm={P.settingsGeneral.view}><GeneralSettingsPage /></Guard>} />
        <Route path="settings/localization" element={<Guard perm={P.settingsLocalization.view}><LocalizationSettingsPage /></Guard>} />
        <Route path="settings/security" element={<Guard perm={P.settingsSecurity.view}><SecuritySettingsPage /></Guard>} />
        <Route path="subscription/plan" element={<Guard perm={P.subscription.view}><CurrentPlanPage /></Guard>} />
        <Route path="subscription/details" element={<Guard perm={P.subscription.view}><SubscriptionDetailsPage /></Guard>} />
        <Route path="activity/audit" element={<Guard perm={P.audit.view}><ActivityAuditPage /></Guard>} />
        <Route path="activity/logins" element={<Guard perm={P.loginHistory.view}><LoginHistoryPage /></Guard>} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="change-password" element={<ChangePasswordPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
