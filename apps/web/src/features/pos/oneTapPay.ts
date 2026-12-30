/** The till's "Tap Cash / Card to complete payment" setting, kept on this device. Off until switched on. */
import { useState } from 'react';

const KEY = 'pos.oneTapPay';

function read() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; /* storage blocked */ }
}

export function useOneTapPay() {
  const [on, setOn] = useState(read);
  const set = (v: boolean) => {
    setOn(v);
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* storage blocked: lasts for this checkout */ }
  };
  return [on, set] as const;
}
