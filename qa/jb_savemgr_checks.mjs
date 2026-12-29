import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSaveMgrClient, readSfoBasic, findSaveRoots } = require('../src/app/electron/jb_savemgr.cjs');

// Build a minimal valid param.sfo buffer with TITLE_ID, SAVEDATA_DIRECTORY, MAINTITLE, FORMAT.
function makeSfo({ titleId = 'PPSA38500', dirName = 'SLOT0001', mainTitle = 'Grand Theft Auto VI', format = 'ppr' } = {}) {
  const entries = [
    ['FORMAT', format],
    ['MAINTITLE', mainTitle],
    ['SAVEDATA_DIRECTORY', dirName],
    ['TITLE_ID', titleId],
  ];
  const keyParts = entries.map(([k]) => Buffer.from(`${k}\0`, 'latin1'));
  const keyTable = Buffer.concat(keyParts);
  const keyPad = (4 - (keyTable.length % 4)) % 4;
  const keyTableOff = 20 + entries.length * 16;
  const dataTableOff = keyTableOff + keyTable.length + keyPad;
  const dataParts = entries.map(([, v]) => Buffer.from(`${v}\0`, 'utf8'));
  const dataTable = Buffer.concat(dataParts);
  const header = Buffer.alloc(20);
  header.write('\0PSF', 0, 'latin1');
  header.writeUInt32LE(0x00000101, 4);
  header.writeUInt32LE(keyTableOff, 8);
  header.writeUInt32LE(dataTableOff, 12);
  header.writeUInt32LE(entries.length, 16);

  const indexBuf = Buffer.alloc(entries.length * 16);
  let kOff = 0, dOff = 0;
  entries.forEach(([,], i) => {
    const at = i * 16;
    indexBuf.writeUInt16LE(kOff, at);
    indexBuf.writeUInt16LE(0x0204, at + 2);
    indexBuf.writeUInt32LE(dataParts[i].length, at + 4);
    indexBuf.writeUInt32LE(dataParts[i].length, at + 8);
    indexBuf.writeUInt32LE(dOff, at + 12);
    kOff += keyParts[i].length;
    dOff += dataParts[i].length;
  });
  return Buffer.concat([header, indexBuf, keyTable, Buffer.alloc(keyPad), dataTable]);
}

