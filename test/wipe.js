// Runs the real app against a local site with sign-in and checks that wiping one tab's session
// signs out that tab and nothing else, also after a restart. Usage: npm test
const assert = require('assert');
const fs = require('fs');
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
const { server, hits: served, OUT, signedIn } = require('./site');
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
  const hits = served.cached;
  await askFromMenu('work'); await click('#really'); await wait(1500);
  assert.deepStrictEqual(await look('work'), OUT);
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1);
  await page('work').executeJavaScript("fetch('/cached').then((r) => r.text())");
  assert.strictEqual(served.cached, hits + 1);
  pass('wiping clears cookies, localStorage, IndexedDB, caches and service workers, even if the page fights back');
  assert.deepStrictEqual(saved().panes, ['work', 'home']);
  pass('the wiped tab stays in its pane');

  assert.deepStrictEqual(await look('home'), signedIn('bob'));
  await page('home').executeJavaScript("fetch('/cached').then((r) => r.text())");
  assert.strictEqual(served.cached, hits + 1);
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
