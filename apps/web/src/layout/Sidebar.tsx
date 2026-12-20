/**
 * Sidebar built from the navigation tree returned by the server, which already contains only
 * the entries this user may open.
 */
import type { NavItem } from '@biz/shared';
import clsx from 'clsx';
import { ChevronDown, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from './icons';

function isActivePath(item: NavItem, path: string): boolean {
  if (item.path) return item.path === '/' || item.path === '/admin' ? path === item.path : path === item.path || path.startsWith(item.path + '/');
  return !!item.children?.some((c) => isActivePath(c, path));
}

function Group({ item, onNavigate, tr }: { item: NavItem; onNavigate: () => void; tr: (s: string) => string }) {
  const { pathname } = useLocation();
  const active = isActivePath(item, pathname);
  const [open, setOpen] = useState(active);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', active ? 'text-slate-900' : 'text-slate-600 hover:bg-slate-100')}
        aria-expanded={open || active}
      >
        <Icon name={item.icon} />
        <span className="flex-1 text-start">{tr(item.label)}</span>
        <ChevronDown className={clsx('h-4 w-4 text-slate-400 transition-transform', (open || active) && 'rotate-180')} />
      </button>
      {(open || active) && (
        <ul className="mb-1 ms-5 mt-0.5 space-y-0.5 border-s border-slate-200 ps-3">
          {item.children!.map((c) => (
            <li key={c.key}>
              <Leaf item={c} onNavigate={onNavigate} tr={tr} nested />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Leaf({ item, onNavigate, nested, tr }: { item: NavItem; onNavigate: () => void; nested?: boolean; tr: (s: string) => string }) {
  const { pathname } = useLocation();
  const active = isActivePath(item, pathname) && !(item.path === '/modules' && pathname.startsWith('/modules/configuration')) && !(item.path === '/admin/tenants' && /^\/admin\/tenants\/(new|status)/.test(pathname));
  return (
    <NavLink
      to={item.path!}
      onClick={onNavigate}
      className={clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm', active ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-100', nested && 'py-1.5')}
    >
      {!nested && <Icon name={item.icon} />}
      {tr(item.label)}
    </NavLink>
  );
}

/** overlay: the menu stays hidden at every screen size and slides in from the menu button (used on full-screen pages like POS). */
export function Sidebar({ items, header, open, onClose, overlay = false, closeLabel = 'Close menu', translate = (s) => s }: { items: NavItem[]; header: React.ReactNode; open: boolean; onClose: () => void; overlay?: boolean; closeLabel?: string; translate?: (s: string) => string }) {
  return (
    <>
      {open && <div className={clsx('fixed inset-0 z-30 bg-slate-900/60 backdrop-blur-sm', !overlay && 'lg:hidden')} onClick={onClose} />}
      <aside className={clsx(// Phones: the menu fills the screen so nothing behind it shows through.
        'fixed inset-y-0 start-0 z-40 flex w-full flex-col border-e border-slate-200 bg-white transition-transform sm:w-64', !overlay && 'lg:translate-x-0 rtl:lg:translate-x-0', open ? 'translate-x-0 shadow-xl' : '-translate-x-full rtl:translate-x-full')}>
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4">
          {header}
          <button type="button" onClick={onClose} aria-label={closeLabel} className={clsx('rounded-lg p-2 text-slate-500 hover:bg-slate-100', !overlay && 'lg:hidden')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Main">
          <ul className="space-y-0.5">
            {items.map((item, i) => [
              i > 0 && (item.section ?? 1) !== (items[i - 1].section ?? 1) && <li key={`${item.key}-divider`} role="separator" className="!my-3 border-t border-slate-200" />,
              item.children ? (
                <Group key={item.key} item={item} onNavigate={onClose} tr={translate} />
              ) : (
                <li key={item.key}>
                  <Leaf item={item} onNavigate={onClose} tr={translate} />
                </li>
              ),
            ])}
          </ul>
        </nav>
      </aside>
    </>
  );
}
