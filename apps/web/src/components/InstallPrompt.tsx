/**
 * On phones and tablets, offers to install Biz ERP as an app when it opens: "Install" or
 * "Skip". Android/Chrome/Edge show the browser's own install dialog; iPhone and iPad (Safari
 * has no install dialog) get the two taps to make. Skipping hides it for a week.
 */
import { Share, SquarePlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from './ui';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SKIP_KEY = 'biz.install.skippedAt';
const SKIP_DAYS = 7;

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isMobile = () => window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const skippedRecently = () => {
  const at = Number(localStorage.getItem(SKIP_KEY) ?? 0);
  return at > 0 && Date.now() - at < SKIP_DAYS * 86_400_000;
};

/** Registers the service worker that makes the site installable. */
export function registerServiceWorker() {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => undefined));
  }
}

// The browser may fire this before React mounts, so catch it as early as possible.
let early: InstallEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  early = e as InstallEvent;
});

export function InstallPrompt() {
  const [event, setEvent] = useState<InstallEvent | null>(early);
  const [show, setShow] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => {
    if (isStandalone() || !isMobile() || skippedRecently()) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
      setShow(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const onInstalled = () => setShow(false);
    window.addEventListener('appinstalled', onInstalled);
    if (early || isIos()) setShow(true);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!show) return null;

  const skip = () => {
    localStorage.setItem(SKIP_KEY, String(Date.now()));
    setShow(false);
  };
  const install = async () => {
    if (!event) return setIosHelp(true);
    await event.prompt();
    const { outcome } = await event.userChoice;
    early = null;
    setEvent(null);
    if (outcome === 'accepted') setShow(false);
    else skip();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Install Biz ERP">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <img src="/icons/icon-192.png" alt="" className="h-12 w-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-slate-900">Install Biz ERP</p>
            <p className="mt-0.5 text-sm text-slate-500">Add it to your home screen and open it like an app, full screen and one tap away.</p>
          </div>
          <button type="button" onClick={skip} aria-label="Close" className="-mr-1 -mt-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        {iosHelp && (
          <ol className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            <li className="flex items-center gap-2"><span className="font-semibold">1.</span> Tap <Share className="inline h-4 w-4 text-brand-600" /> <b>Share</b> in Safari's toolbar</li>
            <li className="flex items-center gap-2"><span className="font-semibold">2.</span> Choose <SquarePlus className="inline h-4 w-4 text-brand-600" /> <b>Add to Home Screen</b></li>
          </ol>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={skip}>Skip</Button>
          {iosHelp ? <Button onClick={skip}>Done</Button> : <Button onClick={install}>Install</Button>}
        </div>
      </div>
    </div>
  );
}
