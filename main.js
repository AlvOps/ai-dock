const { app, BrowserWindow, WebContentsView, Tray, Menu, ipcMain, shell, session, webContents, dialog, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const crypto = require('crypto');
const takeOver = require('./replace-old');
const sessionFile = require('./session-file');

const ICON = path.join(__dirname, 'build', 'icon.png');
const AUTH_SITES = ['appleid.apple.com', 'auth0.com', 'okta.com'];
const SETTINGS = {
  sideColor: '#121520', topColor: '#121520', accent: '', sidebarWidth: 232, col: 0.5, row: 0.5,
  links: 'browser', closeToTray: true, sleepAfter: 0
};
const TOP = 52, MIN_SIDE = 68, GAP = 6;
const DEFAULTS = [
  ['gemini', 'Gemini', 'https://gemini.google.com/', '#4285F4'],
  ['chatgpt', 'ChatGPT', 'https://chatgpt.com/', '#10A37F'],
  ['claude', 'Claude', 'https://claude.ai/', '#D97757'],
  ['museai', 'Muse', 'https://muse.ai/', '#8B5CF6']
].map(([id, name, url, color]) => ({ id, name, url, color }));

// Google refuses sign-in when the user agent claims plain Chrome but client hints and
// navigator.userAgentData do not. On its sign-in hosts, present Electron's real user agent.
const GOOGLE_SIGN_IN = ['accounts.google.com', 'accounts.youtube.com'];
let nativeUA;

function identifyToGoogle(ses) {
  ses.webRequest.onBeforeSendHeaders({ urls: GOOGLE_SIGN_IN.map((h) => `https://${h}/*`) }, ({ requestHeaders }, cb) => {
    cb({ requestHeaders: { ...requestHeaders, 'User-Agent': nativeUA } });
  });
}

// Chromium can hold new cookies in memory for 30 seconds. Write them at once, so a forced close,
// such as an installer replacing the app, never costs a login.
function keepLogins(ses) {
  let timer;
  const flush = () => { timer = null; ses.cookies.flushStore().catch(() => {}); ses.flushStorageData(); };
  ses.cookies.on('changed', () => { timer ||= setTimeout(flush, 1000); });
}

let win, tray, st, toast, noticeTimer, incoming, quitting = false, modal = false, focused = 0, saveTimer;
const views = new Map();
const kept = new Set(), wiping = new Set();
// Exporting copies the tabs' files, which a loaded tab keeps open. So the app starts again in this
// mode, where no tab loads until the export is over.
let exporting = process.argv.includes('--export-sessions');
const ready = new Set(), watch = new Map(), seen = new Map();
const watching = (id) => win.isFocused() && views.get(id)?.getVisible();

function announce(id) {
  ready.add(id);
  if (!win.isFocused()) win.flashFrame(true);
  if (st.notify !== false && Notification.isSupported()) {
    const n = new Notification({ title: `${svc(id).name} is ready`, body: 'The reply looks finished.', icon: ICON });
    n.on('click', () => { win.show(); win.focus(); actions.switch(id); });
    n.show();
  }
  push();
}

// A reply counts as finished when page text grew for a few seconds, then stayed still for 5.
async function poll() {
  for (const [id, v] of views) {
    if (v.getVisible() || ready.has(id) || watch.get(id)?.grew) seen.set(id, Date.now());
    else if (st.settings.sleepAfter && Date.now() - (seen.get(id) || Date.now()) > st.settings.sleepAfter * 60000) { drop(id); push(); continue; }
    if (v.webContents.isLoading()) continue;
    const len = await v.webContents.executeJavaScript('document.body?.textContent.length || 0').catch(() => 0);
    if (!views.has(id)) continue;
    const w = watch.get(id) || { len, grew: 0, quiet: 0 };
    if (len > w.len) { w.grew++; w.quiet = 0; } else w.quiet++;
    w.len = len;
    watch.set(id, w);
    if (w.quiet >= 5) {
      if (w.grew >= 3 && !watching(id)) announce(id);
      w.grew = 0;
    }
  }
  setTimeout(poll, 1000);
}
const store = () => path.join(app.getPath('userData'), 'aidock-state.json');
const svc = (id) => st.services.find((s) => s.id === id);
const target = () => st.panes[focused];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const sideWidth = () => (st.sidebarCollapsed ? MIN_SIDE : st.settings.sidebarWidth);
const openWeb = (url) => { if (/^https?:/i.test(url)) shell.openExternal(url); };

const isColor = (v) => /^#[0-9a-f]{6}$/i.test(v);
const inRange = (lo, hi) => (v) => Number.isFinite(v) && v >= lo && v <= hi;
const VALID = {
  sideColor: isColor, topColor: isColor, accent: (v) => v === '' || isColor(v),
  sidebarWidth: inRange(170, 420), col: inRange(0.2, 0.8), row: inRange(0.2, 0.8),
  links: (v) => ['browser', 'app'].includes(v), closeToTray: (v) => typeof v === 'boolean', sleepAfter: (v) => [0, 30, 60, 180].includes(v)
};
const validSettings = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => Object.hasOwn(VALID, k) && VALID[k](v)));
const validService = (s) => typeof s?.id === 'string' && s.id && typeof s.name === 'string' && s.name && /^https?:$/.test(URL.parse(s.url)?.protocol);

