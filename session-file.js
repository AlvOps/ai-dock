// Reads and writes .aidock files: tabs together with everything their sites stored, always encrypted.
//
// Layout: MAGIC, salt (16), iv (12), tag (16), then AES-256-GCM of gzip(length, JSON index, file bytes).
// The key comes from the password through scrypt. GCM also detects any change to the file.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const zlib = require('zlib');

const MAGIC = Buffer.from('AIDOCK-SESSIONS-1\n');
const HEAD = MAGIC.length + 44;
const LIMIT = 1024 ** 3;
const MIN_PASSWORD = 12;
const scrypt = promisify(crypto.scrypt), gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const keyFor = (password, salt) => scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });

// What keeps a login. Caches are left out, and an import can never write anywhere else.
const KEEP = /^(Cookies(-journal)?|(Local Storage|Session Storage|IndexedDB)(\/[^/\\:*?"<>|\0]+){1,6})$/;
const SKIP = /(^|\/)(LOCK|LOG|LOG\.old)$/;
const allowed = (name) => typeof name === 'string' && KEEP.test(name) && !SKIP.test(name) && !name.split('/').some((p) => /^\.+$/.test(p));

class SessionFileError extends Error {}

function collect(partition) {
  const files = [];
  const walk = (dir, prefix) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const e of entries) {
      const name = prefix + e.name;
      if (e.isDirectory()) { if (prefix || ['Local Storage', 'Session Storage', 'IndexedDB'].includes(e.name)) walk(path.join(dir, e.name), name + '/'); }
      else if (e.isFile() && allowed(name)) files.push({ name, data: fs.readFileSync(path.join(dir, e.name)) });
    }
  };
  walk(partition, '');
  if (!files.some((f) => f.name === 'Cookies')) walk(path.join(partition, 'Network'), ''); // some systems keep cookies here
  return files;
}

async function pack(tabs, info, password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new SessionFileError(`Use at least ${MIN_PASSWORD} characters.`);
  const bodies = [];
  const index = { ...info, tabs: tabs.map(({ tab, files }) => ({ ...tab, files: files.map((f) => { bodies.push(f.data); return [f.name, f.data.length]; }) })) };
  const json = Buffer.from(JSON.stringify(index)), length = Buffer.alloc(4);
  length.writeUInt32LE(json.length);
  if (bodies.reduce((n, b) => n + b.length, json.length) > LIMIT) throw new SessionFileError('These tabs store more than 1 GB. Export fewer at a time.');
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', await keyFor(password, salt), iv).setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(await gzip(Buffer.concat([length, json, ...bodies]))), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

async function unpack(file, password) {
  if (file.length <= HEAD || !file.subarray(0, MAGIC.length).equals(MAGIC)) throw new SessionFileError('This is not an AI Dock session file.');
  const at = MAGIC.length, salt = file.subarray(at, at + 16), iv = file.subarray(at + 16, at + 28), tag = file.subarray(at + 28, HEAD);
  let raw;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', await keyFor(String(password), salt), iv).setAAD(MAGIC).setAuthTag(tag);
    raw = Buffer.concat([decipher.update(file.subarray(HEAD)), decipher.final()]);
  } catch { throw new SessionFileError('Wrong password, or the file is damaged.'); }
  try {
    const data = await gunzip(raw, { maxOutputLength: LIMIT + 1024 });
    let pos = 4 + data.readUInt32LE(0);
    const index = JSON.parse(data.subarray(4, pos).toString());
    const tabs = index.tabs.map(({ files, ...tab }) => ({ tab, files: files.map(([name, size]) => {
      if (!allowed(name) || !Number.isSafeInteger(size) || size < 0 || pos + size > data.length) throw new Error('bad entry');
      return { name, data: data.subarray(pos, pos += size) };
    }) }));
    return { ...index, tabs };
  } catch { throw new SessionFileError('This session file cannot be read.'); }
}

function restore(partition, files, cookieDir = '') {
  for (const f of files) {
    if (!allowed(f.name)) throw new SessionFileError('This session file cannot be read.');
    const to = path.join(partition, f.name.startsWith('Cookies') ? cookieDir : '', f.name);
    fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
    fs.writeFileSync(to, f.data, { mode: 0o600, flag: 'wx' });
  }
}

module.exports = { collect, pack, unpack, restore, SessionFileError, MIN_PASSWORD };
