// A local site with sign-in that keeps the login in every kind of storage.
const http = require('http');

const hits = { cached: 0 };

// Signing in fills every kind of storage. When the page closes it tries to write the login back.
const PAGE = (user) => `<!doctype html><title>Chat</title><body>${user ? 'Signed in as ' + user : 'Sign in'}<script>
const db = () => new Promise((ok) => { const r = indexedDB.open('chat'); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); });
const row = async (mode, f) => { const d = await db(), r = f(d.transaction('k', mode).objectStore('k')); return new Promise((ok) => { r.onsuccess = () => { d.close(); ok(r.result); }; }); };
async function signIn(user) {
  await fetch('/login?user=' + user);
  localStorage.user = user;
  await row('readwrite', (s) => s.put(user, 'user'));
  await (await caches.open('chat')).put('/me', new Response(user));
  await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
  await fetch('/cached');
  location.reload();
}
async function look() {
  const c = await (await caches.open('chat')).match('/me');
  return { page: document.body.firstChild.textContent, local: localStorage.user || null, idb: (await row('readonly', (s) => s.get('user'))) || null,
    cache: c ? await c.text() : null, workers: (await navigator.serviceWorker.getRegistrations()).length };
}
addEventListener('pagehide', () => { if (${JSON.stringify(user)}) { localStorage.user = ${JSON.stringify(user)}; navigator.sendBeacon('/login?user=' + ${JSON.stringify(user)}); } });
</script>`;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/login') return res.writeHead(204, { 'Set-Cookie': `user=${url.searchParams.get('user')}; Max-Age=31536000; Path=/; HttpOnly` }).end();
  if (url.pathname === '/cached') { hits.cached++; return res.writeHead(200, { 'Cache-Control': 'max-age=31536000' }).end('x'); }
  if (url.pathname === '/sw.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('');
  if (url.pathname !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(PAGE(/user=(\w+)/.exec(req.headers.cookie || '')?.[1] || ''));
});


const OUT = { page: 'Sign in', local: null, idb: null, cache: null, workers: 0 };
const signedIn = (user) => ({ page: 'Signed in as ' + user, local: user, idb: user, cache: user, workers: 1 });

module.exports = { server, hits, OUT, signedIn };
