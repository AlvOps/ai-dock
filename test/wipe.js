// Runs the real app against a local site with sign-in and checks that wiping one tab's session
// signs out that tab and nothing else, also after a restart. Usage: npm test
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

if (!process.versions.electron) { // started by Node: run the app twice on the same data
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-dock-wipe-'));
  for (const round of ['first', 'restart']) {
    const { status } = require('child_process').spawnSync(require('electron'), [...process.argv.slice(2), __filename],
      { env: { ...process.env, WIPE_DIR: dir, WIPE_ROUND: round }, stdio: 'inherit', timeout: 90000 });
    if (status !== 0) process.exit(1);
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
}

const { app, BrowserWindow, Menu, webContents, session } = require('electron');
const PORT = 8123, dir = process.env.WIPE_DIR, restarted = process.env.WIPE_ROUND === 'restart';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let cachedHits = 0;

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
  if (url.pathname === '/cached') { cachedHits++; return res.writeHead(200, { 'Cache-Control': 'max-age=31536000' }).end('x'); }
  if (url.pathname === '/sw.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('');
  if (url.pathname !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(PAGE(/user=(\w+)/.exec(req.headers.cookie || '')?.[1] || ''));
});

const OUT = { page: 'Sign in', local: null, idb: null, cache: null, workers: 0 };
const signedIn = (user) => ({ page: 'Signed in as ' + user, local: user, idb: user, cache: user, workers: 1 });
const pass = (text) => console.log('ok: ' + text);

app.setPath('userData', dir);
if (!restarted) {
  const tab = (id, name) => ({ id, name, url: `http://127.0.0.1:${PORT}/`, color: '#4285F4' });
  fs.writeFileSync(path.join(dir, 'aidock-state.json'), JSON.stringify({ services: [tab('work', 'Chat (Work)'), tab('home', 'Chat (Personal)')], panes: ['work', 'home'] }));
}
let menu;
const build = Menu.buildFromTemplate;
Menu.buildFromTemplate = (t) => (t.some((i) => /^Wipe/.test(i.label)) ? { popup() { menu = t; } } : build.call(Menu, t));
require('../main.js');

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  await app.whenReady();
  await wait(4000);
  const win = BrowserWindow.getAllWindows()[0];
  const ui = (js) => win.webContents.executeJavaScript(js);
  const click = async (q) => { await ui(`document.querySelector(${JSON.stringify(q)}).click()`); await wait(900); };
  const page = (id) => webContents.getAllWebContents().find((w) => w.session === session.fromPartition('persist:' + id));
  const look = (id) => page(id).executeJavaScript('look()');
  const signIn = async (id, user) => { await page(id).executeJavaScript(`signIn('${user}');0`); await wait(1800); };
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'aidock-state.json')));
  const askFromMenu = async (id) => { await ui(`dock.send('menu','${id}')`); menu.find((i) => /^Wipe/.test(i.label)).click(); await wait(900); };

  if (restarted) {
    assert.deepStrictEqual(await look('work'), OUT);
    assert.deepStrictEqual(await look('home'), signedIn('bob'));
    pass('after a restart the wiped tab is still signed out and the other one still signed in');
    return app.exit(0);
  }

  assert.deepStrictEqual(await look('work'), OUT);
  await signIn('work', 'ann'); await signIn('home', 'bob');
  assert.deepStrictEqual(await look('work'), signedIn('ann'));
  assert.deepStrictEqual(await look('home'), signedIn('bob'));
  pass('two tabs of the same service hold two logins');

  await ui("dock.send('close','work')"); await wait(600); await click('#undo');
  assert.deepStrictEqual(await look('work'), signedIn('ann'));
  pass('closing and undoing keeps the login');

  await askFromMenu('work');
  const text = await ui("document.querySelector('#confirm').innerText");
  assert(text.includes('Chat (Work)') && text.includes(`127.0.0.1:${PORT}`) && text.includes('cannot be undone'), text);
  await click('#keep');
  assert.deepStrictEqual(await look('work'), signedIn('ann'));
  pass('the confirmation names the tab, and cancelling changes nothing');

  await page('work').executeJavaScript("window.open('/', 'login', 'width=300,height=300');0", true); await wait(900);
  const hits = cachedHits;
  await askFromMenu('work'); await click('#really'); await wait(1500);
  assert.deepStrictEqual(await look('work'), OUT);
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1);
  await page('work').executeJavaScript("fetch('/cached').then((r) => r.text())");
  assert.strictEqual(cachedHits, hits + 1);
  pass('wiping clears cookies, localStorage, IndexedDB, caches and service workers, even if the page fights back');
  assert.deepStrictEqual(saved().panes, ['work', 'home']);
  pass('the wiped tab stays in its pane');

  assert.deepStrictEqual(await look('home'), signedIn('bob'));
  await page('home').executeJavaScript("fetch('/cached').then((r) => r.text())");
  assert.strictEqual(cachedHits, hits + 1);
  pass('the other tab keeps its login, storage and cache');

  await signIn('work', 'eve');
  assert.deepStrictEqual(await look('work'), signedIn('eve'));
  await ui("dock.send('close','work')"); await wait(600); await click('#undo');
  assert.deepStrictEqual(await look('work'), signedIn('eve'));
  pass('after a wipe you can sign in again, and undo still works');

  await ui("dock.send('close','work')"); await wait(600); await click('#wipe'); await click('#really'); await wait(900);
  assert.deepStrictEqual([saved().services.map((s) => s.id), saved().closed], [['home'], []]);
  assert.strictEqual((await session.fromPartition('persist:work').cookies.get({})).length, 0);
  assert.deepStrictEqual(await look('home'), signedIn('bob'));
  pass('a closed session can be wiped too');

  const st = saved();
  st.services.unshift({ ...st.services[0], id: 'work', name: 'Chat (Work)' }); st.panes = ['work', 'home'];
  app.once('quit', () => fs.writeFileSync(path.join(dir, 'aidock-state.json'), JSON.stringify(st)));
  app.quit(); // a normal quit, so the second round reads what really reached the disk
})().catch((e) => { console.error('FAILED:', e.message); app.exit(1); });
