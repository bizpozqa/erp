/** Small dropdown menu used for row actions and the user menu. */
import clsx from 'clsx';
import { MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  danger?: boolean;
  hidden?: boolean;
}

export function Dropdown({ trigger, items, align = 'right', children }: { trigger?: ReactNode; items?: MenuItem[]; align?: 'left' | 'right'; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const visible = items?.filter((i) => !i.hidden) ?? [];
  if (items && !visible.length) return null;
  return (
    <div className="relative inline-block text-left" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-haspopup="menu" aria-expanded={open}>
        {trigger ?? <MoreHorizontal className="h-5 w-5" aria-label="Actions" />}
      </button>
      {open && (
        <div className={clsx('absolute z-30 mt-1 min-w-[12rem] rounded-xl border border-slate-200 bg-white py-1 shadow-lg', align === 'right' ? 'right-0' : 'left-0')} role="menu">
          {children}
          {visible.map((i) => (
            <button
              key={i.label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                i.onClick();
              }}
              className={clsx('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50', i.danger ? 'text-red-600' : 'text-slate-700')}
            >
              {i.icon}
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
