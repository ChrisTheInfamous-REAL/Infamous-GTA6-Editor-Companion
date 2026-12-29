// InfamousJB SaveMgr client: talks to Garlic SaveMgr (https://github.com/earthonion/garlic-savemgr, GPL-3.0)
// running on the jailbroken PS5 (default HTTP port 8082) for full save mounting, decrypt/encrypt,
// whole-title backups, whole-save imports into savedata.db, file browsing, USB dump/import, and deletion.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const SAVEMGR_PORT = 8082;
const NAME = /^garlic[-_ ]?savemgr/i;
const RESERVED_PS5_SIDECARS = new Set(['chives.json', 'ps5image', 'ps5key', 'ps5param', 'ps5param_size']);
const TITLE_ID_RE = /^(PPSA|CUSA)\d{5}$/i;
const UID_RE = /^[0-9a-f]{8}$/i;

function checkHost(host) {
  if (net.isIP(String(host)) !== 4) throw new Error('Enter the jailbroken PS5 IPv4 address.');
  return String(host);
}

function checkUid(uid) {
  const clean = String(uid || '').trim().toLowerCase();
  if (!UID_RE.test(clean)) throw new Error('Select a PS5 user profile first.');
  return clean;
}

function checkTitleId(titleId) {
  const clean = String(titleId || '').trim().toUpperCase();
  if (!TITLE_ID_RE.test(clean)) throw new Error('Invalid Title ID.');
  return clean;
}

function baseUrl(host, port = SAVEMGR_PORT) {
  return `http://${checkHost(host)}:${port}`;
}

function localSafeName(name) {
  return String(name || 'save').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_') || 'save';
}

function readSfoBasic(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 20 || buf.toString('latin1', 0, 4) !== '\0PSF') return null;
  const keyTable = buf.readUInt32LE(8);
  const dataTable = buf.readUInt32LE(12);
  const count = buf.readUInt32LE(16);
  const out = {};
  for (let i = 0; i < count && 20 + i * 16 + 16 <= buf.length; i++) {
    const at = 20 + i * 16;
    const keyOff = keyTable + buf.readUInt16LE(at);
    const fmt = buf.readUInt16LE(at + 2);
    const len = buf.readUInt32LE(at + 4);
    const valOff = dataTable + buf.readUInt32LE(at + 12);
    const keyEnd = buf.indexOf(0, keyOff);
    if (keyEnd < 0 || valOff + len > buf.length) continue;
    const key = buf.toString('latin1', keyOff, keyEnd);
    if (fmt === 0x0204 || fmt === 0x0004) {
      out[key] = buf.toString('utf8', valOff, valOff + len).replace(/\0.*$/s, '');
    } else if (fmt === 0x0404 && len >= 4) {
      out[key] = buf.readUInt32LE(valOff);
    }
  }
  return out;
}

