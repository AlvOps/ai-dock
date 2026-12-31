// Runs the real app: signs in, exports through the two warnings, imports on another "computer" with
// its own tab, and checks that both logins work there. Usage: npm test
// With TRANSFER_FILE set, an existing file is imported and a missing one is created and kept, so one
// system can import what another one exported.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

if (!process.versions.electron) {
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-dock-from-')), to = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-dock-to-'));
  const file = process.env.TRANSFER_FILE ? path.resolve(process.env.TRANSFER_FILE) : path.join(from, 'sessions.aidock');
  const run = (dir, round, ...args) => {
    const { status } = require('child_process').spawnSync(require('electron'), [...process.argv.slice(2), __filename, ...args],
      { env: { ...process.env, DOCK_DIR: dir, ROUND: round, TRANSFER_FILE: file }, stdio: 'inherit', timeout: 90000 });
    if (status !== 0) { console.error('FAILED in round: ' + round); process.exit(1); }
  };
  if (!fs.existsSync(file)) { run(from, 'login'); run(from, 'export', '--export-sessions'); run(from, 'after'); }
  run(to, 'import'); run(to, 'restart');
  for (const d of [from, to]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
}

const { app, BrowserWindow, dialog, webContents, session } = require('electron');
const { server, OUT, signedIn } = require('./site');
const PORT = 8123, dir = process.env.DOCK_DIR, round = process.env.ROUND, file = process.env.TRANSFER_FILE;
const PASSWORD = 'correct horse battery';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pass = (text) => console.log('ok: ' + text);
const state = path.join(dir, 'aidock-state.json');

app.setPath('userData', dir);
const tab = (id, name) => ({ id, name, url: `http://127.0.0.1:${PORT}/`, color: '#4285F4' });
if (round === 'login') fs.writeFileSync(state, JSON.stringify({ services: [tab('work', 'Chat (Work)'), tab('home', 'Chat (Personal)')], panes: ['work', 'home'] }));
if (round === 'import') fs.writeFileSync(state, JSON.stringify({ services: [tab('work', 'Mine')], panes: ['work'] }));
dialog.showSaveDialog = async () => ({ filePath: file });
dialog.showOpenDialog = async () => ({ filePaths: [file] });
let relaunch;
app.relaunch = (o) => { relaunch = o; };
require('../main.js');

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  await app.whenReady();
  await wait(4000);
  const win = BrowserWindow.getAllWindows()[0];
  const ui = (js) => win.webContents.executeJavaScript(js);
  const click = async (q, ms = 900) => { await ui(`document.querySelector(${JSON.stringify(q)}).click()`); await wait(ms); };
  const pages = () => webContents.getAllWebContents().filter((w) => w.getURL().startsWith('http://127'));
  const look = async (id) => {
    const p = webContents.getAllWebContents().find((w) => w.session === session.fromPartition('persist:' + id));
    return { ...await p.executeJavaScript('look()'), cache: null, workers: 0 }; // these two are not part of a login
  };
  const user = (name) => ({ ...signedIn(name), cache: null, workers: 0 });
  const signIn = async (id, name) => {
    await webContents.getAllWebContents().find((w) => w.session === session.fromPartition('persist:' + id)).executeJavaScript(`signIn('${name}');0`); await wait(1800);
  };
  const saved = () => JSON.parse(fs.readFileSync(state));
  const title = () => ui("document.querySelector('#step').open && document.querySelector('#stept').textContent");
  // Waits for a step instead of guessing how long a slow computer needs to show it.
  const shows = async (t) => {
    for (let i = 0; i < 100 && await title() !== t; i++) await wait(100);
    assert.strictEqual(await title(), t, await body());
  };
  const body = () => ui("document.querySelector('#step').innerText");
  const type = (n, v) => ui(`{const i=document.querySelectorAll('#stepb input[type=password]')[${n}];i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}))}`);
  const off = () => ui("document.querySelector('#stepo').disabled");

  if (round === 'login') {
    await signIn('work', 'ann'); await signIn('home', 'bob');
    await click('#export');
    await shows('Export your logins?');
    await click('#stepc');
    assert(!relaunch && !await title());
    assert.deepStrictEqual(await look('work'), user('ann'));
    pass('cancelling the first warning changes nothing');
    await click('#export'); await shows('Export your logins?');
    await ui("document.querySelector('#stepo').click()"); // the app quits by itself
    await wait(500);
    assert(relaunch.args.includes('--export-sessions'));
    return;
  }

  if (round === 'export') {
    assert.strictEqual(pages().length, 0);
    await shows('Choose what to take');
    assert(await off());
    await click('#stepb label:nth-child(1) input'); await click('#stepb label:nth-child(2) input');
    await type(0, 'short'); await type(1, 'short'); assert(await off());
    await type(0, PASSWORD); await type(1, 'something else'); assert(!await off());
    await click('#stepo'); assert((await body()).includes('different'));
    await type(1, PASSWORD); await click('#stepo');
    await shows('Last check before saving');
    const text = await body();
    assert(text.includes('Chat (Work)') && text.includes('Chat (Personal)') && text.includes(`127.0.0.1:${PORT}`), text);
    assert(await off());
    pass('the second warning names the logins and waits for the checkbox');
    await click('.agree input'); await click('#stepo', 4000);
    await shows('File created');
    const data = fs.readFileSync(file);
    assert(!data.includes('Personal') && !data.includes('127.0.0.1'));
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
    await click('#stepo', 2500);
    assert.deepStrictEqual([await look('work'), await look('home')], [user('ann'), user('bob')]);
    pass('the file is saved and this computer is still signed in');
    return app.quit();
  }

  if (round === 'after') {
    assert.deepStrictEqual([await look('work'), await look('home')], [user('ann'), user('bob')]);
    pass('a normal start afterwards loads the tabs as always');
    return app.quit();
  }

  if (round === 'import') {
    assert.deepStrictEqual(await look('work'), { ...OUT });
    await signIn('work', 'cat');
    await click('#import'); await shows('Open your sessions');
    await type(0, 'the wrong password'); await click('#stepo', 2500);
    assert((await body()).includes('Wrong password'));
    await type(0, PASSWORD); await click('#stepo', 2500);
    await shows('Add these tabs?');
    await click('#stepc'); assert.strictEqual(saved().services.length, 1);
    pass('a wrong password or cancelling adds nothing');
    await click('#import'); await shows('Open your sessions');
    await type(0, PASSWORD); await click('#stepo'); await shows('Add these tabs?'); await click('#stepo');
    await shows('Tabs added');
    await click('#stepo', 2500);
  }
  // Import and restart end in the same place.
  const ids = saved().services.map((s) => s.id);
  assert.deepStrictEqual(saved().services.map((s) => s.name), ['Mine', 'Chat (Work)', 'Chat (Personal)']);
  for (const id of ids) { await ui(`dock.send('switch','${id}')`); await wait(1500); }
  assert.deepStrictEqual([await look(ids[1]), await look(ids[2])], [user('ann'), user('bob')]);
  assert.deepStrictEqual(await look('work'), user('cat'));
  pass(round === 'import' ? 'the imported tabs are signed in, and the tab that was here is untouched' : 'and all of it survives a restart');
  app.quit();
})().catch((e) => { console.error('FAILED:', e.message); app.exit(1); });
