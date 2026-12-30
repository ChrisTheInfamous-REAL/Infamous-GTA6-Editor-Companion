// Jailbroken PS5 tools: save manager over FTP, payload sender and console check.
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const os = require('node:os');
const { isVirtualAdapterName } = require('./discovery.cjs');
const { applyWorkspacePages, fileVersion } = require('./editor_pages.cjs');
const editorBytes = require('./editor_bytes.js');

const LOADER_PORT = 9021;
const CONTROL_PORT = 9024;
const SAVEMGR_PORT = 8082;
const FTP_PORTS = [2121, 1337];
const MAX_PAYLOAD = 64 * 1024 * 1024;
const PFS_KEY_OFFSET = 0x800;
const SEGMENT = /^[^/\\\x00-\x1f]{1,200}$/;

const checkHost = host => {
  if (net.isIP(String(host)) !== 4) throw new Error('Enter the jailbroken PS5 IPv4 address.');
  return String(host);
};

function connect(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const fail = error => { socket.destroy(); reject(error); };
    socket.setTimeout(timeoutMs, () => fail(new Error(`No answer from ${host}:${port}.`)));
    socket.once('error', fail);
    socket.once('connect', () => { socket.removeListener('error', fail); socket.on('error', () => {}); resolve(socket); });
  });
}

class Ftp {
  constructor(host, socket) {
    this.host = host;
    this.socket = socket;
    this.text = '';
    this.replies = [];
    this.waiting = null;
    this.closed = false;
    socket.on('data', data => { this.text += data.toString('latin1'); this.parse(); });
    socket.on('close', () => { this.closed = true; this.waiting?.reject(new Error('The PS5 closed the FTP connection.')); });
    socket.on('timeout', () => socket.destroy());
  }

  static async open(host, port, timeoutMs = 15000) {
    const ftp = new Ftp(checkHost(host), await connect(host, port, timeoutMs));
    ftp.socket.setTimeout(timeoutMs);
    try {
      await ftp.reply([220]);
      const user = await ftp.command('USER anonymous', [230, 331]);
      if (user.code === 331) await ftp.command('PASS anonymous', [230]);
      await ftp.command('TYPE I', [200]);
    } catch (error) { ftp.close(); throw error; }
    return ftp;
  }

  parse() {
    for (;;) {
      // A reply ends at the first line that starts with three digits and a space.
      const end = /(^|\n)(\d{3}) [^\n]*\n/.exec(this.text);
      if (!end) return;
      const stop = end.index + end[0].length;
      this.replies.push({ code: Number(end[2]), text: this.text.slice(0, stop).trim() });
      this.text = this.text.slice(stop);
      this.waiting?.resolve();
    }
  }

  async reply(accepted) {
    while (!this.replies.length) {
      if (this.closed) throw new Error('The PS5 closed the FTP connection.');
      await new Promise((resolve, reject) => { this.waiting = { resolve, reject }; });
      this.waiting = null;
    }
    const reply = this.replies.shift();
    if (!accepted.includes(reply.code)) throw new Error(`The PS5 FTP server answered: ${reply.text.slice(0, 200)}`);
    return reply;
  }

  command(line, accepted) {
    if (/[\r\n]/.test(line)) throw new Error('Invalid file name.');
    this.socket.write(`${line}\r\n`, 'utf8');   // the PS5 stores the bytes sent, and lists are read as UTF-8
    return this.reply(accepted);
  }