// Keep whatever is usable. A file that cannot be read at all is set aside, never overwritten.
function load() {
  try { st = JSON.parse(fs.readFileSync(store(), 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') try { fs.renameSync(store(), store().replace('.json', `-damaged-${Date.now()}.json`)); } catch {}
  }
  if (!Array.isArray(st?.services)) st = { ...(typeof st === 'object' && !Array.isArray(st) ? st : {}), services: DEFAULTS };
  st.services = st.services.filter(validService);
  st.closed = Array.isArray(st.closed) ? st.closed.filter((s) => validService(s) && !svc(s.id)) : [];
  st.settings = { ...SETTINGS, ...validSettings(st.settings) };
  if (!Array.isArray(st.panes)) { // state written by 1.3 and older
    st.panes = [st.activeServiceId, ...(st.splitEnabled ? [st.splitServiceId] : [])];
    for (const k of ['activeServiceId', 'splitEnabled', 'splitServiceId']) delete st[k];
  }
  st.panes = st.panes.map((id, i, all) => (svc(id) && all.indexOf(id) === i ? id : null)).slice(0, 4);
  if (![1, 2, 4].includes(st.panes.length)) st.panes = st.panes.filter(Boolean).slice(0, 1);
  if (st.panes.length < 2) st.panes = [st.panes[0] || st.services[0]?.id || null];
}

// Last two labels, or three for suffixes such as co.uk.
function site(host) {
  const p = host.split('.');
  return p.slice(p.length > 2 && p.at(-1).length === 2 && p.at(-2).length <= 3 ? -3 : -2).join('.');
}

// Sign-in pages stay in the app: finished in another browser, the login would never reach the tab.
function isAuth(u) {
  return AUTH_SITES.some((h) => u.hostname === h || u.hostname.endsWith('.' + h)) ||
    /^(auth|oauth|login|signin|sso|accounts?)\d*\./.test(u.hostname) ||
    /(^|\/)(oauth2?|authorize|saml2?|sso)(\/|$)/i.test(u.pathname) ||
    (u.hostname === 'github.com' && /^\/(login|sessions?)(\/|$)/.test(u.pathname));
}

function linkRules(wc, home, prefs) {
  wc.setWindowOpenHandler(({ url, disposition }) => {
    const u = URL.parse(url);
    if (!u) return { action: 'deny' };
    const popup = u.origin === new URL(home).origin && disposition === 'new-window';
    if (isAuth(u) || popup || (st.settings.links === 'app' && /^https?:$/.test(u.protocol))) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: prefs } };
    }
    openWeb(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', (child) => linkRules(child.webContents, home, prefs));
}

function push() {
  if (!win || win.isDestroyed()) return;
  for (const id of ready) if (watching(id)) ready.delete(id);
  const url = views.get(target())?.webContents.getURL() || svc(target())?.url;
  win.webContents.send('state', { ...st, focused, rects: modal ? [] : rects(), side: sideWidth(), version: app.getVersion(), target: target(), awake: [...views.keys()], ready: [...ready], toast, exporting, url });
}

function shortcuts(wc) {
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !i.control || i.alt || (modal && i.key !== ',')) return;
    const n = st.services.length;
    const cur = st.services.findIndex((s) => s.id === target());
    if (i.key >= '1' && i.key <= '9' && st.services[i.key - 1]) actions.switch(st.services[i.key - 1].id);
    else if (i.key === 'Tab' && n) actions.switch(st.services[(cur + (i.shift ? n - 1 : 1) + n) % n].id);
    else if (i.key === ',') win.webContents.send('settings');
    else if (i.key.toLowerCase() === 'w') { if (!i.isAutoRepeat) actions.close(target()); }
    else if (i.key.toLowerCase() === 't' && i.shift) actions.reopen();
    else if (i.key.toLowerCase() === 'r') actions.nav('reload');
    else return;
    e.preventDefault();
  });
}

