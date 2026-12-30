const { app, BrowserWindow, WebContentsView, Tray, Menu, ipcMain, shell, session, dialog, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const ICON = path.join(__dirname, 'build', 'icon.png');
const OAUTH = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com', 'github.com', 'auth0.com', 'okta.com'];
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

let win, tray, st, quitting = false, modal = false, focused = 0;
const views = new Map();
const ready = new Set(), watch = new Map();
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
const splitting = () => Boolean(st.splitEnabled && svc(st.splitServiceId) && st.splitServiceId !== st.activeServiceId);
const target = () => (splitting() && focused ? st.splitServiceId : st.activeServiceId);
const openWeb = (url) => { if (/^https?:/i.test(url)) shell.openExternal(url); };

function load() {
  try { st = JSON.parse(fs.readFileSync(store(), 'utf8')); } catch {}
  if (!st?.services?.length) st = { services: DEFAULTS, activeServiceId: 'gemini' };
}

function push() {
  if (!win || win.isDestroyed()) return;
  for (const id of ready) if (watching(id)) ready.delete(id);
  const url = views.get(target())?.webContents.getURL() || svc(target())?.url;
  win.webContents.send('state', { ...st, split: splitting(), focused, target: target(), awake: [...views.keys()], ready: [...ready], url });
}

function shortcuts(wc) {
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !i.control || i.alt) return;
    const n = st.services.length;
    const cur = st.services.findIndex((s) => s.id === st.activeServiceId);
    if (i.key >= '1' && i.key <= '9' && st.services[i.key - 1]) actions.switch(st.services[i.key - 1].id);
    else if (i.key === 'Tab') actions.switch(st.services[(cur + (i.shift ? n - 1 : 1)) % n].id);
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
  wc.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.origin === new URL(s.url).origin || OAUTH.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: prefs } };
      }
    } catch {}
    openWeb(url);
    return { action: 'deny' };
  });
  wc.on('context-menu', () => Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]).popup({ window: win }));
  wc.on('focus', () => { focused = splitting() && id === st.splitServiceId ? 1 : 0; push(); });
  wc.on('did-navigate', push);
  wc.on('did-navigate-in-page', push);
  wc.on('page-favicon-updated', (_e, urls) => { if (urls[0]) { s.icon = urls[0]; save(); push(); } });
  shortcuts(wc);
  identifyToGoogle(wc.session);
  wc.loadURL(s.url);
  win.contentView.addChildView(v);
  views.set(id, v);
  return v;
}

function layout() {
  const { width, height } = win.getContentBounds();
  const x = st.sidebarCollapsed ? 68 : 232;
  const ids = modal ? [] : splitting() ? [st.activeServiceId, st.splitServiceId] : [st.activeServiceId];
  const w = Math.floor((width - x) / (ids.length || 1));
  const pad = ids.length > 1 ? 2 : 0;
  ids.forEach((id, i) => view(id).setBounds({ x: x + i * w + pad, y: 52 + pad, width: w - 2 * pad, height: height - 52 - 2 * pad }));
  for (const [id, v] of views) v.setVisible(ids.includes(id));
}

const save = () => fs.writeFileSync(store(), JSON.stringify(st, null, 2));

function trayMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show AI Dock', click: () => win.show() },
    { type: 'separator' },
    ...st.services.map((s) => ({ label: s.name, click: () => { win.show(); actions.switch(s.id); } })),
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

function update() { save(); layout(); push(); trayMenu(); }

function drop(id) {
  const v = views.get(id);
  if (!v) return;
  win.contentView.removeChildView(v);
  v.webContents.close();
  views.delete(id);
  ready.delete(id);
  watch.delete(id);
}

const actions = {
  ready: () => update(),
  switch(id) {
    if (!svc(id)) return;
    if (st.splitServiceId === id) st.splitServiceId = st.activeServiceId;
    st.activeServiceId = id;
    focused = 0;
    update();
  },
  add({ name, url, color }) {
    const full = /^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://' + url.trim();
    try { new URL(full); } catch { return; }
    const id = 'svc_' + Date.now();
    st.services.push({ id, name: name.trim() || 'Custom AI', url: full, color });
    actions.switch(id);
  },
  async remove(id) {
    if (st.services.length < 2) return;
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Cancel', 'Remove'], defaultId: 0, cancelId: 0,
      message: `Remove ${svc(id).name} and sign out?`,
      detail: 'Its saved login and site data on this computer will be deleted.'
    });
    if (response !== 1) return;
    drop(id);
    st.services = st.services.filter((s) => s.id !== id);
    if (st.activeServiceId === id) st.activeServiceId = st.services[0].id;
    if (st.splitServiceId === id) st.splitEnabled = false;
    await session.fromPartition('persist:' + id).clearStorageData();
    update();
  },
  sleep(id) {
    if (st.services.length < 2) return;
    drop(id);
    if (st.splitServiceId === id) st.splitEnabled = false;
    if (st.activeServiceId === id) st.activeServiceId = (st.services.find((s) => views.has(s.id)) || st.services.find((s) => s.id !== id)).id;
    focused = 0;
    update();
  },
  notify() { st.notify = st.notify === false; update(); },
  split() {
    st.splitEnabled = !splitting();
    if (!svc(st.splitServiceId) || st.splitServiceId === st.activeServiceId) {
      st.splitServiceId = st.services.find((s) => s.id !== st.activeServiceId)?.id;
    }
    focused = 0;
    update();
  },
  second(id) { st.splitServiceId = id; focused = 1; update(); },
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
      shots = await Promise.all([...views.values()].filter((v) => v.getVisible()).map(async (v) =>
        ({ ...v.getBounds(), src: (await v.webContents.capturePage()).toDataURL() })));
    }
    modal = open;
    layout();
    return shots;
  }
};

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    nativeUA = app.userAgentFallback;
    app.userAgentFallback = nativeUA.replace(/\s(Electron|ai-dock|AIDock)\/\S+/gi, '');
    Menu.setApplicationMenu(null);
    load();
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
    for (const ev of ['resize', 'maximize', 'unmaximize']) win.on(ev, layout);
    win.on('focus', () => { win.flashFrame(false); push(); });
    poll();
    win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  });
}