  async transfer(line, move) {
    const { text } = await this.command('PASV', [227]);
    const numbers = /(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/.exec(text);
    if (!numbers) throw new Error('The PS5 FTP server sent an invalid passive reply.');
    // Always use the console's own address; the advertised one can be wrong.
    const data = await connect(this.host, Number(numbers[5]) * 256 + Number(numbers[6]), 30000);
    data.setTimeout(30000, () => data.destroy(new Error('The FTP transfer stalled.')));
    // Large transfers keep the control connection quiet.
    this.socket.setTimeout(0);
    try {
      await this.command(line, [125, 150]);
      await move(data);
      await this.reply([226, 250]);
    } finally {
      data.destroy();
      this.socket.setTimeout(15000);
    }
  }

  async list(directory) {
    await this.command(`CWD ${directory}`, [250]);
    const chunks = [];
    await this.transfer('LIST', async data => { for await (const chunk of data) chunks.push(chunk); });
    const entries = [];
    for (const line of Buffer.concat(chunks).toString('utf8').split(/\r?\n/)) {
      const match = /^([d-])\S{9}\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+ (.+)$/.exec(line);
      if (match && match[3] !== '.' && match[3] !== '..' && SEGMENT.test(match[3])) {
        entries.push({ directory: match[1] === 'd', size: Number(match[2]), name: match[3] });
      }
    }
    return entries;
  }

  // The last part of a text file, or '' when the file is not there.
  async tail(remote, limit) {
    let size;
    try { size = Number((await this.command(`SIZE ${remote}`, [213])).text.slice(4)); }
    catch (error) { if (/answered: 5\d\d/.test(error.message)) return ''; throw error; }
    if (size > limit) await this.command(`REST ${size - limit}`, [350]);
    const chunks = [];
    await this.transfer(`RETR ${remote}`, async data => { for await (const chunk of data) chunks.push(chunk); });
    return Buffer.concat(chunks).toString('utf8');
  }

  download(remote, local) {
    return this.transfer(`RETR ${remote}`, data => pipeline(data, fs.createWriteStream(local)));
  }

  upload(local, remote) {
    return this.transfer(`STOR ${remote}`, data => pipeline(fs.createReadStream(local), data));
  }

  close() {
    if (!this.closed) this.socket.end('QUIT\r\n');
    setTimeout(() => this.socket.destroy(), 500).unref();
  }
}

async function withFtp(host, port, action) {
  const ftp = await Ftp.open(host, port);
  try { return await action(ftp); } finally { ftp.close(); }
}

const optional = promise => promise.catch(error => {
  if (/answered: 550/.test(error.message)) return [];
  throw error;
});

// Reads a small console file into memory, or null when it is missing or too large.
async function readSmall(ftp, remote, limit = 2 * 1024 * 1024) {
  try {
    const size = Number((await ftp.command(`SIZE ${remote}`, [213])).text.slice(4));
    if (!(size <= limit)) return null;
  } catch (error) {
    if (/answered: 5\d\d/.test(error.message)) return null;
    throw error;
  }
  const chunks = [];
  try {
    await ftp.transfer(`RETR ${remote}`, async data => { for await (const chunk of data) chunks.push(chunk); });
  } catch (error) {
    if (/answered: 5\d\d/.test(error.message)) return null;
    throw error;
  }
  return Buffer.concat(chunks);
}

function sfoTitle(bytes) {
  if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== '\0PSF') return '';
  const keys = bytes.readUInt32LE(8), values = bytes.readUInt32LE(12), count = bytes.readUInt32LE(16);
  for (let index = 0; index < count && 20 + index * 16 + 16 <= bytes.length; index++) {
    const at = 20 + index * 16, key = keys + bytes.readUInt16LE(at);
    if (bytes.toString('latin1', key, bytes.indexOf(0, key)) !== 'TITLE') continue;
    const value = values + bytes.readUInt32LE(at + 12);
    return bytes.toString('utf8', value, value + bytes.readUInt32LE(at + 4)).replace(/\0.*$/s, '');
  }
  return '';
}

function jsonTitle(bytes) {
  try {
    const localized = JSON.parse(bytes.toString('utf8').replace(/^\ufeff/, '')).localizedParameters;
    return String(localized['en-US']?.titleName || localized[localized.defaultLanguage]?.titleName || '');
  } catch { return ''; }
}

