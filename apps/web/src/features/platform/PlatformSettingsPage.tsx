import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Button, Card, Checkbox, ErrorState, Field, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useForm } from '../../lib/form';

export function PlatformSettingsPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['platform', 'settings'], queryFn: () => api.get('/api/platform/settings') });
  const f = useForm({ platformName: '', supportEmail: '', supportPhone: '', defaultTrialDays: 14, allowSelfSignup: false, maintenanceMessage: '' });
  useEffect(() => {
    if (q.data) f.setValues({ ...q.data, supportPhone: q.data.supportPhone ?? '', maintenanceMessage: q.data.maintenanceMessage ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const d = !can(PP.settingsEdit);
  return (
    <div className="max-w-2xl">
      <PageHeader title="Platform settings" />
      <Card>
        <form onSubmit={f.submit((v) => api.put('/api/platform/settings', v), 'Settings saved')} className="space-y-4">
          <Field label="Platform name" error={f.errors.platformName}><Input {...f.bind('platformName')} disabled={d} /></Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Support email" error={f.errors.supportEmail}><Input {...f.bind('supportEmail')} disabled={d} /></Field>
            <Field label="Support phone"><Input {...f.bind('supportPhone')} disabled={d} /></Field>
          </div>
          <Field label="Default trial (days)" error={f.errors.defaultTrialDays}><Input type="number" value={f.values.defaultTrialDays} onChange={(e) => f.set('defaultTrialDays', Number(e.target.value))} disabled={d} /></Field>
          <Checkbox label="Allow companies to sign up on their own" description="Self-signup screens come later; this stores the preference." checked={f.values.allowSelfSignup} onChange={(v) => f.set('allowSelfSignup', v)} disabled={d} />
          <Field label="Maintenance message" help="Shown to users during planned maintenance."><Textarea {...f.bind('maintenanceMessage')} disabled={d} /></Field>
          {!d && <Button type="submit" loading={f.submitting}>Save settings</Button>}
        </form>
      </Card>
    </div>
  );
}
