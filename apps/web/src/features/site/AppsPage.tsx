/**
 * Public Apps page: every app in a menu on the left, the chosen app's features on the right.
 * The list comes from the module registry, so a new app shows here by itself. Its features are
 * written below; an app that is still a placeholder shows as coming soon, without features.
 * The chosen app is in the address (/apps?app=loyalty). /apps/<key> belongs to the signed-in app.
 */
import { MODULES, type ModuleManifest } from '@biz/shared';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../../layout/icons';
import { SiteLayout } from './SiteLayout';

const DETAILS: Record<string, { intro: string; features: [title: string, text: string][] }> = {
  pos: {
    intro: 'Bill customers at the counter, print the receipt and see the day’s sales as they happen.',
    features: [
      ['Quick billing', 'Find services, products and packages by name, code or barcode. Favorites show first.'],
      ['80mm receipts', 'Print a clean thermal receipt, or open a recent bill and print it again.'],
      ['Split payments and tips', 'Take cash, card and your own payment types on one bill, with tips for staff on top.'],
      ['Discounts and open prices', 'Give a percentage or fixed discount, and type the price at the till for items you choose.'],
      ['Customers', 'Save a customer’s name and mobile number and find them again in seconds.'],
      ['Staff commission', 'Link each service to the staff member who did it and their commission is worked out for you.'],
      ['Cashier shifts', 'Cashiers open their day before selling and close it with their own report.'],
      ['Cash Book', 'Follow the drawer each day: opening cash, cash sales, money added, money taken out and closing.'],
      ['Reports', 'Sales, staff, commission, shift and daily reports, plus top items and busy hours.'],
    ],
  },
  loyalty: {
    intro: 'A digital stamp card for every customer, filled in by itself when you bill them.',
    features: [
      ['A stamp for every bill', 'Pick the customer on the bill and they get one stamp when it is completed.'],
      ['Your own rewards', 'You decide the stamps and the discount, for example 4 stamps for 50% off and 8 for a free bill.'],
      ['Discount at checkout', 'When a customer has enough stamps, the cashier can use the reward on the bill.'],
      ['Works with POS customers', 'Customers you add in POS Billing show here by themselves. Nothing to type twice.'],
      ['Stamp history', 'See how each customer earned and used their stamps, and correct a card with a reason.'],
      ['Cards that carry on', 'The top reward starts a new card, and any extra stamps carry over.'],
    ],
  },
  core: {
    intro: 'The base every account comes with: your business, your people and your price list.',
    features: [
      ['Company and branches', 'Keep your business details in one place and run one branch or many.'],
      ['Users and roles', 'Give owners, managers and cashiers access to only what they need.'],
      ['Services, products and packages', 'Build your price list with categories, and import it from Excel.'],
      ['Payment types', 'Set up the ways your customers pay.'],
      ['English, Arabic and Turkish', 'Each person can switch the language, with right-to-left screens for Arabic.'],
      ['Settings', 'Choose your currency, time zone, date format and password rules.'],
      ['Activity log', 'See who changed what, and who signed in and when.'],
    ],
  },
};

const isReady = (m: ModuleManifest) => !m.placeholder && m.status !== 'coming_soon';
const APPS = MODULES.filter((m) => m.status !== 'disabled');
// The business apps come first; the core platform, which every account has, closes the list.
const READY = APPS.filter(isReady).sort((a, b) => Number(a.status === 'core') - Number(b.status === 'core'));
const SOON = APPS.filter((m) => !isReady(m));

export function AppsPage() {
  const [params] = useSearchParams();
  const app = APPS.find((m) => m.key === params.get('app')) ?? READY[0];
  const menu = useRef<HTMLElement>(null);

  // On a phone the menu is a row that scrolls sideways: keep the chosen app in view.
  useEffect(() => {
    const row = menu.current;
    const el = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && el) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.clientWidth) / 2, behavior: 'smooth' });
  }, [app.key]);

  return (
    <SiteLayout>
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:pt-14">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Apps</h1>
        <p className="mt-3 max-w-2xl text-lg text-slate-600">Choose an app to see what it does for your business.</p>

        <div className="mt-8 lg:mt-10 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
          <nav ref={menu} aria-label="Apps" className="relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-4 lg:mx-0 lg:block lg:self-start lg:overflow-visible lg:p-0">
            <MenuGroup title="Available now" apps={READY} current={app.key} />
            <MenuGroup title="Coming soon" apps={SOON} current={app.key} className="lg:mt-6" />
          </nav>
          <AppDetails app={app} />
        </div>
      </div>
    </SiteLayout>
  );
}

function MenuGroup({ title, apps, current, className }: { title: string; apps: ModuleManifest[]; current: string; className?: string }) {
  if (!apps.length) return null;
  return (
    <div className={clsx('flex shrink-0 gap-2 lg:block', className)}>
      <h2 className="hidden px-3 pb-2 text-sm font-semibold text-slate-500 lg:block">{title}</h2>
      {apps.map((m) => {
        const on = m.key === current;
        return (
          <Link
            key={m.key}
            to={`/apps?app=${m.key}`}
            aria-current={on ? 'page' : undefined}
            className={clsx(
              'flex shrink-0 items-center gap-3 whitespace-nowrap rounded-lg border px-3 py-2.5 text-sm font-medium lg:border-transparent',
              on ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900',
            )}
          >
            <Icon name={m.icon} className={clsx('h-5 w-5 shrink-0', on ? 'text-brand-600' : 'text-slate-400')} />
            {m.name}
          </Link>
        );
      })}
    </div>
  );
}

function AppDetails({ app }: { app: ModuleManifest }) {
  const ready = isReady(app);
  const details = ready ? DETAILS[app.key] : undefined;
  return (
    <section aria-labelledby="app-name" className="mt-4 lg:mt-0 lg:min-h-[34rem] lg:border-l lg:border-slate-200 lg:pl-10">
      <div className="flex items-center gap-4">
        <span className={clsx('flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl', ready ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500')}>
          <Icon name={app.icon} className="h-7 w-7" />
        </span>
        <div>
          <h2 id="app-name" className="text-2xl font-bold text-slate-900">{app.name}</h2>
          <p className={clsx('text-sm font-medium', ready ? 'text-green-700' : 'text-slate-500')}>
            {app.status === 'core' ? 'Included in every account' : ready ? 'Available now' : 'Coming soon'}
          </p>
        </div>
      </div>
      <p className="mt-5 max-w-2xl text-lg text-slate-600">{details?.intro ?? app.description}</p>

      {details && (
        <ul className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {details.features.map(([title, text]) => (
            <li key={title} className="flex gap-3">
              <Check className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />
              <div>
                <h3 className="font-semibold text-slate-900">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!ready && <p className="mt-4 max-w-2xl text-slate-600">This app is not available yet. Tell us what your business needs from it.</p>}

      <div className="mt-10 flex flex-wrap gap-3">
        {ready ? (
          <>
            <Link to="/signup" className="btn-primary btn-lg">Start free trial</Link>
            <Link to="/pricing" className="btn-secondary btn-lg">See pricing</Link>
          </>
        ) : (
          <Link to="/contact" className="btn-primary btn-lg">Contact us</Link>
        )}
      </div>
    </section>
  );
}