// Names from the PlayStation catalogs shipped with the app.
function catalogNames(directory, titles) {
  const names = {};
  for (const file of ['PS5_Titles.tsv', 'PS4_Titles.tsv']) {
    let text = '';
    try { text = fs.readFileSync(path.join(directory, file), 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const [id, , name] = line.split('\t');
      const title = id?.split('_')[0];
      if (titles.has(title) && name) names[title] ||= name;
    }
  }
  return names;
}

async function gameInfo(ftp, title) {
  let name = '', icon = '';
  for (const root of ['/user/appmeta', '/system_data/priv/appmeta']) {
    if (!name) {
      const json = await readSmall(ftp, `${root}/${title}/param.json`);
      if (json) name = jsonTitle(json);
    }
    if (!name) {
      const sfo = await readSmall(ftp, `${root}/${title}/param.sfo`);
      if (sfo) name = sfoTitle(sfo);
    }
    if (!icon) {
      const png = await readSmall(ftp, `${root}/${title}/icon0.png`);
      if (png) icon = `data:image/png;base64,${png.toString('base64')}`;
    }
    if (name && icon) break;
  }
  return { name, icon };
}

// Saves with the PSN user they belong to and the game they are from.
function listSaves(host, port, catalogDirectory = '') {
  return withFtp(host, port, async ftp => {
    const saves = [], users = {}, games = {};
    for (const user of await ftp.list('/user/home')) {
      if (!user.directory || !/^[0-9a-f]{8}$/i.test(user.name)) continue;
      const name = await readSmall(ftp, `/user/home/${user.name}/username.dat`, 256);
      users[user.name] = name?.toString('utf8').split('\0')[0].trim() || `User ${user.name}`;
      for (const [platform, folder] of [['ps5', 'savedata_prospero'], ['ps4', 'savedata']]) {
        const root = `/user/home/${user.name}/${folder}`;
        for (const title of await optional(ftp.list(root))) {
          if (!title.directory) continue;
          const files = await optional(ftp.list(`${root}/${title.name}`));
          for (const file of files) {
            if (file.directory || file.name.endsWith('.bin') || (platform === 'ps4' && !file.name.startsWith('sdimg_'))) continue;
            saves.push({ user: user.name, platform, title: title.name,
              name: platform === 'ps4' ? file.name.slice(6) : file.name, size: file.size });
          }
        }
      }
    }
    const titles = new Set(saves.map(save => save.title));
    const catalog = catalogDirectory ? catalogNames(catalogDirectory, titles) : {};
    for (const title of titles) {
      const found = await gameInfo(ftp, title);
      games[title] = { name: found.name || catalog[title] || '', icon: found.icon };
    }
    return { saves, users, games };
  });
}

// The remote files that make up one save. PS4 keeps its key in a second file.
function saveFiles({ user, platform, title, name } = {}) {
  if (!/^[0-9a-f]{8}$/i.test(user) || !['ps4', 'ps5'].includes(platform)
      || ![title, name].every(part => typeof part === 'string' && SEGMENT.test(part) && part !== '.' && part !== '..')) {
    throw new Error('Choose a save from the list.');
  }
  const folder = `/user/home/${user}/${platform === 'ps5' ? 'savedata_prospero' : 'savedata'}/${title}`;
  const names = platform === 'ps5' ? [name] : [`sdimg_${name}`, `${name}.bin`];
  return names.map(file => ({ file, remote: `${folder}/${file}` }));
}

async function downloadFiles(ftp, files, directory) {
  await fs.promises.mkdir(directory, { recursive: true });
  for (const { file, remote } of files) {
    const local = path.join(directory, file);
    const size = Number((await ftp.command(`SIZE ${remote}`, [213])).text.slice(4));
    await ftp.download(remote, `${local}.part`);
    if ((await fs.promises.stat(`${local}.part`)).size !== size) throw new Error(`The download of ${file} was incomplete.`);
    await fs.promises.rename(`${local}.part`, local);
  }
}

function backupFolder(root, save) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(root, save.user, save.title, `${save.name}-${stamp}`);
}

// A folder picked by the user gets one new subfolder, so nothing in it is overwritten.
function downloadFolder(root, save) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(root, `${save.title}-${save.name}-${stamp}`);
}

function backupSave(host, port, save, root, layout = backupFolder) {
  const files = saveFiles(save);
  const directory = layout(root, save);
  return withFtp(host, port, async ftp => { await downloadFiles(ftp, files, directory); return directory; });
}

// Every save of one game, side by side in a single folder, over one connection.
function backupSaves(host, port, saves, root, layout = backupFolder) {
  const [first] = Array.isArray(saves) ? saves : [];
  if (!first || !saves.every(save => ['user', 'platform', 'title'].every(key => save?.[key] === first[key]))) {
    throw new Error('Choose a game from the list.');
  }
  const files = saves.flatMap(saveFiles);
  const directory = layout(root, { ...first, name: 'all-saves' });
  return withFtp(host, port, async ftp => { await downloadFiles(ftp, files, directory); return directory; });
}

