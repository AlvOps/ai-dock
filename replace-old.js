// Closing the window leaves AI Dock in the tray, so after an update the old version is still running
// and would answer when the new one starts. Quit it first, so what you start is what runs.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// An AppImage mounts itself at a new path on every start, so compare the AppImage file instead.
function program(exe, env) {
  return env.APPDIR && env.APPIMAGE && exe.startsWith(env.APPDIR + '/') ? env.APPIMAGE : exe;
}

function running(pid) {
  try {
    const exe = fs.readlinkSync(`/proc/${pid}/exe`); // ends in " (deleted)" once a package manager replaced it
    if (path.basename(exe).replace(' (deleted)', '') !== 'ai-dock') return null;
    const env = Object.fromEntries(fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    return program(exe, env);
  } catch { return null; }
}

// The owner of Electron's single-instance lock, if it is a different program than this one.
function quitLinux(userData) {
  let lock;
  try { lock = fs.readlinkSync(path.join(userData, 'SingletonLock')); } catch { return; }
  const cut = lock.lastIndexOf('-'), pid = Number(lock.slice(cut + 1));
  if (lock.slice(0, cut) !== os.hostname() || !(pid > 1)) return;
  const other = running(pid);
  if (!other || other === program(process.execPath, process.env)) return;
  for (const [signal, tries] of [['SIGTERM', 50], ['SIGKILL', 20]]) {
    try { process.kill(pid, signal); } catch { return; }
    for (let i = 0; i < tries; i++) { pause(100); if (!running(pid)) return; }
  }
}

// Asking the old window to close would only hide it in the tray, so stop its processes.
function quitWindows() {
  const script = `$old = Get-Process -Name 'AI Dock' -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -ne $env:AI_DOCK_EXE }
    if ($old) { $old | Stop-Process -Force; $old | Wait-Process -Timeout 8 -ErrorAction SilentlyContinue }`;
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { env: { ...process.env, AI_DOCK_EXE: process.execPath }, windowsHide: true, timeout: 20000, stdio: 'ignore' });
  } catch {}
}

// Returns true when this process may run. False means the same version is already open.
module.exports = function takeOver(app) {
  const name = path.basename(process.execPath);
  if (process.platform === 'linux' && name === 'ai-dock') quitLinux(app.getPath('userData'));
  if (app.requestSingleInstanceLock()) return true;
  if (process.platform !== 'win32' || name !== 'AI Dock.exe') return false;
  quitWindows();
  return app.requestSingleInstanceLock();
};
