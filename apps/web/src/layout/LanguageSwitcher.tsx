/** Header language picker: EN, AR, TR. Remembered in this browser; Arabic turns the layout right-to-left. */
import clsx from 'clsx';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, setLang, useLang, useT } from '../lib/i18n';

export function LanguageSwitcher() {
  const lang = useLang();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const current = LANGUAGES.find((l) => l.code === lang)!;
  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        aria-label={`${t('Language')}: ${current.english}`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <Globe className="h-4 w-4 text-slate-400" />
        <span>{current.short}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>
      {open && (
        <ul role="listbox" translate="no" aria-label={t('Language')} className="absolute start-0 z-30 mt-1 w-48 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {LANGUAGES.map((l) => (
            <li key={l.code}>
              <button
                type="button"
                role="option"
                aria-selected={l.code === lang}
                lang={l.code}
                onClick={() => { setLang(l.code); setOpen(false); }}
                className={clsx('flex w-full items-center gap-3 px-3 py-2 text-start text-sm hover:bg-slate-50', l.code === lang ? 'font-medium text-brand-700' : 'text-slate-700')}
              >
                <span className="w-7 rounded bg-slate-100 py-0.5 text-center text-xs font-bold text-slate-600">{l.short}</span>
                <span className="flex-1">{l.name}</span>
                {l.code === lang && <Check className="h-4 w-4 text-brand-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
