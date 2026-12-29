/** Public website shell: header with page links, Sign in and Sign up, and a footer. */
import clsx from 'clsx';
import { Menu, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth';

export const BRAND = 'PrintMyBill';

const LINKS = [
  { to: '/', label: 'Home', end: true },
  { to: '/features', label: 'Features' },
  { to: '/apps', label: 'Apps' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/contact', label: 'Contact us' },
];

export function Logo({ className }: { className?: string }) {
  return (
    <Link to="/" className={clsx('flex items-center gap-2', className)}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
          <path d="M9 7h6M9 11h6M9 15h3" />
        </svg>
      </span>
      <span className="text-lg font-bold tracking-tight text-slate-900">
        Print<span className="text-brand-600">My</span>Bill
      </span>
    </Link>
  );
}

export function SiteLayout({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  const navCls = ({ isActive }: { isActive: boolean }) =>
    clsx('rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900');

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end} className={navCls}>{l.label}</NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {me ? (
              <Link to={me.kind === 'platform' ? '/admin' : '/'} className="btn-primary">Open app</Link>
            ) : (
              <>
                <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:text-slate-900">Sign in</Link>
                <Link to="/signup" className="btn-primary">Start for FREE</Link>
              </>
            )}
          </div>
          <button type="button" className="rounded-lg p-2 text-slate-700 md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-slate-100 bg-white px-4 pb-4 md:hidden">
            <nav className="flex flex-col py-2">
              {LINKS.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} className={navCls}>{l.label}</NavLink>
              ))}
            </nav>
            {!me && (
              <div className="flex gap-2">
                <Link to="/login" className="btn-secondary flex-1">Sign in</Link>
                <Link to="/signup" className="btn-primary flex-1">Start for FREE</Link>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-100 bg-slate-50">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
          <div>
            <Logo />
            <p className="mt-3 text-sm text-slate-500">Simple billing, POS and business management for shops, salons and service businesses.</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Product</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li><Link to="/features" className="hover:text-slate-900">Features</Link></li>
              <li><Link to="/apps" className="hover:text-slate-900">Apps</Link></li>
              <li><Link to="/pricing" className="hover:text-slate-900">Pricing</Link></li>
              <li><Link to="/signup" className="hover:text-slate-900">Start free trial</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Company</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li><Link to="/contact" className="hover:text-slate-900">Contact us</Link></li>
              <li><Link to="/login" className="hover:text-slate-900">Sign in</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-200 py-4 text-center text-xs text-slate-500">© {new Date().getFullYear()} {BRAND}. All rights reserved.</div>
      </footer>
    </div>
  );
}

/** Centered card used by the sign up and verify pages. */
export function SiteCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <SiteLayout>
      <div className="mx-auto w-full max-w-md px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-sm text-slate-500">{footer}</div>}
      </div>
    </SiteLayout>
  );
}
