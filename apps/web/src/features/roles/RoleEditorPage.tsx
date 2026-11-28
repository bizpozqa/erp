/**
 * Role editor with a permission matrix generated from the module registry: one block per module,
 * one row per resource (menu/page), one column per action. New modules appear automatically.
 */
import { P, STANDARD_ACTIONS } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Card, ErrorState, Field, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { useForm } from '../../lib/form';
import { titleCase } from '../../lib/format';

interface Perm { key: string; action: string; label: string; special: boolean }
interface Group { name: string; permissions: Perm[] }
interface Mod { key: string; name: string; groups: Group[] }

export function RoleEditorPage() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const me = useTenantMe();
  const editable = isNew ? can(P.roles.create) : can(P.roles.edit);
  const catalog = useQuery({ queryKey: ['roles', 'catalog'], queryFn: () => api.get<{ modules: Mod[] }>('/api/roles/permissions') });
  const role = useQuery({ queryKey: ['roles', id], queryFn: () => api.get(`/api/roles/${id}`), enabled: !isNew });
  const f = useForm({ name: '', description: '', permissions: [] as string[] });
  useEffect(() => {
    if (role.data) f.setValues({ name: role.data.name, description: role.data.description ?? '', permissions: role.data.permissions });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role.data]);
  const selected = useMemo(() => new Set(f.values.permissions), [f.values.permissions]);
  const mine = useMemo(() => new Set(me.permissions), [me.permissions]);
  const grantable = (k: string) => me.user.isOwner || mine.has(k);

  if (catalog.isLoading || (!isNew && role.isLoading)) return <Spinner />;
  if (catalog.error || role.error) return <ErrorState error={catalog.error ?? role.error} />;

  const setMany = (keys: string[], on: boolean) => {
    const next = new Set(selected);
    keys.filter(grantable).forEach((k) => (on ? next.add(k) : next.delete(k)));
    f.set('permissions', [...next]);
  };

  const save = f.submit(async (v) => {
    if (isNew) {
      const r = await api.post('/api/roles', v);
      nav(`/access/roles/${r.id}`, { replace: true });
    } else await api.put(`/api/roles/${id}`, v);
    await qc.invalidateQueries({ queryKey: ['roles'] });
  }, 'Role saved');

  return (
    <div>
      <PageHeader
        title={isNew ? 'New role' : f.values.name || 'Role'}
        description="Tick what this role may see and do. Changes apply to its users on their next request."
        actions={editable && <Button onClick={() => save()} loading={f.submitting}>Save role</Button>}
      />
      {!me.user.isOwner && editable && <div className="mb-4"><Alert>You can only grant permissions you have yourself. Others are greyed out.</Alert></div>}
      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Role name" required error={f.errors.name}><Input {...f.bind('name')} disabled={!editable} placeholder="e.g. Shift Supervisor" /></Field>
          <Field label="Description" error={f.errors.description}><Textarea {...f.bind('description')} rows={1} disabled={!editable} /></Field>
        </div>
      </Card>

      <div className="space-y-4">
        {catalog.data!.modules.map((m) => {
          const all = m.groups.flatMap((g) => g.permissions.map((p) => p.key));
          const allOn = all.every((k) => selected.has(k));
          return (
            <Card key={m.key} padded={false} title={m.name} actions={editable && <Button size="sm" variant="ghost" onClick={() => setMany(all, !allOn)}>{allOn ? 'Clear all' : 'Select all'}</Button>}>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/60 text-xs uppercase tracking-wide text-slate-500">
                      <th className="px-4 py-2 text-left font-semibold">Menu / page</th>
                      {STANDARD_ACTIONS.map((a) => <th key={a} className="px-2 py-2 text-center font-semibold">{titleCase(a)}</th>)}
                      <th className="px-4 py-2 text-left font-semibold">Special actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {m.groups.map((g) => (
                      <tr key={g.name}>
                        <td className="px-4 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                          {editable ? (
                            <button className="hover:underline" onClick={() => setMany(g.permissions.map((p) => p.key), !g.permissions.every((p) => selected.has(p.key)))}>{g.name}</button>
                          ) : g.name}
                        </td>
                        {STANDARD_ACTIONS.map((a) => {
                          const p = g.permissions.find((x) => x.action === a && !x.special);
                          return (
                            <td key={a} className="px-2 py-2.5 text-center">
                              {p ? (
                                <input type="checkbox" aria-label={p.label} className="h-4 w-4 rounded border-slate-300 text-brand-600 disabled:opacity-40" checked={selected.has(p.key)} disabled={!editable || !grantable(p.key)} onChange={(e) => setMany([p.key], e.target.checked)} />
                              ) : <span className="text-slate-200">·</span>}
                            </td>
                          );
                        })}
                        <td className="px-4 py-2.5">
                          <div className="flex flex-col gap-1">
                            {g.permissions.filter((p) => p.special).map((p) => (
                              <label key={p.key} className="flex items-center gap-2 whitespace-nowrap text-slate-600">
                                <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600 disabled:opacity-40" checked={selected.has(p.key)} disabled={!editable || !grantable(p.key)} onChange={(e) => setMany([p.key], e.target.checked)} />
                                {p.label}
                              </label>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
