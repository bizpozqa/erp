/** General, localization and security settings. Each page loads, edits and saves one section. */
import { P } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Button, Card, Checkbox, ErrorState, Field, Input, PageHeader, Select, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useForm } from '../../lib/form';
import { CURRENCIES, TIMEZONES } from '../../lib/options';

function SettingsForm<T extends Record<string, any>>({ section, title, description, editPerm, initial, children, cards }: {
  section: string; title: string; description: string; editPerm: string; initial: T;
  /** The children draw their own cards; the Save button goes under them. */
  cards?: boolean;
  children: (f: ReturnType<typeof useForm<T>>, disabled: boolean) => ReactNode;
}) {
  const { can, refresh } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings', section], queryFn: () => api.get<T>(`/api/settings/${section}`) });
  const f = useForm<T>(initial);
  useEffect(() => {
    if (q.data) f.setValues({ ...initial, ...q.data });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const disabled = !can(editPerm);
  const save = f.submit(async (v) => {
    await api.put(`/api/settings/${section}`, v);
    await qc.invalidateQueries({ queryKey: ['settings', section] });
    await refresh();
  }, 'Settings saved');
  return (
    <div className="max-w-2xl">
      <PageHeader title={title} description={description} />
      {cards ? (
        <form onSubmit={save} className="space-y-4">
          {children(f, disabled)}
          {!disabled && <Button type="submit" loading={f.submitting}>Save settings</Button>}
        </form>
      ) : (
        <Card>
          <form onSubmit={save} className="space-y-4">
            {children(f, disabled)}
            {!disabled && <Button type="submit" loading={f.submitting}>Save settings</Button>}
          </form>
        </Card>
      )}
    </div>
  );
}

export function GeneralSettingsPage() {
  return (
    <SettingsForm cards section="general" title="General settings" description="Display preferences for everyone in your company." editPerm={P.settingsGeneral.edit} initial={{ dateFormat: 'DD/MM/YYYY', timeFormat: '24h', weekStart: 'monday', defaultPageSize: '20', tipDefault: 'shared' }}>
      {(f, d) => (
        <>
          <Card>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Date format"><Select {...f.bind('dateFormat')} disabled={d}><option>DD/MM/YYYY</option><option>MM/DD/YYYY</option><option>YYYY-MM-DD</option></Select></Field>
              <Field label="Time format"><Select {...f.bind('timeFormat')} disabled={d}><option value="24h">24-hour</option><option value="12h">12-hour</option></Select></Field>
              <Field label="Week starts on"><Select {...f.bind('weekStart')} disabled={d}><option value="monday">Monday</option><option value="sunday">Sunday</option><option value="saturday">Saturday</option></Select></Field>
              <Field label="Rows per page"><Select value={String(f.values.defaultPageSize)} onChange={(e) => f.set('defaultPageSize', e.target.value)} disabled={d}>{[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
            </div>
          </Card>
          <Card>
            <h2 className="mb-1 text-base font-semibold text-slate-900">Tips settings</h2>
            <p className="mb-4 text-sm text-slate-500">Who a tip goes to when the cashier adds one on POS Billing. The cashier can still change it on each bill.</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Tips type by default">
                <Select {...f.bind('tipDefault')} disabled={d}>
                  <option value="shared">Share to all</option>
                  <option value="logged">Logged staff</option>
                </Select>
              </Field>
            </div>
          </Card>
        </>
      )}
    </SettingsForm>
  );
}

export function LocalizationSettingsPage() {
  return (
    <SettingsForm section="localization" title="Localization" description="Language, currency, time zone and number format." editPerm={P.settingsLocalization.edit} initial={{ language: 'en', currency: 'USD', timezone: 'UTC', numberFormat: '1,234.56', country: '' }}>
      {(f, d) => (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Language" help="More languages can be added later."><Select {...f.bind('language')} disabled={d}><option value="en">English</option></Select></Field>
          <Field label="Country"><Input {...f.bind('country')} disabled={d} /></Field>
          <Field label="Currency"><Select {...f.bind('currency')} disabled={d}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Time zone"><Select {...f.bind('timezone')} disabled={d}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Number format"><Select {...f.bind('numberFormat')} disabled={d}><option>1,234.56</option><option>1.234,56</option><option>1 234,56</option><option>1,23,456.78</option></Select></Field>
        </div>
      )}
    </SettingsForm>
  );
}

export function SecuritySettingsPage() {
  return (
    <SettingsForm section="security" title="Security settings" description="Password rules, sign-in protection and session length." editPerm={P.settingsSecurity.edit} initial={{ passwordMinLength: 8, passwordRequireMixed: false, sessionTimeoutMinutes: 480, maxLoginAttempts: 5, lockoutMinutes: 15 }}>
      {(f, d) => (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Minimum password length" error={f.errors.passwordMinLength}><Input type="number" min={8} value={f.values.passwordMinLength} onChange={(e) => f.set('passwordMinLength', Number(e.target.value))} disabled={d} /></Field>
          <Field label="Sign out after inactivity (minutes)" error={f.errors.sessionTimeoutMinutes}><Input type="number" min={5} value={f.values.sessionTimeoutMinutes} onChange={(e) => f.set('sessionTimeoutMinutes', Number(e.target.value))} disabled={d} /></Field>
          <Field label="Failed attempts before lockout" error={f.errors.maxLoginAttempts}><Input type="number" min={3} value={f.values.maxLoginAttempts} onChange={(e) => f.set('maxLoginAttempts', Number(e.target.value))} disabled={d} /></Field>
          <Field label="Lockout length (minutes)" error={f.errors.lockoutMinutes}><Input type="number" min={1} value={f.values.lockoutMinutes} onChange={(e) => f.set('lockoutMinutes', Number(e.target.value))} disabled={d} /></Field>
          <div className="sm:col-span-2"><Checkbox label="Require upper and lower case letters and a number" checked={!!f.values.passwordRequireMixed} onChange={(v) => f.set('passwordRequireMixed', v)} disabled={d} /></div>
        </div>
      )}
    </SettingsForm>
  );
}
