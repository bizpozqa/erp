/*
 * Service worker that makes Biz ERP installable as an app. It keeps no business data:
 * pages and the API always come from the server. Only when the device is offline does a
 * page load get a short "You are offline" screen instead of the browser's error.
 */
const OFFLINE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Biz ERP</title>
<body style="font:16px system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f8fafc;color:#0f172a;text-align:center">
<div><div style="width:56px;height:56px;border-radius:14px;background:#2563eb;color:#fff;font-weight:700;font-size:28px;display:flex;align-items:center;justify-content:center;margin:0 auto 16px">B</div>
<b>You are offline</b><p style="color:#64748b">Biz ERP needs the internet. Check your connection and try again.</p>
<button onclick="location.reload()" style="border:0;background:#2563eb;color:#fff;border-radius:10px;padding:10px 18px;font-size:15px">Try again</button></div></body>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return; // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});