function view(id) {
  if (views.has(id)) return views.get(id);
  const s = svc(id);
  const prefs = {
    partition: 'persist:' + id, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
    preload: path.join(__dirname, 'sign-in-preload.js'),
    additionalArguments: [`--google-hosts=${GOOGLE_SIGN_IN}`, `--native-ua=${encodeURIComponent(nativeUA)}`]
  };
  const v = new WebContentsView({ webPreferences: prefs });
  const wc = v.webContents;
  v.setBackgroundColor('#0b0d14');
  linkRules(wc, s.url, prefs);
  // A plain link to another site would replace the chat, so hand it to the browser too.
  wc.on('will-navigate', (e) => {
    const from = URL.parse(wc.getURL()), to = URL.parse(e.url);
    if (!e.isMainFrame || st.settings.links === 'app' || !from || !to || !/^https?:$/.test(to.protocol)) return;
    const own = site(new URL(s.url).hostname);
    if (site(from.hostname) !== own || isAuth(from) || site(to.hostname) === own || isAuth(to)) return;
    e.preventDefault();
    openWeb(e.url);
  });
  wc.on('context-menu', () => Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]).popup({ window: win }));
  wc.on('focus', () => { if (st.panes.includes(id)) focused = st.panes.indexOf(id); push(); });
  wc.on('did-navigate', push);
  wc.on('did-navigate-in-page', push);
  wc.on('page-favicon-updated', (_e, urls) => { if (urls[0]) { s.icon = urls[0]; save(); push(); } });
  shortcuts(wc);
  if (!kept.has(id)) { kept.add(id); keepLogins(wc.session); }
  identifyToGoogle(wc.session);
  wc.loadURL(s.url);
  win.contentView.addChildView(v);
  views.set(id, v);
  return v;
}

// Pane frames in window coordinates; the renderer draws borders and dividers from the same numbers.
function rects() {
  const { width, height } = win.getContentBounds();
  const x = sideWidth(), w = width - x, h = height - TOP, n = st.panes.length;
  const { col, row } = st.settings;
  const w1 = n > 1 ? Math.round((w - GAP) * col) : w, h1 = n > 2 ? Math.round((h - GAP) * row) : h;
  return st.panes.map((_, i) => {
    const right = i % 2, low = i > 1;
    return { x: x + (right ? w1 + GAP : 0), y: TOP + (low ? h1 + GAP : 0), width: right ? w - w1 - GAP : w1, height: low ? h - h1 - GAP : h1 };
  });
}

function layout() {
  const inset = st.panes.length > 1 ? 2 : 0;
  if (!modal) rects().forEach((r, i) => {
    if (st.panes[i] && !wiping.has(st.panes[i])) view(st.panes[i]).setBounds({ x: r.x + inset, y: r.y + inset, width: r.width - 2 * inset, height: r.height - 2 * inset });
  });
  for (const [id, v] of views) v.setVisible(!modal && st.panes.includes(id));
}

// Write to a second file first, so a crash mid-write cannot damage the real one.
function save() {
  clearTimeout(saveTimer);
  fs.writeFileSync(store() + '.tmp', JSON.stringify(st, null, 2));
  fs.renameSync(store() + '.tmp', store());
}
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };

function titleBar() {
  const c = st.settings.topColor, [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  win.setTitleBarOverlay?.({ color: c, symbolColor: r * 0.3 + g * 0.59 + b * 0.11 > 140 ? '#14161f' : '#eef1f8', height: TOP - 2 });
}

function trayMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: `AI Dock ${app.getVersion()}`, enabled: false },
    { label: 'Show AI Dock', click: () => win.show() },
    { type: 'separator' },
    ...st.services.map((s) => ({ label: s.name, click: () => { win.show(); actions.switch(s.id); } })),
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

// A closed or sleeping page takes keyboard focus with it, which would leave shortcuts dead.
const refocus = () => (views.get(target())?.webContents || win.webContents).focus();

function update() { save(); layout(); push(); trayMenu(); }

function drop(id) {
  const v = views.get(id);
  if (!v) return;
  win.contentView.removeChildView(v);
  v.webContents.close();
  views.delete(id);
  ready.delete(id);
  watch.delete(id);
  seen.delete(id);
}

