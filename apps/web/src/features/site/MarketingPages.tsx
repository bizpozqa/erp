/** Public pages: Home, Features, Pricing, Contact us. */
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, Building2, Check, Clock, CreditCard, Package, Printer, Receipt, ShieldCheck, Smartphone, Users, Wallet,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Field, Input, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { SiteLayout } from './SiteLayout';

const FEATURES = [
  { icon: Receipt, title: 'Fast billing & POS', text: 'Ring up services, products and packages in a few taps, split payments across cash and card, add tips and print or share the bill.' },
  { icon: Printer, title: 'Print your bills', text: 'Clean, professional receipts with your business name and details, ready for any receipt printer.' },
  { icon: Package, title: 'Services, products & packages', text: 'Keep your price list, categories and stock in one place. Your best sellers show up first at the till.' },
  { icon: Users, title: 'Staff & commission', text: 'Assign each sale to the staff member who served the customer and see their commission automatically.' },
  { icon: Clock, title: 'Cashier shifts', text: 'Open and close shifts, count the cash drawer and see exactly what was taken in during each shift.' },
  { icon: BarChart3, title: 'Reports & sales analysis', text: 'Daily sales, staff performance, payment types and trends, on your computer or your phone.' },
  { icon: Building2, title: 'Multiple branches', text: 'Run one shop or many. Switch between branches and compare how each one is doing.' },
  { icon: ShieldCheck, title: 'Roles & permissions', text: 'Owners, managers and cashiers each see only what they need. Every change is recorded in the activity log.' },
  { icon: Smartphone, title: 'Works on any device', text: 'Use it in the browser on a PC, tablet or phone, or install it as an app on your home screen.' },
  { icon: Wallet, title: 'Built for Qatar', text: 'Prices in QAR and Qatar time by default, with support for other currencies when you need them.' },
];

function Section({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`mx-auto max-w-6xl px-4 ${className}`}>{children}</section>;
}

function PageHero({ title, text }: { title: string; text: string }) {
  return (
    <div className="bg-gradient-to-b from-brand-50 to-white">
      <Section className="py-14 text-center sm:py-20">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">{title}</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">{text}</p>
      </Section>
    </div>
  );
}