async function digest(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Local files that will replace the save, checked before anything is touched.
async function replacementFiles(save, selected) {
  const files = saveFiles(save);
  const sources = save.platform === 'ps5' ? [selected] : [selected, path.join(path.dirname(selected), `${save.name}.bin`)];
  for (const source of sources) {
    const stat = await fs.promises.stat(source).catch(() => null);
    if (!stat?.isFile() || !stat.size) throw new Error(`Missing file: ${path.basename(source)}`);
  }
  if (save.platform === 'ps5') {
    const handle = await fs.promises.open(selected, 'r');
    try {
      const magic = Buffer.alloc(8);
      await handle.read(magic, 0, 8, PFS_KEY_OFFSET);
      if (magic.toString('latin1') !== 'pfsSKKey') throw new Error('That is not an encrypted PS5 save image. Encrypt the save first.');
    } finally { await handle.close(); }
  }
  return files.map((entry, index) => ({ ...entry, source: sources[index] }));
}

// Back up the save on this PC, overwrite it, then read it back. Restore on any mismatch.
async function replaceSave(host, port, save, selected, root) {
  const files = await replacementFiles(save, selected);
  const backup = backupFolder(root, save);
  await withFtp(host, port, ftp => downloadFiles(ftp, files, backup));
  const check = path.join(backup, 'verify.part');
  try {
    await withFtp(host, port, async ftp => {
      for (const { source, remote, file } of files) {
        await ftp.upload(source, remote);
        await ftp.download(remote, check);
        if (await digest(check) !== await digest(source)) throw new Error(`${file} did not arrive intact.`);
      }
    });
  } catch (error) {
    try {
      await withFtp(host, port, async ftp => {
        for (const { file, remote } of files) await ftp.upload(path.join(backup, file), remote);
      });
    } catch {
      throw new Error(`${error.message} Restoring the original also failed. Your copy is in ${backup}`);
    }
    throw new Error(`${error.message} The original save was put back.`);
  } finally { await fs.promises.rm(check, { force: true }); }
  return backup;
}

async function sendPayload(host, file, port = LOADER_PORT) {
  checkHost(host);
  const handle = await fs.promises.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const magic = Buffer.alloc(4);
    await handle.read(magic, 0, 4, 0);
    if (magic.toString('latin1') !== '\x7fELF') throw new Error('Choose a PS5 ELF payload.');
    if (size > MAX_PAYLOAD) throw new Error('That payload is larger than 64 MB.');
    const bytes = await handle.readFile();
    const socket = await connect(host, port, 10000);
    socket.setTimeout(30000, () => socket.destroy(new Error('Sending the payload timed out.')));
    socket.resume();
    await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.end(bytes, resolve);
    });
    setTimeout(() => socket.destroy(), 3000).unref();
    return size;
  } finally { await handle.close(); }
}

async function portOpen(host, port, timeoutMs = 2000) {
  try { (await connect(host, port, timeoutMs)).destroy(); return true; } catch { return false; }
}

async function findFtp(host, timeoutMs) {
  for (const port of FTP_PORTS) if (await portOpen(host, port, timeoutMs)) return port;
  return null;
}

// The helper's control port answers on its own thread, so it replies even while a save job runs.
async function helperAlive(host, port = CONTROL_PORT, timeoutMs = 2000) {
  let socket;
  try { socket = await connect(host, port, timeoutMs); } catch { return false; }
  return new Promise(resolve => {
    let buffer = Buffer.alloc(0);
    const finish = alive => { socket.destroy(); resolve(alive); };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('close', () => finish(false));
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      if (buffer.length > 1024) return finish(false);
      if (buffer.length >= 4 && buffer.length >= buffer.readUInt32BE() + 4) {
        finish(buffer.includes('garlic-local-control-v1'));
      }
    });
  });
}

// Quick checks by default; "full" also touches the loader and key ports.
async function consoleStatus(host, full) {
  checkHost(host);
  const [ftpPort, helper, savemgr, loader, keys] = await Promise.all([
    findFtp(host), helperAlive(host), portOpen(host, SAVEMGR_PORT, 1200),
    full ? portOpen(host, LOADER_PORT) : undefined, full ? portOpen(host, 9022) : undefined,
  ]);
  return { ftpPort, helper, savemgr, ...(full ? { loader, keys } : {}) };
}

// Every address in the /24 around each home-network adapter.
function scanTargets(interfaces = os.networkInterfaces()) {
  const targets = new Set(), own = new Set();
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (isVirtualAdapterName(name)) continue;
    for (const item of addresses || []) {
      if (item.internal || item.family !== 'IPv4' || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address)) continue;
      own.add(item.address);
      const prefix = item.address.slice(0, item.address.lastIndexOf('.') + 1);
      for (let last = 1; last < 255; last++) targets.add(prefix + last);
    }
  }
  return [...targets].filter(host => !own.has(host));
}

async function scanNetwork(targets = scanTargets(), workers = 48) {
  const queue = [...targets], found = [];
  await Promise.all(Array.from({ length: workers }, async () => {
    for (let host = queue.shift(); host; host = queue.shift()) {
      const [loader, helper, ftpPort] = await Promise.all([
        portOpen(host, LOADER_PORT, 700), portOpen(host, CONTROL_PORT, 700), findFtp(host, 700),
      ]);
      if (loader || helper || ftpPort) found.push({ host, loader, helper, ftpPort });
    }
  }));
  const rank = item => (item.helper ? 4 : 0) + (item.loader ? 2 : 0) + (item.ftpPort ? 1 : 0);
  return found.sort((a, b) => rank(b) - rank(a) || a.host.localeCompare(b.host, undefined, { numeric: true }));
}

// ---- File manager ----
const PROTECTED = new Set(['system', 'system_ex', 'system_data', 'preinst', 'preinst2', 'dev']);

function remotePath(value) {
  const parts = String(value).split('/').filter(Boolean);
  if (typeof value !== 'string' || !value.startsWith('/') || parts.some(part => part === '.' || part === '..' || !SEGMENT.test(part))) {
    throw new Error('Invalid PS5 path.');
  }
  return `/${parts.join('/')}`;
}

