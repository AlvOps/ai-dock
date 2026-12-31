// Starts a packaged app, asks it to export and checks that it comes back by itself in export mode.
// Usage: node test/relaunch.js <program> [arguments]
const { spawn } = require('child_process');
const PORT = 9333, [program, ...args] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function ui(js) {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = list.find((t) => t.url.startsWith('file://') && t.url.includes('renderer/index.html'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true } }));
  const answer = await Promise.race([new Promise((ok) => { ws.onmessage = (m) => ok(JSON.parse(m.data)); }), wait(3000)]);
  ws.close();
  return answer?.result?.result?.value;
}
async function until(js, what) {
  for (let i = 0; i < 60; i++) { try { if (await ui(js)) return console.log('ok: ' + what); } catch {} await wait(1000); }
  console.error('FAILED: ' + what); process.exit(1);
}
(async () => {
  spawn(program, [...args, `--remote-debugging-port=${PORT}`], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref();
  await until("typeof s==='object'&&!!s&&!s.exporting", 'the app is open');
  await ui("dock.send('startExport');0");
  await until("s.exporting&&document.querySelector('#stept').textContent==='Choose what to take'", 'it restarted by itself and asks what to export');
  await ui("document.querySelector('#stepc').click();0");
  await until("!document.querySelector('#step').open", 'cancelling goes back to normal');
  process.exit(0);
})();