// One message at a time at the bottom of the sidebar.
function notice(kind, { id, name } = {}) {
  clearTimeout(noticeTimer);
  toast = kind && { kind, id, name };
  if (kind) noticeTimer = setTimeout(actions.dismiss, kind === 'closed' ? 10000 : 6000);
}

// Each tab has its own partition, so nothing here can reach another tab. A page can try to
// save its login again while it closes, in storage or with a last request that outlives it, so cut
// the partition's network first, then close its pages, and only then clear.
async function wipeSession(id) {
  const ses = session.fromPartition('persist:' + id);
  const pages = webContents.getAllWebContents().filter((wc) => wc.session === ses);
  const closed = pages.map((wc) => new Promise((done) => { wc.once('destroyed', done); setTimeout(done, 3000); }));
  const tab = views.get(id)?.webContents;
  ses.webRequest.onBeforeRequest((_d, cb) => cb({ cancel: true }));
  try {
    drop(id);
    for (const wc of pages) if (wc !== tab) BrowserWindow.fromWebContents(wc)?.destroy(); // sign-in windows
    await Promise.all(closed);
    await ses.closeAllConnections();
    await Promise.all([ses.clearStorageData(), ses.clearCache(), ses.clearCodeCaches({}), ses.clearAuthCache()]);
    await ses.cookies.flushStore();
    ses.flushStorageData();
  } finally {
    ses.webRequest.onBeforeRequest(null);
  }
}

// An AppImage disappears from disk when it quits, together with Electron's own restart helper, so there
// the system shell waits for this process to end and opens it again. It first lets go of the files and
// sockets it inherited, which would keep the old copy mounted.
function relaunch(args) {
  if (!process.env.APPIMAGE) return app.relaunch({ args, execPath: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath });
  const wait = `[ -n "$BASH_VERSION" ] && for f in /proc/$$/fd/*; do n=\${f##*/}; [ "$n" -gt 2 ] && eval "exec $n>&-"; done
    i=0; while kill -0 "$0" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.2; i=$((i+1)); done; exec "$@"`;
  const shell = fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
  spawn(shell, ['-c', wait, String(process.pid), process.env.APPIMAGE, ...args], { cwd: '/', detached: true, stdio: 'ignore' }).unref();
}

const partitionDir = (id) => path.join(app.getPath('userData'), 'Partitions', id.toLowerCase());
// Cookies sit in the partition itself or in its Network folder, depending on the system.
function cookieDir() {
  const all = path.join(app.getPath('userData'), 'Partitions');
  const has = (sub) => fs.existsSync(all) && fs.readdirSync(all).some((p) => fs.existsSync(path.join(all, p, sub, 'Cookies')));
  return has('Network') || (process.platform === 'win32' && !has('')) ? 'Network' : '';
}

// Empty a pane. A lone pane shows another tab if there is one.
function vacate(id) {
  const i = st.panes.indexOf(id);
  if (i < 0) return;
  const rest = st.services.filter((s) => s.id !== id && !st.panes.includes(s.id));
  st.panes[i] = (rest.find((s) => views.has(s.id)) || (st.panes.length === 1 && rest[0]) || {}).id || null;
}

