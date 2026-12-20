import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useT } from '../lib/i18n';

interface Item { id: string; title: string; body: string; createdAt: string; read: boolean }

export function NotificationsBell() {
  const qc = useQueryClient();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ items: Item[]; unread: number }>('/api/notifications'), refetchInterval: 60_000 });
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const readAll = async () => {
    await api.post('/api/notifications/read-all');
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={`${t('Notifications')}${data?.unread ? `, ${data.unread} unread` : ''}`}>
        <Bell className="h-5 w-5" />
        {!!data?.unread && <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500" />}
      </button>
      {open && (
        <div className="absolute end-0 z-30 mt-1 w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <p className="text-sm font-semibold">{t('Notifications')}</p>
            {!!data?.unread && <button onClick={readAll} className="text-xs text-brand-600 hover:underline">{t('Mark all read')}</button>}
          </div>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {!data?.items.length && <li className="px-4 py-6 text-center text-sm text-slate-500">{t("You're all caught up.")}</li>}
            {data?.items.map((n) => (
              <li key={n.id} className={clsx('px-4 py-3', !n.read && 'bg-brand-50/50')}>
                <p className="text-sm font-medium text-slate-800">{n.title}</p>
                {n.body && <p className="mt-0.5 text-sm text-slate-600">{n.body}</p>}
                <p className="mt-1 text-xs text-slate-400">{fmtDateTime(n.createdAt)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