function catalogNames(directory, titles) {
  const names = {};
  if (!directory) return names;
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

async function fetchJson(url, options = {}, timeoutMs = 30000, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url, {
    ...options,
    headers: { 'X-Garlic-Local': '1', ...(options.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch {
    throw new Error(`SaveMgr answered HTTP ${response.status}: ${text.slice(0, 160) || 'invalid JSON'}`);
  }
  if (!response.ok || data?.error) {
    throw new Error(String(data?.error || `SaveMgr answered HTTP ${response.status}.`));
  }
  return data;
}

async function downloadToFile(url, destPath, timeoutMs = 600000, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: { 'X-Garlic-Local': '1' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let msg = '';
    try { msg = JSON.parse(text)?.error || ''; } catch {}
    throw new Error(msg || `SaveMgr download failed (HTTP ${response.status}).`);
  }
  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.part-${Date.now()}`;
  try {
    if (response.body) {
      const nodeStream = typeof response.body.getReader === 'function' ? Readable.fromWeb(response.body) : response.body;
      await pipeline(nodeStream, fs.createWriteStream(tmpPath));
    } else {
      const buf = Buffer.from(await response.arrayBuffer());
      await fsp.writeFile(tmpPath, buf);
    }
    const stat = await fsp.stat(tmpPath);
    if (!stat.size) throw new Error('SaveMgr returned an empty file.');
    await fsp.rename(tmpPath, destPath);
    return { path: destPath, size: stat.size, contentDisposition: response.headers?.get?.('content-disposition') || '' };
  } catch (error) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function uploadBuffer(url, buf, contentType = 'application/octet-stream', timeoutMs = 300000, fetchImpl = globalThis.fetch) {
  return fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': contentType, 'Content-Length': String(buf.length) },
    body: buf,
  }, timeoutMs, fetchImpl);
}

async function walkFolder(rootDir, rel = '', out = []) {
  const entries = await fsp.readdir(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(rootDir, entry.name);
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await walkFolder(full, relPath, out);
    } else if (entry.isFile()) {
      const stat = await fsp.stat(full);
      out.push({ full, relPath, name: entry.name, size: stat.size });
    }
  }
  return out;
}

// Find save root directory(ies) inside an extracted folder (directories containing sce_sys/param.sfo).
async function findSaveRoots(dir, depth = 0, found = []) {
  if (depth > 5) return found;
  const sfo = path.join(dir, 'sce_sys', 'param.sfo');
  try {
    const st = await fsp.stat(sfo);
    if (st.isFile()) {
      found.push(dir);
      return found;
    }
  } catch {}
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== '__MACOSX') {
      await findSaveRoots(path.join(dir, entry.name), depth + 1, found);
    }
  }
  return found;
}

function extractZipToDir(zipPath, destDir, pythonBin = 'python3') {
  return new Promise((resolve, reject) => {
    const script = [
      'import sys, zipfile, pathlib',
      'zpath, out = sys.argv[1], pathlib.Path(sys.argv[2]).resolve()',
      'out.mkdir(parents=True, exist_ok=True)',
      'with zipfile.ZipFile(zpath, "r") as zf:',
      '  for info in zf.infolist():',
      '    if info.is_dir(): continue',
      '    target = (out / info.filename).resolve()',
      '    if not str(target).startswith(str(out) + "/") and target != out: continue',
      '    target.parent.mkdir(parents=True, exist_ok=True)',
      '    with zf.open(info, "r") as src, open(target, "wb") as dst:',
      '      dst.write(src.read())',
    ].join('\n');
    const child = spawn(pythonBin, ['-c', script, zipPath, destDir], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', d => { err += d; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(destDir) : reject(new Error(err.trim() || 'Could not extract ZIP archive.')));
  });
}

function createSaveMgrClient({ port = SAVEMGR_PORT, fetchImpl = globalThis.fetch, pythonBin = 'python3' } = {}) {
  const api = (host, p) => `${baseUrl(host, port)}${p}`;

  async function isRunning(host, timeoutMs = 1500) {
    try {
      const data = await fetchJson(api(host, '/api/status'), { method: 'GET' }, timeoutMs, fetchImpl);
      return Boolean(data && typeof data === 'object');
    } catch {
      return false;
    }
  }

  async function status(host) {
    return fetchJson(api(host, '/api/status'), { method: 'GET' }, 5000, fetchImpl);
  }

  async function listSaves(host, catalogDirectory = '') {
    const [usersData, savesData] = await Promise.all([
      fetchJson(api(host, '/api/users'), { method: 'GET' }, 15000, fetchImpl),
      fetchJson(api(host, '/api/saves'), { method: 'GET' }, 30000, fetchImpl),
    ]);
    const users = {};
    for (const u of usersData.users || []) {
      if (u?.id) users[String(u.id)] = String(u.name || `User ${u.id}`);
    }
    const rawSaves = Array.isArray(savesData.saves) ? savesData.saves : [];
    const titleSet = new Set();
    const saves = rawSaves.map((s, idx) => {
      const title = String(s.title_id || '').toUpperCase();
      if (title) titleSet.add(title);
      const user = String(s.uid || '');
      if (user && !users[user]) users[user] = `User ${user}`;
      const rawName = String(s.save_name || '');
      const displayName = rawName.startsWith('sdimg_') ? rawName.slice(6) : rawName;
      return {
        idx,
        user,
        platform: s.type === 'ps4' ? 'ps4' : 'ps5',
        title,
        name: displayName || rawName,
        rawName,
        dir: String(s.dir || ''),
        path: String(s.path || ''),
        titleName: String(s.title_name || ''),
        backup: Boolean(s.backup),
        usb: Boolean(s.usb),
        size: Number(s.size || 0),
        source: 'savemgr',
      };
    });
    const catalog = catalogNames(catalogDirectory, titleSet);
    const games = {};
    for (const s of saves) {
      if (!games[s.title]) {
        games[s.title] = { name: s.titleName || catalog[s.title] || '', icon: '' };
      } else if (!games[s.title].name && s.titleName) {
        games[s.title].name = s.titleName;
      }
    }
    return { source: 'savemgr', saves, users, games };
  }

  async function mountSave(host, idx) {
    const num = Number(idx);
    if (!Number.isInteger(num) || num < 0) throw new Error('Invalid save index.');
    const info = await fetchJson(api(host, `/api/mount?idx=${num}`), { method: 'GET' }, 45000, fetchImpl);
    const filesData = await fetchJson(api(host, '/api/files'), { method: 'GET' }, 20000, fetchImpl);
    let icon = '';
    try {
      const iconRes = await fetchImpl(api(host, `/api/icon?t=${Date.now()}`), {
        method: 'GET',
        headers: { 'X-Garlic-Local': '1' },
        signal: AbortSignal.timeout(5000),
      });
      if (iconRes.ok) {
        const buf = Buffer.from(await iconRes.arrayBuffer());
        if (buf.length > 0 && buf.length < 4 * 1024 * 1024) {
          icon = `data:image/png;base64,${buf.toString('base64')}`;
        }
      }
    } catch {}
    return {
      idx: num,
      info,
      files: Array.isArray(filesData.files) ? filesData.files : [],
      icon,
    };
  }

  async function unmountSave(host) {
    return fetchJson(api(host, '/api/unmount'), { method: 'GET' }, 15000, fetchImpl).catch(() => ({ ok: true }));
  }

  async function listMountedFiles(host) {
    const data = await fetchJson(api(host, '/api/files'), { method: 'GET' }, 20000, fetchImpl);
    return Array.isArray(data.files) ? data.files : [];
  }

  async function downloadMountedFile(host, name, destPath) {
    return downloadToFile(api(host, `/api/download_file?name=${encodeURIComponent(name)}`), destPath, 300000, fetchImpl);
  }

  async function uploadMountedFile(host, name, localPath) {
    const buf = await fsp.readFile(localPath);
    return uploadBuffer(api(host, `/api/upload_file?name=${encodeURIComponent(name)}`), buf, 'application/octet-stream', 300000, fetchImpl);
  }

  async function deleteMountedFile(host, name) {
    return fetchJson(api(host, `/api/delete_file?name=${encodeURIComponent(name)}`), { method: 'GET' }, 20000, fetchImpl);
  }

  async function downloadRawSave(host, idx, destPath) {
    return downloadToFile(api(host, `/api/download_raw?idx=${Number(idx)}`), destPath, 600000, fetchImpl);
  }

  async function downloadDecryptedSave(host, idx, destPath) {
    const num = Number(idx);
    await fetchJson(api(host, `/api/mount?idx=${num}`), { method: 'GET' }, 45000, fetchImpl);
    try {
      return await downloadToFile(api(host, '/api/download'), destPath, 600000, fetchImpl);
    } finally {
      await unmountSave(host);
    }
  }

  async function exportTitle(host, titleId, uid, decrypted, destPath) {
    const tid = checkTitleId(titleId);
    const cleanUid = checkUid(uid);
    const endpoint = decrypted ? '/api/export_title_dec' : '/api/export_title';
    return downloadToFile(
      api(host, `${endpoint}?id=${encodeURIComponent(tid)}&uid=${encodeURIComponent(cleanUid)}`),
      destPath,
      900000,
      fetchImpl,
    );
  }

  async function deleteSave(host, idx) {
    const num = Number(idx);
    if (!Number.isInteger(num) || num < 0) throw new Error('Invalid save index.');
    return fetchJson(api(host, `/api/delete_save?idx=${num}`), { method: 'GET' }, 30000, fetchImpl);
  }

  async function deleteTitle(host, titleId, uid, isUsb = false) {
    const tid = checkTitleId(titleId);
    const cleanUid = checkUid(uid);
    const usbParam = isUsb ? '&usb=1' : '';
    return fetchJson(
      api(host, `/api/delete_title?id=${encodeURIComponent(tid)}&uid=${encodeURIComponent(cleanUid)}${usbParam}`),
      { method: 'GET' },
      60000,
      fetchImpl,
    );
  }

  async function listUsb(host) {
    const data = await fetchJson(api(host, '/api/usb_list'), { method: 'GET' }, 10000, fetchImpl);
    return Array.isArray(data.drives) ? data.drives : Array.isArray(data.usb) ? data.usb : [];
  }

  async function dumpToUsb(host, idx, usbNum = 0) {
    return fetchJson(api(host, `/api/dump_usb?idx=${Number(idx)}&usb=${Number(usbNum)}`), { method: 'GET' }, 600000, fetchImpl);
  }

  async function dumpTitleToUsb(host, titleId, uid, usbNum = 0, decrypted = false) {
    const tid = checkTitleId(titleId);
    const cleanUid = checkUid(uid);
    const endpoint = decrypted ? '/api/dump_title_dec_usb' : '/api/dump_title_usb';
    return fetchJson(
      api(host, `${endpoint}?id=${encodeURIComponent(tid)}&usb=${Number(usbNum)}&uid=${encodeURIComponent(cleanUid)}`),
      { method: 'GET' },
      900000,
      fetchImpl,
    );
  }

  async function importUsbSave(host, idx, uid) {
    const cleanUid = checkUid(uid);
    return fetchJson(
      api(host, `/api/import_usb_save?idx=${Number(idx)}&uid=${encodeURIComponent(cleanUid)}`),
      { method: 'GET' },
      300000,
      fetchImpl,
    );
  }

  async function dbTitles(host, uid) {
    const cleanUid = checkUid(uid);
    const data = await fetchJson(api(host, `/api/db_titles?uid=${encodeURIComponent(cleanUid)}`), { method: 'GET' }, 15000, fetchImpl);
    return Array.isArray(data.titles) ? data.titles : [];
  }

  async function prepareEncryptedImport(host, uid, imgPath, { binPath = '', isPs4 = false } = {}) {
    const cleanUid = checkUid(uid);
    if (isPs4 && binPath) {
      const keyBuf = await fsp.readFile(binPath);
      await uploadBuffer(api(host, '/api/upload_key'), keyBuf, 'application/octet-stream', 60000, fetchImpl);
    }
    const imgBuf = await fsp.readFile(imgPath);
    const ps4Param = isPs4 ? '&ps4=1' : '';
    return uploadBuffer(
      api(host, `/api/import_encrypted?uid=${encodeURIComponent(cleanUid)}${ps4Param}`),
      imgBuf,
      'application/octet-stream',
      600000,
      fetchImpl,
    );
  }

  async function prepareDecryptedFolderImport(host, uid, folderPath) {
    const cleanUid = checkUid(uid);
    const allFiles = await walkFolder(folderPath);
    if (!allFiles.length) throw new Error('That folder is empty.');

    const sfoEntry = allFiles.find(f => f.relPath.toLowerCase() === 'sce_sys/param.sfo');
    if (!sfoEntry) throw new Error('Selected folder is missing sce_sys/param.sfo.');

    const sfoInfo = readSfoBasic(await fsp.readFile(sfoEntry.full)) || {};
    const titleId = String(sfoInfo.TITLE_ID || '').toUpperCase();
    const isPs4 = sfoInfo.FORMAT === 'obs' || /^CUSA/i.test(titleId);

    // Preserve chives.json PFS geometry metadata for PS5 saves when present.
    let metadata = null;
    if (!isPs4) {
      const chivesEntry = allFiles.find(f => f.relPath.toLowerCase() === 'chives.json');
      if (chivesEntry) {
        try {
          const text = await fsp.readFile(chivesEntry.full, 'utf8');
          JSON.parse(text);
          metadata = text;
        } catch {}
      }
    }

    const uploadFiles = allFiles.filter(f => {
      const base = f.relPath.toLowerCase();
      if (base.startsWith('__macosx/')) return false;
      if (!isPs4 && RESERVED_PS5_SIDECARS.has(base)) return false;
      return true;
    });

    const totalSize = uploadFiles.reduce((sum, f) => sum + f.size, 0);
    const pfsUrl = api(host, `/api/create_pfs?size=${totalSize}${isPs4 ? '&ps4=1' : ''}`);
    await fetchJson(
      pfsUrl,
      metadata !== null
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: metadata }
        : { method: 'GET' },
      120000,
      fetchImpl,
    );

    try {
      for (const file of uploadFiles) {
        const buf = await fsp.readFile(file.full);
        await uploadBuffer(
          api(host, `/api/upload_file?name=${encodeURIComponent(file.relPath)}`),
          buf,
          'application/octet-stream',
          300000,
          fetchImpl,
        );
      }
      const check = await fetchJson(
        api(host, `/api/import_check?uid=${encodeURIComponent(cleanUid)}`),
        { method: 'GET' },
        30000,
        fetchImpl,
      );
      return {
        ...check,
        title_id: check.title_id || titleId,
        dir_name: check.dir_name || String(sfoInfo.SAVEDATA_DIRECTORY || ''),
        main_title: check.main_title || String(sfoInfo.MAINTITLE || ''),
        isPs4,
        fileCount: uploadFiles.length,
      };
    } catch (error) {
      await unmountSave(host);
      throw error;
    }
  }

  async function finishImport(host, uid, { force = false, regenTitleId = '', regenDirName = '' } = {}) {
    const cleanUid = checkUid(uid);
    if (regenTitleId && regenDirName) {
      await fetchJson(
        api(host, `/api/regen_sfo?title_id=${encodeURIComponent(regenTitleId)}&dir_name=${encodeURIComponent(regenDirName)}`),
        { method: 'GET' },
        30000,
        fetchImpl,
      );
    }
    const forceParam = force ? '&force=1' : '';
    return fetchJson(
      api(host, `/api/import_finish?uid=${encodeURIComponent(cleanUid)}${forceParam}`),
      { method: 'GET' },
      120000,
      fetchImpl,
    );
  }

  async function importDecryptedZip(host, uid, zipPath, { onConfirmOverwrite } = {}) {
    const cleanUid = checkUid(uid);
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'inf-savemgr-zip-'));
    try {
      await extractZipToDir(zipPath, tmpDir, pythonBin);
      const roots = await findSaveRoots(tmpDir);
      if (!roots.length) {
        throw new Error('No decrypted save with sce_sys/param.sfo was found inside that ZIP.');
      }
      const imported = [];
      for (const root of roots) {
        const info = await prepareDecryptedFolderImport(host, cleanUid, root);
        if (info.exists && typeof onConfirmOverwrite === 'function') {
          const ok = await onConfirmOverwrite(info);
          if (!ok) {
            await unmountSave(host);
            continue;
          }
        }
        const res = await finishImport(host, cleanUid);
        imported.push(res);
      }
      return { imported, total: roots.length };
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return {
    isRunning,
    status,
    listSaves,
    mountSave,
    unmountSave,
    listMountedFiles,
    downloadMountedFile,
    uploadMountedFile,
    deleteMountedFile,
    downloadRawSave,
    downloadDecryptedSave,
    exportTitle,
    deleteSave,
    deleteTitle,
    listUsb,
    dumpToUsb,
    dumpTitleToUsb,
    importUsbSave,
    dbTitles,
    prepareEncryptedImport,
    prepareDecryptedFolderImport,
    finishImport,
    importDecryptedZip,
  };
}

module.exports = {
  SAVEMGR_PORT,
  NAME,
  localSafeName,
  readSfoBasic,
  findSaveRoots,
  createSaveMgrClient,
};