async function startMockSaveMgr() {
  const calls = [];
  let mountedIdx = -1;
  const mountedFiles = new Map([
    ['JSAV0001', Buffer.from('GTA6-SAVE-DATA')],
    ['sce_sys/param.sfo', makeSfo()],
  ]);
  const saves = [
    { title_id: 'PPSA38500', save_name: 'sdimg_SLOT0001', path: '/user/home/10000001/savedata_prospero/PPSA38500/sdimg_SLOT0001', dir: 'SLOT0001', title_name: 'Grand Theft Auto VI', type: 'ps5', backup: false, usb: false, uid: '10000001' },
    { title_id: 'CUSA00419', save_name: 'sdimg_SGTA50001', path: '/user/home/10000001/savedata/CUSA00419/sdimg_SGTA50001', dir: 'SGTA50001', title_name: 'Grand Theft Auto V', type: 'ps4', backup: false, usb: false, uid: '10000001' },
    { title_id: 'PPSA38500', save_name: 'USB_SLOT', path: '/mnt/usb0/USB_SLOT', dir: 'USB_SLOT', title_name: 'Grand Theft Auto VI', type: 'ps5', backup: false, usb: true, uid: '10000001' },
  ];
  let uploadedKey = null;
  let lastPfsMeta = null;
  const uploadedFiles = new Map();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), bytes: body.length });

    const json = (obj, code = 200) => {
      const s = JSON.stringify(obj);
      res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(s) });
      res.end(s);
    };

    if (url.pathname === '/api/status') return json({ mounted: mountedIdx >= 0, version: '2.0.12' });
    if (url.pathname === '/api/users') return json({ users: [{ id: '10000001', name: 'InfamousOne' }] });
    if (url.pathname === '/api/saves') return json({ saves });
    if (url.pathname === '/api/mount') {
      mountedIdx = Number(url.searchParams.get('idx'));
      return json({ ok: true, title_id: 'PPSA38500', dir_name: 'SLOT0001', main_title: 'Grand Theft Auto VI', sub_title: 'Story Mode', account_id: '0x1122334455667788' });
    }
    if (url.pathname === '/api/unmount') { mountedIdx = -1; return json({ ok: true }); }
    if (url.pathname === '/api/icon') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(Buffer.from('89504e470d0a1a0a0000000d', 'hex'));
    }
    if (url.pathname === '/api/files') {
      return json({ files: [...mountedFiles.entries()].map(([name, buf]) => ({ name, size: buf.length })) });
    }
    if (url.pathname === '/api/download_file') {
      const name = url.searchParams.get('name');
      const buf = mountedFiles.get(name);
      if (!buf) return json({ error: 'Not found' }, 404);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(buf);
    }
    if (url.pathname === '/api/upload_file') {
      const name = url.searchParams.get('name');
      mountedFiles.set(name, body);
      uploadedFiles.set(name, body);
      return json({ ok: true });
    }
    if (url.pathname === '/api/delete_file') {
      mountedFiles.delete(url.searchParams.get('name'));
      return json({ ok: true });
    }
    if (url.pathname === '/api/download_raw') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(Buffer.from('RAW-ENCRYPTED-SAVE-BYTES'));
    }
    if (url.pathname === '/api/download') {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      return res.end(Buffer.from('PK\x03\x04DECRYPTED-ZIP'));
    }
    if (url.pathname === '/api/export_title' || url.pathname === '/api/export_title_dec') {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      return res.end(Buffer.from(`PK\x03\x04TITLE-${url.pathname}`));
    }
    if (url.pathname === '/api/create_pfs') {
      lastPfsMeta = body.length ? JSON.parse(body.toString('utf8')) : null;
      uploadedFiles.clear();
      return json({ ok: true, key_recovered: true });
    }
    if (url.pathname === '/api/import_check') {
      return json({ exists: false, title_id: 'PPSA38500', dir_name: 'SLOT0002', main_title: 'Grand Theft Auto VI' });
    }
    if (url.pathname === '/api/upload_key') {
      uploadedKey = body;
      return json({ ok: true });
    }
    if (url.pathname === '/api/import_encrypted') {
      return json({ ok: true, title_id: 'CUSA00419', dir_name: 'SGTA50002', main_title: 'Grand Theft Auto V', exists: false, match: false, save_aid: '0xAAAA', user_aid: '0xBBBB' });
    }
    if (url.pathname === '/api/import_finish') {
      return json({ ok: true, title_id: 'PPSA38500', dir_name: 'SLOT0002', exists: false });
    }
    if (url.pathname === '/api/usb_list') return json({ drives: [{ num: 0, path: '/mnt/usb0' }] });
    if (url.pathname === '/api/dump_usb' || url.pathname === '/api/dump_title_usb' || url.pathname === '/api/dump_title_dec_usb') {
      return json({ ok: true });
    }
    if (url.pathname === '/api/import_usb_save') return json({ ok: true, title_id: 'PPSA38500', dir_name: 'USB_SLOT' });
    if (url.pathname === '/api/delete_save') return json({ ok: true });
    if (url.pathname === '/api/delete_title') return json({ ok: true, deleted: 2 });
    return json({ error: `Unhandled ${url.pathname}` }, 404);
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    calls,
    getUploadedKey: () => uploadedKey,
    getLastPfsMeta: () => lastPfsMeta,
    getUploadedFiles: () => uploadedFiles,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

test('parses basic SFO metadata cleanly', () => {
  const sfo = readSfoBasic(makeSfo({ titleId: 'PPSA38500', dirName: 'SLOT0009', mainTitle: 'Grand Theft Auto VI' }));
  assert.equal(sfo.TITLE_ID, 'PPSA38500');
  assert.equal(sfo.SAVEDATA_DIRECTORY, 'SLOT0009');
  assert.equal(sfo.MAINTITLE, 'Grand Theft Auto VI');
});

