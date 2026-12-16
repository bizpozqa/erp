import type { NavItem } from '@biz/shared';
import { ChevronRight } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useT } from '../lib/i18n';

/** Finds the nav trail for the current path (longest matching prefix). */
function trail(items: NavItem[], path: string, parents: NavItem[] = []): NavItem[] | null {
  let best: NavItem[] | null = null;
  for (const item of items) {
    if (item.children) {
      const t = trail(item.children, path, [...parents, item]);
      if (t && (!best || t.at(-1)!.path!.length > best.at(-1)!.path!.length)) best = t;
    } else if (item.path && (path === item.path || (item.path !== '/' && item.path !== '/admin' && path.startsWith(item.path + '/')))) {
      if (!best || item.path.length > best.at(-1)!.path!.length) best = [...parents, item];
    }
  }
  return best;
}

export function Breadcrumbs({ nav, home }: { nav: NavItem[]; home: string }) {
  const { pathname } = useLocation();
  const tr = useT();
  const t = trail(nav, pathname) ?? [];
  const leaf = t.at(-1);
  const extra = leaf?.path && pathname !== leaf.path ? tr('Details') : null;
  if (pathname === home) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-slate-500">
      <Link to={home} className="hover:text-slate-700">{tr('Home')}</Link>
      {t.map((i) => (
        <span key={i.key} className="flex items-center gap-1">
          <ChevronRight className="h-3 w-3 rtl:rotate-180" />
          {i.path && (extra || i !== leaf) ? <Link to={i.path} className="hover:text-slate-700">{tr(i.label)}</Link> : <span className={i === leaf ? 'text-slate-700' : ''}>{tr(i.label)}</span>}
        </span>
      ))}
      {extra && (
        <span className="flex items-center gap-1">
          <ChevronRight className="h-3 w-3 rtl:rotate-180" />
          <span className="text-slate-700">{extra}</span>
        </span>
      )}
    </nav>
  );
}