const actions = {
  ready: () => update(),
  switch(id) {
    if (!svc(id)) return;
    if (st.panes.includes(id)) focused = st.panes.indexOf(id);
    else st.panes[focused] = id;
    update();
    views.get(id)?.webContents.focus();
  },
  pane(i) { if (i in st.panes) { focused = i; push(); } },
  panes(n) {
    if (![1, 2, 4].includes(n)) return;
    const next = st.panes.slice(0, n);
    if (focused >= n) { next[n - 1] = st.panes[focused]; focused = n - 1; }
    const free = st.services.map((s) => s.id).filter((id) => !next.includes(id)).sort((a, b) => views.has(b) - views.has(a));
    while (next.length < n) next.push(null);
    st.panes = next.map((id) => id || free.shift() || null);
    update();
  },
  sidebar(px) {
    st.sidebarCollapsed = px < 130;
    if (!st.sidebarCollapsed) st.settings.sidebarWidth = Math.round(clamp(px, 170, 420));
    layout(); push(); saveSoon();
  },
  divide({ col, row }) {
    if (Number.isFinite(col)) st.settings.col = clamp(col, 0.2, 0.8);
    if (Number.isFinite(row)) st.settings.row = clamp(row, 0.2, 0.8);
    layout(); push(); saveSoon();
  },
  set(patch) {
    Object.assign(st.settings, validSettings(patch));
    titleBar(); push(); saveSoon();
  },
  reset() { st.settings = { ...SETTINGS }; st.notify = true; st.sidebarCollapsed = false; titleBar(); update(); },
  releases() { openWeb('https://github.com/AlvOps/ai-dock/releases'); },
  add({ name, url, color }) {
    const full = /^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://' + url.trim();
    try { new URL(full); } catch { return; }
    const id = 'svc_' + Date.now();
    st.services.push({ id, name: name.trim() || 'Custom AI', url: full, color });
    actions.switch(id);
  },
  // Closing leaves the tab's partition alone. Undo and reopen attach the same id, and so the same
  // partition, which is why the tab comes back signed in.
  close(id) {
    const at = st.services.findIndex((s) => s.id === id);
    if (at < 0) return;
    drop(id);
    const [s] = st.services.splice(at, 1);
    st.closed.unshift({ ...s, at, pane: st.panes.indexOf(id) });
    vacate(id);
    notice('closed', s);
    update();
    refocus();
  },
  reopen(id = st.closed[0]?.id) {
    const i = st.closed.findIndex((s) => s.id === id);
    if (i < 0 || wiping.has(id)) return;
    const { at, pane, ...s } = st.closed.splice(i, 1)[0];
    st.services.splice(Math.min(at ?? Infinity, st.services.length), 0, s);
    if (toast?.id === id) notice(null);
    if (st.panes[pane] === null) focused = pane; // back where it was, if that pane is still empty
    actions.switch(id);
  },
  // The renderer asks for confirmation first. An open tab stays and starts again signed out;
  // a closed one leaves the list, because there is nothing left to come back to.
  async wipe(id) {
    const s = svc(id) || st.closed.find((c) => c.id === id);
    if (!s || wiping.has(id)) return;
    wiping.add(id); // keeps layout() from loading the page again halfway through
    try {
      await wipeSession(id);
      st.closed = st.closed.filter((c) => c.id !== id);
      notice('wiped', s);
    } catch (e) {
      dialog.showMessageBox(win, { type: 'error', message: `Could not wipe the session of ${s.name}`, detail: `You may still be signed in. ${e.message}` });
    } finally {
      wiping.delete(id);
      update();
      refocus();
    }
  },
  startExport() {
    relaunch([...process.argv.slice(1).filter((a) => a !== '--export-sessions'), '--export-sessions']);
    app.quit();
  },
  async saveExport({ ids, password }) {
    if (!exporting || views.size) return { error: 'Start the export from Settings.' };
    const tabs = st.services.filter((s) => ids.includes(s.id));
    if (!tabs.length) return { error: 'Choose at least one tab.' };
    const { filePath, canceled } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), 'my-sessions.aidock'), filters: [{ name: 'AI Dock sessions', extensions: ['aidock'] }]
    });
    if (canceled) return { canceled: true };
    try {
      const data = await sessionFile.pack(tabs.map(({ id, name, url, color, icon }) => ({ tab: { name, url, color, icon }, files: sessionFile.collect(partitionDir(id)) })),
        { version: app.getVersion(), chrome: parseInt(process.versions.chrome, 10) }, password);
      fs.writeFileSync(filePath, data, { mode: 0o600 });
      return { file: path.basename(filePath) };
    } catch (e) { return { error: e.message }; }
  },
  endExport() { exporting = false; },
  async chooseImport() {
    const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'AI Dock sessions', extensions: ['aidock'] }] });
    incoming = filePaths[0] && { path: filePaths[0] };
    return incoming && path.basename(incoming.path);
  },
  async readImport(password) {
    try {
      const data = await sessionFile.unpack(fs.readFileSync(incoming.path), password);
      if (data.chrome > parseInt(process.versions.chrome, 10)) return { error: `This file comes from AI Dock ${data.version}. Update this computer first.` };
      incoming.tabs = data.tabs.map(({ tab, files }) => ({ files, tab: {
        id: 'svc_' + crypto.randomUUID(), name: String(tab.name).slice(0, 80), url: tab.url, color: isColor(tab.color) ? tab.color : '#6366f1',
        ...(/^https?:$/.test(URL.parse(tab.icon)?.protocol) && { icon: tab.icon })
      } })).filter(({ tab }) => validService(tab));
      return { tabs: incoming.tabs.map(({ tab }) => tab) };
    } catch (e) { return { error: e.message }; }
  },
  // Always adds new tabs, each with a partition nobody has used, so nothing here is overwritten.
  importTabs() {
    if (!incoming?.tabs?.length) return { error: 'There is nothing to import.' };
    try {
      for (const { tab, files } of incoming.tabs) sessionFile.restore(partitionDir(tab.id), files, cookieDir());
    } catch (e) {
      for (const { tab } of incoming.tabs) fs.rmSync(partitionDir(tab.id), { recursive: true, force: true });
      return { error: `Could not import: ${e.message}` };
    }
    const tabs = incoming.tabs.map(({ tab }) => tab);
    incoming = null;
    st.services.push(...tabs);
    st.panes[focused] = tabs[0].id;
    update();
    return { count: tabs.length };
  },
  cancelImport() { incoming = null; },
  dismiss() { notice(null); push(); },
  menu(id) {
    if (!svc(id)) return;
    Menu.buildFromTemplate([
      { label: 'Open', click: () => actions.switch(id) },
      { label: 'Sleep', enabled: views.has(id), click: () => actions.sleep(id) },
      { type: 'separator' },
      { label: 'Close', accelerator: 'Ctrl+W', registerAccelerator: false, click: () => actions.close(id) },
      { label: 'Wipe session\u2026', click: () => win.webContents.send('wipe', id) }
    ]).popup({ window: win });
  },
  sleep(id) {
    drop(id);
    vacate(id);
    update();
    refocus();
  },
  notify() { st.notify = st.notify === false; update(); },
  collapse() { st.sidebarCollapsed = !st.sidebarCollapsed; update(); },
  nav(a) {
    const wc = views.get(target())?.webContents;
    if (!wc) return;
    const h = wc.navigationHistory;
    if (a === 'back' && h.canGoBack()) h.goBack();
    if (a === 'forward' && h.canGoForward()) h.goForward();
    if (a === 'reload') wc.reload();
    if (a === 'home') wc.loadURL(svc(target()).url);
    if (a === 'external') openWeb(wc.getURL());
  },
  zoom() {
    const wc = views.get(target())?.webContents;
    if (!wc) return;
    const set = (f) => wc.setZoomFactor(Math.min(2, Math.max(0.5, f)));
    Menu.buildFromTemplate([
      { label: `Zoom: ${Math.round(wc.getZoomFactor() * 100)}%`, enabled: false },
      { label: 'Zoom in', click: () => set(wc.getZoomFactor() + 0.1) },
      { label: 'Zoom out', click: () => set(wc.getZoomFactor() - 0.1) },
      { label: 'Reset', click: () => set(1) }
    ]).popup({ window: win });
  },
  async modal(open) {
    let shots = [];
    if (open) {
      // A tab that has not painted yet can take long to capture. The dialog opens without its picture then.
      const late = new Promise((r) => setTimeout(r, 1000));
      shots = (await Promise.all([...views.values()].filter((v) => v.getVisible()).map(async (v) => {
        const image = await Promise.race([v.webContents.capturePage().catch(() => null), late]);
        return image && { ...v.getBounds(), src: image.toDataURL() };
      }))).filter(Boolean);
    }
    modal = open;
    layout();
    push();
    if (!open) refocus();
    return shots;
  }
};