test('lists saves, mounts, inspects/uploads/deletes files, and exports single & whole-title backups', async () => {
  const mock = await startMockSaveMgr();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-sm-'));
  try {
    const client = createSaveMgrClient({ port: mock.port });
    assert.equal(await client.isRunning('127.0.0.1'), true);

    const listed = await client.listSaves('127.0.0.1');
    assert.equal(listed.source, 'savemgr');
    assert.equal(listed.saves.length, 3);
    assert.equal(listed.users['10000001'], 'InfamousOne');
    assert.equal(listed.saves[0].name, 'SLOT0001');
    assert.equal(listed.saves[2].usb, true);

    const mounted = await client.mountSave('127.0.0.1', 0);
    assert.equal(mounted.info.title_id, 'PPSA38500');
    assert.equal(mounted.files.length, 2);
    assert.ok(mounted.icon.startsWith('data:image/png;base64,'));

    const dlFile = path.join(tmp, 'JSAV0001');
    await client.downloadMountedFile('127.0.0.1', 'JSAV0001', dlFile);
    assert.equal(fs.readFileSync(dlFile, 'utf8'), 'GTA6-SAVE-DATA');

    const newFile = path.join(tmp, 'EXTRA.bin');
    fs.writeFileSync(newFile, 'HELLO-WORLD');
    await client.uploadMountedFile('127.0.0.1', 'EXTRA.bin', newFile);
    assert.equal((await client.listMountedFiles('127.0.0.1')).some(f => f.name === 'EXTRA.bin'), true);
    await client.deleteMountedFile('127.0.0.1', 'EXTRA.bin');
    assert.equal((await client.listMountedFiles('127.0.0.1')).some(f => f.name === 'EXTRA.bin'), false);

    const rawOut = path.join(tmp, 'raw.save');
    await client.downloadRawSave('127.0.0.1', 0, rawOut);
    assert.equal(fs.readFileSync(rawOut, 'utf8'), 'RAW-ENCRYPTED-SAVE-BYTES');

    const decOut = path.join(tmp, 'dec.zip');
    await client.downloadDecryptedSave('127.0.0.1', 0, decOut);
    assert.ok(fs.readFileSync(decOut).includes(Buffer.from('DECRYPTED-ZIP')));

    const titleEnc = path.join(tmp, 'title_enc.zip');
    await client.exportTitle('127.0.0.1', 'PPSA38500', '10000001', false, titleEnc);
    assert.ok(fs.readFileSync(titleEnc, 'utf8').includes('/api/export_title'));

    const titleDec = path.join(tmp, 'title_dec.zip');
    await client.exportTitle('127.0.0.1', 'PPSA38500', '10000001', true, titleDec);
    assert.ok(fs.readFileSync(titleDec, 'utf8').includes('/api/export_title_dec'));
  } finally {
    await mock.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('imports decrypted folder (preserving chives.json), multi-slot decrypted ZIP, encrypted PS4 save with key, USB & delete', async () => {
  const mock = await startMockSaveMgr();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-sm-imp-'));
  try {
    const client = createSaveMgrClient({ port: mock.port });

    // Decrypted folder with chives.json sidecar
    const folder = path.join(tmp, 'slot2');
    fs.mkdirSync(path.join(folder, 'sce_sys'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'sce_sys', 'param.sfo'), makeSfo({ dirName: 'SLOT0002' }));
    fs.writeFileSync(path.join(folder, 'JSAV0002'), 'NEW-GTA6-SLOT');
    fs.writeFileSync(path.join(folder, 'chives.json'), JSON.stringify({ pfs: { fs_ext: 1 } }));

    const prep = await client.prepareDecryptedFolderImport('127.0.0.1', '10000001', folder);
    assert.equal(prep.title_id, 'PPSA38500');
    assert.equal(prep.isPs4, false);
    assert.deepEqual(mock.getLastPfsMeta(), { pfs: { fs_ext: 1 } });
    // chives.json should NOT be uploaded as a regular file inside the PFS
    assert.equal(mock.getUploadedFiles().has('chives.json'), false);
    assert.equal(mock.getUploadedFiles().has('JSAV0002'), true);
    const fin = await client.finishImport('127.0.0.1', '10000001');
    assert.equal(fin.ok, true);

    // Multi-slot decrypted ZIP
    const zipPath = path.join(tmp, 'multi.zip');
    const r = spawnSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w') as zf:
  zf.write(sys.argv[2], 'SLOT_A/sce_sys/param.sfo')
  zf.writestr('SLOT_A/JSAV0001', b'A')
  zf.write(sys.argv[2], 'SLOT_B/sce_sys/param.sfo')
  zf.writestr('SLOT_B/JSAV0002', b'B')
`, zipPath, path.join(folder, 'sce_sys', 'param.sfo')]);
    assert.equal(r.status, 0);
    const zipRes = await client.importDecryptedZip('127.0.0.1', '10000001', zipPath);
    assert.equal(zipRes.total, 2);
    assert.equal(zipRes.imported.length, 2);

    // Encrypted PS4 save + .bin key
    const ps4Img = path.join(tmp, 'sdimg_SGTA50002');
    const ps4Key = path.join(tmp, 'SGTA50002.bin');
    fs.writeFileSync(ps4Img, 'PS4-ENC-BYTES');
    fs.writeFileSync(ps4Key, 'PS4-KEY-BYTES');
    const encCheck = await client.prepareEncryptedImport('127.0.0.1', '10000001', ps4Img, { binPath: ps4Key, isPs4: true });
    assert.equal(encCheck.match, false);
    assert.equal(mock.getUploadedKey().toString('utf8'), 'PS4-KEY-BYTES');

    // USB dump / import + delete
    await client.dumpToUsb('127.0.0.1', 0, 0);
    await client.dumpTitleToUsb('127.0.0.1', 'PPSA38500', '10000001', 0, false);
    const usbRes = await client.importUsbSave('127.0.0.1', 2, '10000001');
    assert.equal(usbRes.ok, true);
    await client.deleteSave('127.0.0.1', 0);
    await client.deleteTitle('127.0.0.1', 'PPSA38500', '10000001', false);
  } finally {
    await mock.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
