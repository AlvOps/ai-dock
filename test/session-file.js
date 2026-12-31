// Checks the .aidock format on its own: nothing readable inside, and nothing unsafe gets in.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { pack, unpack, collect, restore } = require('../session-file');

const PASSWORD = 'correct horse battery';
const pass = (text) => console.log('ok: ' + text);
const file = (name, text = 'SECRET-TOKEN') => ({ name, data: Buffer.from(text) });
const tab = { name: 'Chat', url: 'https://chat.example/', color: '#4285F4' };

(async () => {
  const good = [file('Cookies'), file('Cookies-journal', ''), file('Local Storage/leveldb/000005.ldb'), file('IndexedDB/https_x_0.indexeddb.leveldb/CURRENT')];
  const data = await pack([{ tab, files: good }], { chrome: 1 }, PASSWORD);
  assert.deepStrictEqual((await unpack(data, PASSWORD)).tabs, [{ tab, files: good }]);
  assert(!data.includes('SECRET') && !data.includes('chat.example'));
  pass('a file opens with its password and shows nothing without it');

  await assert.rejects(unpack(data, PASSWORD + '!'), /Wrong password/);
  for (const at of [20, 40, 50, data.length - 1]) {
    const bad = Buffer.from(data); bad[at] ^= 1;
    await assert.rejects(unpack(bad, PASSWORD), /Wrong password, or the file is damaged/);
  }
  await assert.rejects(unpack(data.subarray(0, -5), PASSWORD), /damaged/);
  await assert.rejects(unpack(Buffer.from('hello'), PASSWORD), /not an AI Dock/);
  await assert.rejects(pack([], {}, 'short'), /12 characters/);
  pass('wrong passwords, changed files and short passwords are refused');

  for (const name of ['../evil', 'Local Storage/../../evil', 'Local Storage/./x', '/etc/passwd', 'C:\\evil', 'Local Storage\\..\\..\\evil', 'Local Storage/x:y', 'Preferences', 'Service Worker/x', 'Local Storage/leveldb/LOCK', 'Cookies/x', 'IndexedDB//x', 'Local Storage/a\0b']) {
    await assert.rejects(unpack(await pack([{ tab, files: [file(name)] }], {}, PASSWORD), PASSWORD), /cannot be read/, name);
    assert.throws(() => restore(os.tmpdir(), [file(name)]), /cannot be read/, name);
  }
  pass('a file cannot write outside the storage of its own tabs');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-dock-file-'));
  restore(path.join(dir, 'a'), good, 'Network');
  assert(fs.existsSync(path.join(dir, 'a/Network/Cookies')));
  fs.mkdirSync(path.join(dir, 'a/Cache')); fs.writeFileSync(path.join(dir, 'a/Cache/x'), 'x');
  const names = (l) => l.map((f) => f.name).sort();
  assert.deepStrictEqual(names(collect(path.join(dir, 'a'))), names(good));
  assert.throws(() => restore(path.join(dir, 'a'), good, 'Network'), /EEXIST/);
  fs.rmSync(dir, { recursive: true });
  pass('both cookie locations work, caches stay out, and existing files are never replaced');
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