if (!takeOver(app)) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.on('before-quit', () => { quitting = true; if (saveTimer) save(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    nativeUA = app.userAgentFallback;
    app.userAgentFallback = nativeUA.replace(/\s(Electron|ai-dock|AIDock)\/\S+/gi, '');
    Menu.setApplicationMenu(null);
    load();
    modal = exporting;
    win = new BrowserWindow({
      width: 1400, height: 880, minWidth: 940, minHeight: 620, backgroundColor: '#0b0d14', icon: ICON,
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#121520', symbolColor: '#eef1f8', height: 50 },
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    ipcMain.handle('do', (e, a, arg) => {
      if (!e.senderFrame?.url.startsWith('file://')) return;
      if (typeof a !== 'string' || !Object.prototype.hasOwnProperty.call(actions, a) || typeof actions[a] !== 'function') return;
      return actions[a](arg);
    });
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 }));
    tray.on('click', () => win.show());
    shortcuts(win.webContents);
    for (const ev of ['resize', 'maximize', 'unmaximize']) win.on(ev, () => { layout(); push(); });
    titleBar();
    win.on('focus', () => { win.flashFrame(false); push(); });
    poll();
    win.on('close', (e) => { if (quitting) return; e.preventDefault(); if (st.settings.closeToTray) win.hide(); else app.quit(); });
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  });
}