// System areas are read-only here; top-level folders and user homes cannot be removed or renamed.
function writable(value, changingEntry = false) {
  const clean = remotePath(value), parts = clean.split('/').filter(Boolean);
  if (PROTECTED.has(parts[0]) || (changingEntry && (parts.length < 2 || (parts[0] === 'user' && parts[1] === 'home' && parts.length < 4)))) {
    throw new Error(`${clean} is protected.`);
  }
  return clean;
}

const join = (directory, name) => {
  if (!SEGMENT.test(name) || name === '.' || name === '..') throw new Error('Invalid name.');
  return `${directory === '/' ? '' : directory}/${name}`;
};

function listDirectory(host, port, directory) {
  const clean = remotePath(directory);
  return withFtp(host, port, async ftp => ({ path: clean, entries: (await ftp.list(clean))
    .sort((a, b) => b.directory - a.directory || a.name.localeCompare(b.name, undefined, { numeric: true })) }));
}

// Windows rejects some names that are valid on the console.
const localName = name => name.replace(/[<>:"|?*]/g, '_').replace(/[. ]+$/, '_');

async function downloadTree(ftp, remote, isDirectory, local, depth = 0) {
  if (depth > 24) throw new Error('That folder is nested too deeply.');
  if (!isDirectory) return ftp.download(remote, local);
  await fs.promises.mkdir(local, { recursive: true });
  for (const entry of await ftp.list(remote)) {
    await downloadTree(ftp, join(remote, entry.name), entry.directory, path.join(local, localName(entry.name)), depth + 1);
  }
}

function downloadEntries(host, port, entries, destination) {
  return withFtp(host, port, async ftp => {
    for (const entry of entries) {
      const remote = remotePath(entry.path);
      await downloadTree(ftp, remote, entry.directory, path.join(destination, localName(path.posix.basename(remote))));
    }
  });
}

async function uploadTree(ftp, local, remote, depth = 0) {
  if (depth > 24) throw new Error('That folder is nested too deeply.');
  const stat = await fs.promises.lstat(local);
  if (stat.isFile()) return ftp.upload(local, remote);
  if (!stat.isDirectory()) return;
  await ftp.command(`MKD ${remote}`, [226, 250, 257, 550]);
  for (const name of await fs.promises.readdir(local)) await uploadTree(ftp, path.join(local, name), join(remote, name), depth + 1);
}

function uploadEntries(host, port, locals, directory) {
  const clean = writable(directory);
  return withFtp(host, port, async ftp => {
    for (const local of locals) await uploadTree(ftp, local, join(clean, path.basename(local)));
  });
}

function makeDirectory(host, port, directory, name) {
  const target = join(writable(directory), name);
  return withFtp(host, port, ftp => ftp.command(`MKD ${target}`, [226, 250, 257]));
}

function renameEntry(host, port, from, name) {
  const source = writable(from, true), target = join(path.posix.dirname(source), name);
  return withFtp(host, port, async ftp => {
    const existing = await ftp.list(path.posix.dirname(source));
    if (existing.some(entry => entry.name === name)) throw new Error(`${name} already exists.`);
    await ftp.command(`RNFR ${source}`, [350]);
    await ftp.command(`RNTO ${target}`, [250]);
  });
}

async function removeTree(ftp, remote, isDirectory, depth = 0) {
  if (depth > 24) throw new Error('That folder is nested too deeply.');
  if (!isDirectory) return ftp.command(`DELE ${remote}`, [226, 250]);
  for (const entry of await ftp.list(remote)) await removeTree(ftp, join(remote, entry.name), entry.directory, depth + 1);
  await ftp.command('CWD /', [250]);
  await ftp.command(`RMD ${remote}`, [226, 250]);
}

function removeEntries(host, port, entries) {
  const targets = entries.map(entry => ({ path: writable(entry.path, true), directory: entry.directory === true }));
  return withFtp(host, port, async ftp => {
    for (const target of targets) await removeTree(ftp, target.path, target.directory);
  });
}

// Larger originals are not copied to the PC or read back; their size is still checked.
const COPY_LIMIT = 256 * 1024 * 1024;

// Upload beside the target, then swap, so a broken transfer leaves the original in place.
async function replaceFile(host, port, target, source, root, copyLimit = COPY_LIMIT, expected = '') {
  const remote = writable(target, true), name = path.posix.basename(remote);
  const local = await fs.promises.stat(source);
  if (!local.isFile()) throw new Error('Choose a file.');
  const fresh = `${remote}.infamous-new`, old = `${remote}.infamous-old`;
  const folder = path.join(root, new Date().toISOString().replace(/[:.]/g, '-'));
  return withFtp(host, port, async ftp => {
    const sizeOf = async file => Number((await ftp.command(`SIZE ${file}`, [213])).text.slice(4));
    let backup = null;
    if (await sizeOf(remote) <= copyLimit) {
      await fs.promises.mkdir(folder, { recursive: true });
      backup = path.join(folder, localName(name));
      await ftp.download(remote, backup);
    }
    if (expected && (!backup || await digest(backup) !== expected)) {
      throw new Error('This file changed on the PS5 after you opened it. Close the editor and open it again.');
    }
    try {
      await ftp.upload(source, fresh);
      if (await sizeOf(fresh) !== local.size) throw new Error('The upload was incomplete.');
      if (local.size <= copyLimit) {
        await fs.promises.mkdir(folder, { recursive: true });
        const check = path.join(folder, 'verify.part');
        try {
          await ftp.download(fresh, check);
          if (await digest(check) !== await digest(source)) throw new Error('The upload did not arrive intact.');
        } finally { await fs.promises.rm(check, { force: true }); }
      }
      await ftp.command(`RNFR ${remote}`, [350]);
      await ftp.command(`RNTO ${old}`, [250]);
      try {
        await ftp.command(`RNFR ${fresh}`, [350]);
        await ftp.command(`RNTO ${remote}`, [250]);
      } catch (error) {
        await ftp.command(`RNFR ${old}`, [350]);
        await ftp.command(`RNTO ${remote}`, [250]);
        throw error;
      }
    } catch (error) {
      await ftp.command(`DELE ${fresh}`, [226, 250]).catch(() => {});
      throw error;
    }
    await ftp.command(`DELE ${old}`, [226, 250]).catch(() => {});
    return { backup };
  });
}

// ---- Editor ----
// The file is copied to this PC once; the window only ever holds one page of that copy.
const EDIT_LIMIT = COPY_LIMIT;
const TEXT_PAGE = 64 * 1024, HEX_PAGE = 16 * 1024, CHUNK = 1024 * 1024;
const WORKING = 'working.bin';
const sessions = new Map();

// Text when it survives an edit unchanged (UTF-8, one kind of line ending); otherwise hex.
async function detectMode(file) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let crlf = false, lf = false, carry = '';
  try {
    for await (const chunk of fs.createReadStream(file)) {
      let text = carry + decoder.decode(chunk, { stream: true });
      carry = text.endsWith('\r') ? '\r' : '';
      if (carry) text = text.slice(0, -1);
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f]|\r(?!\n)/.test(text)) return { mode: 'hex' };
      crlf ||= text.includes('\r\n');
      lf ||= /(?<!\r)\n/.test(text);
      // A pair split across two chunks was counted above by holding back the CR.
    }
    decoder.decode();
  } catch (error) {
    if (error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error;
    return { mode: 'hex' };
  }
  if (carry || (crlf && lf)) return { mode: 'hex' };
  return { mode: 'text', eol: crlf ? 'crlf' : 'lf' };
}

