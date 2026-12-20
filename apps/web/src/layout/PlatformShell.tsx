/** Layout for platform (SaaS owner) staff. */
import { KeyRound, LogOut, Menu, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Avatar, Dropdown } from '../components/ui';
import { useAuth, type PlatformMe } from '../lib/auth';
import { titleCase } from '../lib/format';
import { Breadcrumbs } from './Breadcrumbs';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Sidebar } from './Sidebar';
import { useDomTranslation, useLang, useT } from '../lib/i18n';

export function PlatformShell() {
  const { me, logout } = useAuth();
  const p = me as PlatformMe;
  const nav = useNavigate();
  const t = useT();
  useDomTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen">
      <Sidebar
        items={p.navigation}
        closeLabel={t('Close menu')}
        translate={t}
        open={open}
        onClose={() => setOpen(false)}
        header={
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white"><ShieldCheck className="h-4 w-4" /></span>
            <span>
              <span className="block font-semibold leading-tight text-slate-900">Biz ERP</span>
              <span className="block text-xs leading-tight text-slate-500">{t('Platform admin')}</span>
            </span>
          </div>
        }
      />
      <div className="lg:ps-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button className="-ms-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label={t('Open menu')}>
            <Menu className="h-5 w-5" />
          </button>
          <LanguageSwitcher />
          <div className="ms-auto">
            <Dropdown
              trigger={
                <span className="flex items-center gap-2">
                  <Avatar name={p.user.fullName} size="sm" />
                  <span className="hidden text-start sm:block">
                    <span className="block text-sm font-medium leading-tight text-slate-800">{p.user.fullName}</span>
                    <span className="block text-xs leading-tight text-slate-500">{titleCase(p.user.role)}</span>
                  </span>
                </span>
              }
              items={[
                { label: t('Change password'), icon: <KeyRound className="h-4 w-4" />, onClick: () => nav('/admin/change-password') },
                { label: t('Sign out'), icon: <LogOut className="h-4 w-4" />, onClick: logout, danger: true },
              ]}
            />
          </div>
        </header>
        <main key={lang} className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
          <Breadcrumbs nav={p.navigation} home="/admin" />
          <Outlet />
        </main>
      </div>
    </div>
  );
}