function CtaBand() {
  return (
    <Section className="py-16">
      <div className="rounded-3xl bg-brand-600 px-6 py-12 text-center text-white sm:px-12">
        <h2 className="text-2xl font-bold sm:text-3xl">Ready to print your first bill?</h2>
        <p className="mx-auto mt-3 max-w-xl text-brand-100">Create your account in a minute. No credit card needed for the free trial.</p>
        <Link to="/signup" className="mt-6 inline-flex h-12 items-center rounded-lg bg-white px-6 text-base font-semibold text-brand-700 hover:bg-brand-50">Sign up free</Link>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- Home
export function HomePage() {
  return (
    <SiteLayout>
      <div className="bg-gradient-to-b from-brand-50 to-white">
        <Section className="grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-2">
          <div>
            <span className="inline-flex rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-700">Billing & POS for growing businesses</span>
            <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">Bills done right, every time.</h1>
            <p className="mt-5 text-lg text-slate-600">
              PrintMyBill is the simple way to bill customers, print receipts, track your staff and see your sales, for salons, shops and service businesses.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/signup" className="btn-primary btn-lg">Start free trial</Link>
              <Link to="/features" className="btn-secondary btn-lg">See features</Link>
            </div>
            <p className="mt-4 text-sm text-slate-500">No credit card needed. Set up in minutes.</p>
          </div>
          <ReceiptMock />
        </Section>
      </div>

      <Section className="py-16">
        <h2 className="text-center text-2xl font-bold text-slate-900 sm:text-3xl">Everything you need at the counter</h2>
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.slice(0, 6).map((f) => <FeatureCard key={f.title} {...f} />)}
        </div>
        <div className="mt-8 text-center">
          <Link to="/features" className="text-sm font-semibold text-brand-600 hover:underline">See all features →</Link>
        </div>
      </Section>

      <div className="bg-slate-50">
        <Section className="grid gap-8 py-16 sm:grid-cols-3">
          {[
            { n: '1', t: 'Sign up', d: 'Enter your business name and email, then verify your email and set your password.' },
            { n: '2', t: 'Add your price list', d: 'Add your services and products, your staff and your payment types.' },
            { n: '3', t: 'Start billing', d: 'Open a shift and print your first bill. Reports update as you sell.' },
          ].map((s) => (
            <div key={s.n}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{s.n}</span>
              <h3 className="mt-4 font-semibold text-slate-900">{s.t}</h3>
              <p className="mt-2 text-sm text-slate-600">{s.d}</p>
            </div>
          ))}
        </Section>
      </div>

      <CtaBand />
    </SiteLayout>
  );
}

function ReceiptMock() {
  const rows = [['Haircut & styling', '80.00'], ['Hair colour', '150.00'], ['Shampoo 250ml', '35.00']];
  return (
    <div className="mx-auto w-full max-w-sm rotate-1 rounded-2xl border border-slate-200 bg-white p-6 font-mono text-sm shadow-xl">
      <div className="text-center">
        <p className="font-bold text-slate-900">GLOW SALON</p>
        <p className="text-xs text-slate-500">West Bay, Doha · Tel 4400 0000</p>
        <p className="mt-2 text-xs text-slate-500">Bill #000127 · Shift 3 · Cashier: Mona</p>
      </div>
      <div className="my-4 border-t border-dashed border-slate-300" />
      {rows.map(([n, p]) => (
        <div key={n} className="flex justify-between py-1 text-slate-700"><span>{n}</span><span>{p}</span></div>
      ))}
      <div className="my-4 border-t border-dashed border-slate-300" />
      <div className="flex justify-between font-bold text-slate-900"><span>TOTAL (QAR)</span><span>265.00</span></div>
      <div className="mt-1 flex justify-between text-xs text-slate-500"><span>Card</span><span>265.00</span></div>
      <p className="mt-5 text-center text-xs text-slate-500">Thank you for visiting!</p>
    </div>
  );
}

function FeatureCard({ icon: Icon, title, text }: { icon: typeof Receipt; title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Icon className="h-5 w-5" /></span>
      <h3 className="mt-4 font-semibold text-slate-900">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}

// ---------------------------------------------------------------- Features
export function FeaturesPage() {
  return (
    <SiteLayout>
      <PageHero title="Features" text="Everything you need to bill customers, manage your team and understand your business, in one simple app." />
      <Section className="py-12">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => <FeatureCard key={f.title} {...f} />)}
          <FeatureCard icon={CreditCard} title="Flexible payments" text="Cash, card and your own payment types. Split one bill across several payments." />
          <FeatureCard icon={ShieldCheck} title="Secure by design" text="Your data is kept separate from every other business, with sign-in protection and a full audit trail." />
        </div>
      </Section>
      <CtaBand />
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Pricing
interface PublicPlan {
  id: string; name: string; code: string; description: string | null; monthlyPrice: string; annualPrice: string;
  maxBranches: number; maxUsers: number; trialDays: number; modules: string[];
}

const money = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

export function PricingPage() {
  const [annual, setAnnual] = useState(false);
  const plans = useQuery({ queryKey: ['public-plans'], queryFn: () => api.get<{ items: PublicPlan[] }>('/api/public/plans') });
  const items = plans.data?.items ?? [];
  // Highlight the Trial plan (then Business) when there is one; otherwise the middle paid plan.
  const paid = items.filter((p) => Number(p.monthlyPrice) > 0);
  const popular = (items.find((p) => p.code === 'TRIAL') ?? items.find((p) => p.code === 'BUSINESS') ?? (paid.length >= 3 ? paid[1] : null))?.id ?? null;
  const cols = items.length >= 4 ? 'sm:grid-cols-2 lg:grid-cols-4 max-w-6xl' : items.length === 3 ? 'lg:grid-cols-3 max-w-5xl' : 'sm:grid-cols-2 max-w-5xl';

  return (
    <SiteLayout>
      <PageHero title="Simple, honest pricing" text="Start with a free trial. Pick the plan that fits when you're ready. Upgrade or downgrade any time." />
      <Section className="pb-16">
        <div className="flex justify-center">
          <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 text-sm font-medium">
            <button type="button" onClick={() => setAnnual(false)} className={`rounded-full px-4 py-1.5 ${!annual ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Monthly</button>
            <button type="button" onClick={() => setAnnual(true)} className={`rounded-full px-4 py-1.5 ${annual ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Yearly</button>
          </div>
        </div>
        {plans.isLoading ? (
          <div className="py-16"><Spinner /></div>
        ) : !items.length ? (
          <p className="py-16 text-center text-slate-500">Plans are being updated. <Link to="/contact" className="text-brand-600 hover:underline">Contact us</Link> for a quote.</p>
        ) : (
          <div className={`mx-auto mt-10 grid gap-6 ${cols}`}>
            {items.map((p) => (
              <div key={p.id} className={`relative flex flex-col rounded-2xl border bg-white p-6 ${p.id === popular ? 'border-brand-600 shadow-lg ring-1 ring-brand-600' : 'border-slate-200'}`}>
                {p.id === popular && <span className="absolute -top-3 left-6 rounded-full bg-brand-600 px-3 py-0.5 text-xs font-semibold text-white">Most popular</span>}
                <h3 className="text-lg font-semibold text-slate-900">{p.name}</h3>
                {p.description && <p className="mt-1 text-sm text-slate-500">{p.description}</p>}
                <p className="mt-5">
                  <span className="text-sm font-medium text-slate-500">QAR </span>
                  <span className="text-4xl font-bold text-slate-900">{money(annual ? p.annualPrice : p.monthlyPrice)}</span>
                  <span className="text-sm text-slate-500"> / {annual ? 'year' : 'month'}</span>
                </p>
                <ul className="mt-6 flex-1 space-y-2 text-sm text-slate-700">
                  <Li>{Number(p.monthlyPrice) === 0 ? `Free for ${p.trialDays} days` : p.trialDays > 0 ? `${p.trialDays}-day free trial` : 'Start right away'}</Li>
                  <Li>Up to {p.maxBranches} {p.maxBranches === 1 ? 'branch' : 'branches'}</Li>
                  <Li>Up to {p.maxUsers} users</Li>
                  {p.modules.map((m) => <Li key={m}>{m}</Li>)}
                  <Li>Reports, roles and activity log</Li>
                </ul>
                <Link to="/signup" className={`mt-6 ${p.id === popular ? 'btn-primary' : 'btn-secondary'}`}>Start free trial</Link>
              </div>
            ))}
          </div>
        )}
        <p className="mt-8 text-center text-sm text-slate-500">Every new account starts on a free trial. Need something custom? <Link to="/contact" className="text-brand-600 hover:underline">Talk to us</Link>.</p>
      </Section>
    </SiteLayout>
  );
}

function Li({ children }: { children: ReactNode }) {
  return <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />{children}</li>;
}

// ---------------------------------------------------------------- Contact us
export function ContactPage() {
  const [sent, setSent] = useState<string | null>(null);
  const f = useForm({ name: '', email: '', phone: '', message: '' });
  const onSubmit = f.submit(async (v) => {
    const r = await api.post<{ message: string }>('/api/public/contact', v);
    setSent(r.message);
  });
  return (
    <SiteLayout>
      <PageHero title="Contact us" text="Questions about PrintMyBill, pricing or setting up your business? Send us a message and we'll get back to you." />
      <Section className="pb-16">
        <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {sent ? (
            <Alert tone="success">{sent}</Alert>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Your name" error={f.errors.name} required>
                  <Input {...f.bind('name')} autoComplete="name" />
                </Field>
                <Field label="Phone" error={f.errors.phone}>
                  <Input {...f.bind('phone')} type="tel" autoComplete="tel" />
                </Field>
              </div>
              <Field label="Email" error={f.errors.email} required>
                <Input {...f.bind('email')} type="email" autoComplete="email" />
              </Field>
              <Field label="Message" error={f.errors.message} required>
                <Textarea {...f.bind('message')} rows={5} />
              </Field>
              <Button type="submit" className="w-full" loading={f.submitting}>Send message</Button>
            </form>
          )}
        </div>
      </Section>
    </SiteLayout>
  );
}