function session(id) {
  const found = sessions.get(id);
  if (!found) throw new Error('Open the file again.');
  return found;
}

async function readBytes(file, start, end) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const bytes = Buffer.alloc(Math.max(0, end - start));
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, start);
    return bytes.subarray(0, bytesRead);
  } finally { await handle.close(); }
}

const continuation = byte => (byte & 0xc0) === 0x80;

// Text pages end after a line break where possible, and never inside a character or a CR LF pair.
async function textRange(found, size, { at = 0, before }) {
  if (before !== undefined) {
    const end = Math.min(Math.max(0, before), size), from = Math.max(0, end - TEXT_PAGE);
    const bytes = await readBytes(found.working, from, end);
    let skip = 0;
    if (from) {
      const line = bytes.indexOf(10);
      if (line >= 0 && line + 1 < bytes.length) skip = line + 1;
      else while (skip < bytes.length && (continuation(bytes[skip]) || bytes[skip] === 10)) skip++;
    }
    return { start: from + skip, end, bytes: bytes.subarray(skip) };
  }
  const start = Math.min(Math.max(0, at), size);
  const bytes = await readBytes(found.working, start, Math.min(size, start + TEXT_PAGE + 1));
  let length = Math.min(bytes.length, TEXT_PAGE);
  if (bytes.length > TEXT_PAGE) {
    const line = bytes.lastIndexOf(10, TEXT_PAGE - 1);
    if (line >= 0) length = line + 1;
    else {
      while (length && continuation(bytes[length])) length--;
      if (bytes[length - 1] === 13) length--;
    }
  }
  return { start, end: start + length, bytes: bytes.subarray(0, length) };
}

