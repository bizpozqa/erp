import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, DataTable, EmptyState, Field, Input, PageHeader, StatusBadge, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { fmtDateTime } from '../../lib/format';

export function SupportPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['support'], queryFn: () => api.get('/api/support') });
  const f = useForm({ subject: '', message: '' });
  const send = f.submit(async (v) => {
    await api.post('/api/support', v);
    f.setValues({ subject: '', message: '' });
    await qc.invalidateQueries({ queryKey: ['support'] });
  }, 'Request sent to the platform team');
  return (
    <div className="max-w-3xl">
      <PageHeader title="Help & support" description="Ask the platform team for help." />
      <Card className="mb-4">
        <form onSubmit={send} className="space-y-4">
          <Field label="Subject" error={f.errors.subject}><Input {...f.bind('subject')} /></Field>
          <Field label="How can we help?" error={f.errors.message}><Textarea {...f.bind('message')} rows={4} /></Field>
          <Button type="submit" loading={f.submitting}>Send request</Button>
        </form>
      </Card>
      <Card title="Your company's requests" padded={false}>
        <DataTable rows={q.data?.items} loading={q.isLoading} rowKey={(r: any) => r.id} empty={<EmptyState title="No requests yet" />} columns={[
          { key: 'subject', header: 'Subject', cell: (r: any) => r.subject },
          { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
          { key: 'time', header: 'Sent', cell: (r: any) => fmtDateTime(r.createdAt), hideOnMobile: true },
        ]} />
      </Card>
    </div>
  );
}
