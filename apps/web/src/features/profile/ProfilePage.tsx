import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Button, Card, DetailList, ErrorState, Field, Input, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act, useForm } from '../../lib/form';
import { fmtDateTime } from '../../lib/format';

export function ProfilePage() {
  const { refresh } = useAuth();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.get('/api/profile') });
  const f = useForm({ fullName: '', phone: '' });
  useEffect(() => {
    if (q.data) f.setValues({ fullName: q.data.fullName, phone: q.data.phone ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const p = q.data;
  return (
    <div className="max-w-3xl">
      <PageHeader title="My profile" actions={<Link to="/change-password"><Button variant="secondary">Change password</Button></Link>} />
      <Card className="mb-4">
        <div className="mb-5 flex items-center gap-4">
          <Avatar name={p.fullName} src={p.avatarUrl} size="lg" />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && act(async () => { await api.upload('/api/profile/avatar', e.target.files![0]); await qc.invalidateQueries({ queryKey: ['profile'] }); await refresh(); }, 'Photo updated')} />
          <Button variant="secondary" size="sm" icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>Change photo</Button>
        </div>
        <form onSubmit={f.submit(async (v) => { await api.put('/api/profile', v); await refresh(); }, 'Profile saved')} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" error={f.errors.fullName}><Input {...f.bind('fullName')} /></Field>
          <Field label="Phone" error={f.errors.phone}><Input {...f.bind('phone')} /></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={f.submitting}>Save</Button></div>
        </form>
      </Card>
      <Card title="Account">
        <DetailList items={[
          { label: 'Username', value: p.username },
          { label: 'Email', value: p.email },
          { label: 'Branches', value: p.branches.map((b: any) => b.name).join(', ') || '—' },
          { label: 'Last login', value: fmtDateTime(p.lastLoginAt) },
        ]} />
      </Card>
    </div>
  );
}
