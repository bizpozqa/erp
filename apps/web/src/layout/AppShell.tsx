/** Main layout for company users: sidebar, header (logo, company, branch selector, notifications, profile), breadcrumbs, content. */
import { KeyRound, LifeBuoy, LogOut, Menu, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Alert, Avatar, Dropdown } from '../components/ui';
import { useAuth, useTenantMe } from '../lib/auth';
import { titleCase } from '../lib/format';
import { BranchSelector } from './BranchSelector';
import { DayCloseButton } from '../features/pos/Shift';
import { Breadcrumbs } from './Breadcrumbs';
import { NotificationsBell } from './Notifications';
import { Sidebar } from './Sidebar';

function CompanyMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {logoUrl ? (
        <img src={logoUrl} alt="" className="h-8 w-8 rounded-lg object-cover" />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">{name[0]}</span>
      )}
      <span className="truncate font-semibold text-slate-900">{name}</span>
    </div>
  );
}

export function AppShell() {
  const me = useTenantMe();
  const { logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  // Full-screen work pages (the POS till) hide the menu; the menu button brings it back.
  const focus = useLocation().pathname.startsWith('/apps/pos');
  return (
    <div className="min-h-screen">
      <Sidebar items={me.navigation} open={open} overlay={focus} onClose={() => setOpen(false)} header={<CompanyMark name={me.tenant.name} logoUrl={me.tenant.logoUrl} />} />
      <div className={focus ? undefined : 'lg:pl-64'}>
        <header className={clsx('sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:gap-3 sm:px-6', focus ? 'h-14' : 'h-16')}>
          <button className={clsx('-ml-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100', !focus && 'lg:hidden')} onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          {focus ? <span className="hidden truncate text-sm font-semibold text-slate-800 sm:inline">POS Billing</span> : <span className="hidden truncate text-sm font-medium text-slate-500 md:inline lg:hidden">{me.tenant.name}</span>}
          <BranchSelector />
          {focus && <DayCloseButton />}
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <NotificationsBell />
            <Dropdown
              trigger={
                <span className="flex items-center gap-2">
                  <Avatar name={me.user.fullName} src={me.user.avatarUrl} size="sm" />
                  <span className="hidden text-left sm:block">
                    <span className="block text-sm font-medium leading-tight text-slate-800">{me.user.fullName}</span>
                    <span className="block text-xs leading-tight text-slate-500">{me.user.isOwner ? 'Company Owner' : me.user.username}</span>
                  </span>
                </span>
              }
              items={[
                { label: 'My profile', icon: <UserRound className="h-4 w-4" />, onClick: () => nav('/profile') },
                { label: 'Change password', icon: <KeyRound className="h-4 w-4" />, onClick: () => nav('/change-password') },
                { label: 'Help & support', icon: <LifeBuoy className="h-4 w-4" />, onClick: () => nav('/support') },
                { label: 'Sign out', icon: <LogOut className="h-4 w-4" />, onClick: logout, danger: true },
              ]}
            />
          </div>
        </header>
        <main className={focus ? 'px-3 py-3 sm:px-4' : 'mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6'}>
          {me.restricted && (
            <div className="mb-4">
              <Alert tone="warning">Your subscription is {titleCase(me.subscriptionStatus).toLowerCase()}. Most features are paused until it is renewed. Contact the platform team to renew.</Alert>
            </div>
          )}
          {!focus && <Breadcrumbs nav={me.navigation} home="/" />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