async function readPage(id, where = {}) {
  const found = session(id), size = (await fs.promises.stat(found.working)).size;
  let page;
  if (found.mode === 'text') page = await textRange(found, size, where);
  else {
    const end = where.before === undefined ? size : Math.min(Math.max(0, where.before), size);
    // Rows always start on a multiple of 16.
    const start = where.before === undefined
      ? Math.max(0, Math.floor(Math.min(where.at || 0, size - 1) / 16) * 16)
      : Math.max(0, Math.ceil((end - HEX_PAGE) / 16) * 16);
    const bytes = await readBytes(found.working, start, Math.min(end, start + HEX_PAGE));
    page = { start, end: start + bytes.length, bytes };
  }
  const content = found.mode === 'hex' ? editorBytes.formatHex(page.bytes, page.start)
    : page.bytes.toString('utf8').replaceAll('\r\n', '\n');
  return { start: page.start, end: page.end, size, content };
}

function encodePage(found, content) {
  if (typeof content !== 'string') throw new Error('Nothing to save.');
  if (found.mode === 'hex') return Buffer.from(editorBytes.parse(content, 'hex'));
  return Buffer.from(found.eol === 'crlf' ? content.replace(/\r?\n/g, '\r\n') : content, 'utf8');
}

// Puts one edited page back into the copy on this PC. Nothing is sent to the PS5 yet.
async function writePage(id, { start, end, content }) {
  const found = session(id), size = (await fs.promises.stat(found.working)).size;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > size) {
    throw new Error('Open the file again.');
  }
  const bytes = encodePage(found, content);
  if (bytes.equals(await readBytes(found.working, start, end))) return { end, changed: found.changed };
  if (size - (end - start) + bytes.length > EDIT_LIMIT) throw new Error('The edited file is over 256 MB.');
  const edits = [{ offset: start, length: end - start, data: bytes.subarray(0, CHUNK).toString('base64') }];
  for (let at = CHUNK; at < bytes.length; at += CHUNK) {
    edits.push({ offset: end, length: 0, data: bytes.subarray(at, at + CHUNK).toString('base64') });
  }
  const stat = await fs.promises.stat(found.working, { bigint: true });
  await applyWorkspacePages({ root: found.directory, path: WORKING, version: fileVersion(stat), edits });
  found.changed = true;
  return { end: start + bytes.length, changed: true };
}

// Looks forward from an offset, then wraps to the top. Matching is exact, including capitals.
async function findInFile(id, query, from = 0) {
  const found = session(id), size = (await fs.promises.stat(found.working)).size;
  const hex = found.mode === 'hex' && /^\s*([0-9a-f]{2}\s*)+$/i.test(query);
  const needle = hex ? Buffer.from(query.replace(/\s+/g, ''), 'hex') : Buffer.from(String(query), 'utf8');
  if (!needle.length) return null;
  const scan = async (first, last) => {
    for (let at = first; at < last; at += CHUNK) {
      const index = (await readBytes(found.working, at, Math.min(last, at + CHUNK + needle.length - 1))).indexOf(needle);
      if (index >= 0) return at + index;
    }
    return -1;
  };
  let offset = await scan(Math.min(Math.max(0, from), size), size);
  if (offset < 0) offset = await scan(0, Math.min(size, from + needle.length));
  if (offset < 0) return null;
  // Hex pages start a little above the match so that all of it is on screen.
  let at = found.mode === 'hex' ? Math.max(0, offset - 1024) : offset;
  if (found.mode === 'text') {
    // Start the page a few lines above the match.
    const back = Math.max(0, offset - 2048), bytes = await readBytes(found.working, back, offset);
    const line = bytes.indexOf(10);
    if (!back) at = 0;
    else if (line >= 0) at = back + line + 1;
    else while (at > back && continuation((await readBytes(found.working, at, at + 1))[0])) at--;
  }
  const page = await readPage(id, { at });
  let select;
  if (found.mode === 'hex') select = editorBytes.byteRange(page.content, 'hex', offset - page.start, needle.length);
  else {
    const chars = async end => (await readBytes(found.working, page.start, end)).toString('utf8').replaceAll('\r\n', '\n').length;
    select = { start: await chars(offset), end: await chars(Math.min(page.end, offset + needle.length)) };
  }
  return { ...page, offset, length: needle.length, select };
}

async function closeFile(id) {
  const found = sessions.get(id);
  if (!found) return;
  sessions.delete(id);
  await fs.promises.rm(found.directory, { recursive: true, force: true });
}

// Used when the app quits.
function discardEdits() {
  for (const found of sessions.values()) fs.rmSync(found.directory, { recursive: true, force: true });
  sessions.clear();
}

