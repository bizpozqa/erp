/** Minimal toast notifications: toast.success('Saved'). */
import clsx from 'clsx';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

type T = { id: number; kind: 'success' | 'error'; message: string };
let listeners: ((t: T[]) => void)[] = [];
let items: T[] = [];
let next = 1;
function push(kind: T['kind'], message: string) {
  const t = { id: next++, kind, message };
  items = [...items, t];
  listeners.forEach((l) => l(items));
  setTimeout(() => {
    items = items.filter((x) => x.id !== t.id);
    listeners.forEach((l) => l(items));
  }, 4000);
}
export const toast = { success: (m: string) => push('success', m), error: (m: string) => push('error', m) };

export function Toaster() {
  const [list, setList] = useState<T[]>([]);
  useEffect(() => {
    listeners.push(setList);
    return () => {
      listeners = listeners.filter((l) => l !== setList);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:items-end" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={clsx('pointer-events-auto flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm text-white shadow-lg', t.kind === 'success' ? 'bg-slate-900' : 'bg-red-600')}>
          {t.kind === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {t.message}
        </div>
      ))}
    </div>
  );
}
