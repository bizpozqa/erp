/**
 * Interface language (English, Arabic, Turkish) for the signed-in app. The choice is kept in this
 * browser and applied to <html lang dir>, so Arabic switches the whole layout to right-to-left.
 *
 * Screens are written in English. While a signed-in layout is shown, useDomTranslation() watches
 * the page and swaps every English text (and placeholder, title, aria-label) found in DICT for the
 * chosen language, so new screens and server texts (menus, permissions) translate by adding a
 * line to i18n-dict.ts. Anything inside an element with translate="no" is left alone, as is
 * anything typed by users that is not in the dictionary. Texts not in the dictionary stay English.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { DICT, PATTERNS } from './i18n-dict';

export type Lang = 'en' | 'ar' | 'tr';

export const LANGUAGES: { code: Lang; short: string; name: string; english: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', short: 'EN', name: 'English', english: 'English', dir: 'ltr' },
  { code: 'ar', short: 'AR', name: 'العربية', english: 'Arabic', dir: 'rtl' },
  { code: 'tr', short: 'TR', name: 'Türkçe', english: 'Turkish', dir: 'ltr' },
];

const KEY = 'lang';
const listeners = new Set<() => void>();

function read(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'en' || v === 'ar' || v === 'tr') return v;
  } catch { /* storage blocked */ }
  return 'en';
}

let current: Lang = read();

export function setLang(lang: Lang) {
  current = lang;
  try { localStorage.setItem(KEY, lang); } catch { /* storage blocked */ }
  listeners.forEach((l) => l());
}

export function useLang(): Lang {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => current);
}

/* ---------- Lookup ---------- */

const PERMISSION_VERBS = new Set(['View', 'Create', 'Edit', 'Delete', 'Export', 'Import', 'Manage', 'Configure', 'Approve']);

function lookup(text: string, lang: Lang): string | null {
  if (lang === 'en') return null;
  const i = lang === 'ar' ? 0 : 1;
  const hit = DICT[text];
  if (hit) return hit[i];
  for (const [re, fn] of PATTERNS) {
    const m = re.exec(text);
    const r = m && fn(m);
    if (r) return r[i];
  }
  // Permission labels built on the server: "View branches", "Create payment types".
  const m = /^(\w+) (.+)$/.exec(text);
  if (m && PERMISSION_VERBS.has(m[1])) {
    const verb = DICT[m[1]]?.[i];
    const noun = DICT[m[2][0].toUpperCase() + m[2].slice(1)]?.[i] ?? DICT[m[2]]?.[i];
    if (verb && noun) return lang === 'ar' ? `${verb} ${noun}` : `${noun}: ${verb.toLocaleLowerCase('tr')}`;
  }
  return null;
}

/** Locale for dates and numbers in the chosen language (Western digits). */
export function currentLocale(): string | undefined {
  return current === 'ar' ? 'ar-u-nu-latn' : current === 'tr' ? 'tr' : undefined;
}

/** Translates English text into the chosen language (English when missing). For text in code, such as toasts. */
export function useT() {
  const lang = useLang();
  return (text: string) => lookup(text, lang) ?? text;
}

/* ---------- Page translation ---------- */

const ATTRS = ['placeholder', 'title', 'aria-label'] as const;
// What each text node / attribute said in English, and what we last wrote, to tell our writes from React's.
const textState = new WeakMap<Text, { en: string; out: string }>();
const attrState = new WeakMap<Element, Record<string, { en: string; out: string }>>();

function skip(el: Element | null): boolean {
  return !!el?.closest('[translate="no"], script, style, textarea, [contenteditable="true"]');
}

function translateText(node: Text, lang: Lang) {
  const value = node.nodeValue ?? '';
  let st = textState.get(node);
  if (!st || value !== st.out) {
    st = { en: value, out: value }; // new, or changed by React: this is the English source
    textState.set(node, st);
  }
  const core = st.en.trim();
  if (!core || !/[A-Za-z]/.test(core)) return;
  const tr = skip(node.parentElement) ? null : lookup(core, lang);
  const next = tr != null ? st.en.replace(core, tr) : st.en;
  if (next !== value) {
    st.out = next;
    node.nodeValue = next;
  }
}

function translateAttrs(el: Element, lang: Lang) {
  let rec = attrState.get(el);
  for (const a of ATTRS) {
    const value = el.getAttribute(a);
    if (value == null) continue;
    if (!rec) { rec = {}; attrState.set(el, rec); }
    let st = rec[a];
    if (!st || value !== st.out) st = rec[a] = { en: value, out: value };
    const tr = skip(el) ? null : lookup(st.en.trim(), lang);
    const next = tr ?? st.en;
    if (next !== value) {
      st.out = next;
      el.setAttribute(a, next);
    }
  }
}

function translateTree(root: Node, lang: Lang) {
  if (root.nodeType === Node.TEXT_NODE) return translateText(root as Text, lang);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateAttrs(root as Element, lang);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateText(n as Text, lang);
    else translateAttrs(n as Element, lang);
  }
}

/** Used by the signed-in layouts: sets <html lang dir> and keeps the page in the chosen language. */
export function useDomTranslation() {
  const lang = useLang();
  useEffect(() => {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = LANGUAGES.find((l) => l.code === lang)!.dir;
    translateTree(document.body, lang);
    const obs = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') translateText(m.target as Text, lang);
        else if (m.type === 'attributes') translateAttrs(m.target as Element, lang);
        else m.addedNodes.forEach((n) => translateTree(n, lang));
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    return () => {
      obs.disconnect();
      // Leaving the signed-in app (sign out, public pages): back to English, left to right.
      translateTree(document.body, 'en');
      html.lang = 'en';
      html.dir = 'ltr';
    };
  }, [lang]);
}