async function openFile(host, port, target) {
  const remote = writable(target, true);
  for (const id of [...sessions.keys()]) await closeFile(id);
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'infamous-edit-'));
  const working = path.join(directory, WORKING);
  try {
    await withFtp(host, port, async ftp => {
      const size = Number((await ftp.command(`SIZE ${remote}`, [213])).text.slice(4));
      if (!(size <= EDIT_LIMIT)) throw new Error('This file is over 256 MB. Download it to edit it.');
      await ftp.download(remote, working);
      if ((await fs.promises.stat(working)).size !== size) throw new Error('The download was incomplete.');
    });
    const found = { host, target: remote, directory, working, changed: false,
      stamp: await digest(working), ...await detectMode(working) };
    const id = crypto.randomUUID();
    sessions.set(id, found);
    return { id, mode: found.mode, ...await readPage(id) };
  } catch (error) {
    await fs.promises.rm(directory, { recursive: true, force: true });
    throw error;
  }
}

// Saving goes through the same checked swap as Replace, keeping a copy of the previous version.
async function saveFile(id, port, root) {
  const found = session(id);
  const { backup } = await replaceFile(found.host, port, found.target, found.working, root, EDIT_LIMIT, found.stamp);
  found.stamp = await digest(found.working);
  found.changed = false;
  return { backup };
}

const editHost = id => session(id).host;

// ---- Running payloads (InfamousFTP only) ----
function payloadProcesses(host, port) {
  return withFtp(host, port, async ftp => {
    let reply;
    try { reply = await ftp.command('PSLIST', [211]); }
    catch (error) { if (/answered: 50\d/.test(error.message)) return null; throw error; }
    return [...reply.text.matchAll(/^ (\d+) (.+?)\r?$/gm)].map(match => ({ pid: Number(match[1]), name: match[2] }));
  });
}

function stopProcess(host, port, pid) {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error('Invalid process.');
  return withFtp(host, port, ftp => ftp.command(`PSKILL ${pid}`, [200]));
}

// The id needed to ask the helper to finish its save work and exit.
async function helperInstance(host, port = CONTROL_PORT) {
  const socket = await connect(checkHost(host), port, 3000);
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const finish = (error, id) => { socket.destroy(); if (error) reject(error); else resolve(id); };
    socket.setTimeout(3000, () => finish(new Error('Infamous Helper did not answer.')));
    socket.once('close', () => finish(new Error('Infamous Helper closed the connection.')));
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      if (buffer.length > 1024) return finish(new Error('Unexpected helper reply.'));
      if (buffer.length < 4 || buffer.length < buffer.readUInt32BE() + 4) return;
      try { finish(null, JSON.parse(buffer.subarray(4).toString('utf8')).instance_id); }
      catch { finish(new Error('Unexpected helper reply.')); }
    });
  });
}

// ---- Payload library ----
function startupIds(directory) {
  try {
    const ids = JSON.parse(fs.readFileSync(path.join(directory, 'startup.json'), 'utf8'));
    return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [];
  } catch { return []; }
}

function setStartup(directory, id, enabled) {
  const ids = new Set(startupIds(directory));
  if (enabled) ids.add(id); else ids.delete(id);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'startup.json'), JSON.stringify([...ids]));
}

function libraryFile(directory, name) {
  if (typeof name !== 'string' || !SEGMENT.test(name) || !/\.elf$/i.test(name)) throw new Error('Choose a payload from the list.');
  return path.join(directory, name);
}

function listLibrary(directory) {
  let names = [];
  try { names = fs.readdirSync(directory); } catch { /* nothing saved yet */ }
  return names.filter(name => /\.elf$/i.test(name)).sort((a, b) => a.localeCompare(b))
    .map(name => ({ name, size: fs.statSync(path.join(directory, name)).size }));
}

function addToLibrary(directory, file) {
  const handle = fs.openSync(file, 'r'), magic = Buffer.alloc(4);
  try { fs.readSync(handle, magic, 0, 4, 0); } finally { fs.closeSync(handle); }
  if (magic.toString('latin1') !== '\x7fELF' || fs.statSync(file).size > MAX_PAYLOAD) throw new Error(`${path.basename(file)} is not a PS5 ELF payload.`);
  fs.mkdirSync(directory, { recursive: true });
  fs.copyFileSync(file, libraryFile(directory, path.basename(file)));
}

module.exports = { Ftp, FTP_PORTS, listSaves, backupSave, backupSaves, downloadFolder, replaceSave, sendPayload, findFtp, helperAlive, consoleStatus, scanTargets, scanNetwork,
  listDirectory, downloadEntries, uploadEntries, makeDirectory, renameEntry, removeEntries, replaceFile, openFile, readPage, writePage, findInFile, saveFile, closeFile, discardEdits, editHost,
  portOpen, withFtp, payloadProcesses, stopProcess, helperInstance, startupIds, setStartup, libraryFile, listLibrary, addToLibrary };
