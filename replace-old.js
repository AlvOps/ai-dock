// Linux: closing the window leaves AI Dock in the tray, so after an update the old version is still
// running and would answer when the new one starts. Quit it first. Must run before Electron's
// single-instance lock is requested.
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

module.exports = function replaceOld(userData) {
  if (process.platform !== 'linux' || path.basename(process.execPath) !== 'ai-dock') return;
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
};
