import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, DataTable, EmptyState, Field, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { fmtDateTime } from '../../lib/format';

export function PlatformNotificationsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platform', 'notifications'], queryFn: () => api.get('/api/platform/notifications') });
  const tenants = useQuery({ queryKey: ['platform', 'tenants', 'all'], queryFn: () => api.get('/api/platform/tenants', { pageSize: 100 }) });
  const f = useForm({ title: '', body: '', tenantId: '' });
  const send = f.submit(async (v) => {
    await api.post('/api/platform/notifications', { ...v, tenantId: v.tenantId || null });
    f.setValues({ title: '', body: '', tenantId: '' });
    await qc.invalidateQueries({ queryKey: ['platform', 'notifications'] });
  }, 'Notification sent');
  return (
    <div>
      <PageHeader title="System notifications" description="Send an in-app message to one company or to everyone." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="New notification">
          <form onSubmit={send} className="space-y-4">
            <Field label="Send to">
              <Select {...f.bind('tenantId')}>
                <option value="">All companies</option>
                {tenants.data?.items.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
            <Field label="Title" error={f.errors.title}><Input {...f.bind('title')} /></Field>
            <Field label="Message" error={f.errors.body}><Textarea {...f.bind('body')} rows={4} /></Field>
            <Button type="submit" loading={f.submitting}>Send</Button>
          </form>
        </Card>
        <Card title="Sent" padded={false} className="lg:col-span-2">
          <DataTable rows={q.data?.sent} loading={q.isLoading} rowKey={(r: any) => r.id} empty={<EmptyState title="Nothing sent yet" />} columns={[
            { key: 'title', header: 'Notification', cell: (r: any) => <div><p className="font-medium">{r.title}</p><p className="text-xs text-slate-500">{r.body}</p></div> },
            { key: 'to', header: 'To', cell: (r: any) => r.tenantName ?? 'All companies' },
            { key: 'time', header: 'Sent', cell: (r: any) => fmtDateTime(r.createdAt), hideOnMobile: true },
          ]} />
        </Card>
      </div>
    </div>
  );
}
