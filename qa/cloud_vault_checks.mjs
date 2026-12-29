// Automated QA checks for Infamous Cloud Vault (cloud_vault.cjs).
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  sanitizeBackupName,
  normalizeTitleId,
  assertBackupId,
  normalizeDescription,
  createCloudClient,
} = require('../src/app/electron/cloud_vault.cjs');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

// 1. Unit validation tests
await test('sanitizes filenames and strips path traversal / control chars', async () => {
  assert.equal(sanitizeBackupName('  ../foo/bar\\save\x00.zip  '), 'save_.zip');
  const longName = 'a'.repeat(250) + '.zip';
  assert.equal(sanitizeBackupName(longName).length, 200);
  assert.ok(sanitizeBackupName(longName).endsWith('.zip'));
  assert.throws(() => sanitizeBackupName('   '));
});

await test('validates and normalizes Title IDs', async () => {
  assert.equal(normalizeTitleId(''), null);
  assert.equal(normalizeTitleId('ppsa38500'), 'PPSA38500');
  assert.equal(normalizeTitleId('CUSA00419'), 'CUSA00419');
  assert.throws(() => normalizeTitleId('PPSA123'));
  assert.throws(() => normalizeTitleId('NPWR12345'));
});

await test('validates 32-hex backup IDs and description length', async () => {
  const validId = '0123456789abcdef0123456789abcdef';
  assert.equal(assertBackupId(validId.toUpperCase()), validId);
  assert.throws(() => assertBackupId('not-a-valid-id'));
  assert.equal(normalizeDescription('hello'), 'hello');
  assert.equal(normalizeDescription(''), '');
  assert.throws(() => normalizeDescription('x'.repeat(1501)));
});

// 2. Integration tests against local mock GarlicSaves API + mock storage server
const backups = new Map();
const storageParts = new Map(); // id -> Map(partIdx -> Buffer)
const storageObjects = new Map(); // id -> Buffer
let storageSawCredHeader = false;
let forcedStatus = null;
const PART_SIZE = 1024; // small part size to exercise multi-part uploads

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const rawBody = Buffer.concat(chunks);
  const url = new URL(req.url, 'http://127.0.0.1');

  const sendJson = (status, obj) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };

  // Signed storage endpoints (MUST NOT receive X-Worker-Key / X-Installation-Id)
  if (url.pathname.startsWith('/storage/')) {
    if (req.headers['x-worker-key'] || req.headers['x-installation-id']) {
      storageSawCredHeader = true;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'PUT' && parts[1] === 'part') {
      const id = parts[2];
      const idx = Number(parts[3]);
      if (!storageParts.has(id)) storageParts.set(id, new Map());
      storageParts.get(id).set(idx, rawBody);
      res.writeHead(200);
      res.end();
      return;
    }
    if (req.method === 'GET' && parts[1] === 'obj') {
      const id = parts[2];
      const buf = storageObjects.get(id);
      if (!buf) { res.writeHead(404); res.end(); return; }
      const truncate = url.searchParams.get('truncate') === '1';
      const payload = truncate ? buf.subarray(0, Math.max(0, buf.length - 10)) : buf;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
      res.end(payload);
      return;
    }
  }

  // Save DB endpoints
  if (url.pathname.startsWith('/api/v1/savedb')) {
    if (req.headers['x-worker-key'] !== 'wk_test_secret') {
      return sendJson(401, { error: 'Invalid worker key' });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/savedb') {
      const tid = (url.searchParams.get('title_id') || '').toUpperCase();
      const page = Number(url.searchParams.get('page') || 1);
      if (!/^(PPSA|CUSA)\d{5}$/.test(tid)) return sendJson(400, { error: 'Invalid title_id' });
      return sendJson(200, {
        entries: [{ id: 123, title: 'GTA VI Story', title_id: tid, description: '100% done', platform: 'ps5', score: 12 }],
        has_next: page === 1,
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/savedb/123/download') {
      const zip = Buffer.from('PK\x03\x04mock-savedb-zip');
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(zip.length) });
      res.end(zip);
      return;
    }
  }

  // API endpoints (MUST receive X-Worker-Key)
  if (url.pathname.startsWith('/api/v1/cloud/')) {
    if (forcedStatus) {
      const st = forcedStatus;
      forcedStatus = null;
      return sendJson(st.code, { error: st.error });
    }
    if (req.headers['x-worker-key'] !== 'wk_test_secret') {
      return sendJson(401, { error: 'Invalid worker key' });
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/cloud/list') {
      const list = [...backups.values()];
      const used = list.reduce((acc, b) => acc + b.size_bytes, 0);
      return sendJson(200, {
        read: true,
        write: true,
        expiry: '2027-01-28 12:00:00',
        quota: 25000000000,
        used,
        backups: list,
      });
    }

    const body = rawBody.length ? JSON.parse(rawBody.toString('utf8')) : {};

    if (req.method === 'POST' && url.pathname === '/api/v1/cloud/start') {
      const id = 'a'.repeat(31) + String(backups.size + 1);
      const count = Math.ceil(body.size / PART_SIZE);
      const addr = server.address();
      const base = `http://127.0.0.1:${addr.port}`;
      const urls = Array.from({ length: count }, (_, i) => `${base}/storage/part/${id}/${i}?sig=priv`);
      backups.set(id, {
        id,
        name: body.name,
        title_id: body.title_id || null,
        size_bytes: body.size,
        state: 'uploading',
        created_at: '2026-12-29T04:00:00',
        description: '',
      });
      return sendJson(200, { id, part_size: PART_SIZE, urls });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/cloud/finish') {
      const b = backups.get(body.id);
      if (!b) return sendJson(404, { error: 'Not found' });
      const pmap = storageParts.get(body.id) || new Map();
      const assembled = Buffer.concat([...pmap.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]));
      if (assembled.length !== b.size_bytes) return sendJson(409, { error: 'Size mismatch' });
      storageObjects.set(body.id, assembled);
      b.state = 'ready';
      return sendJson(200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/cloud/download') {
      const b = backups.get(body.id);
      if (!b || b.state !== 'ready') return sendJson(404, { error: 'Not ready' });
      const addr = server.address();
      const qs = b.name === 'corrupt.bin' ? '?truncate=1' : '';
      return sendJson(200, { url: `http://127.0.0.1:${addr.port}/storage/obj/${body.id}${qs}` });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/cloud/description') {
      const b = backups.get(body.id);
      if (!b) return sendJson(404, { error: 'Not found' });
      b.description = body.description;
      return sendJson(200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/cloud/delete') {
      if (!backups.has(body.id)) return sendJson(404, { error: 'Not found' });
      backups.delete(body.id);
      storageObjects.delete(body.id);
      return sendJson(200, { ok: true });
    }
  }

  res.writeHead(404);
  res.end();
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'inf-cloud-qa-'));

try {
  const client = createCloudClient({
    getSettings: () => ({
      serverUrl: `http://127.0.0.1:${port}`,
      workerKey: 'wk_test_secret',
      installationId: 'inst_test_123',
      authorizedUser: 'InfamousTester',
      proxyUrl: '',
    }),
    fetchImpl: (url, opts) => fetch(url, opts),
  });

  await test('lists empty cloud vault with quota and account metadata', async () => {
    const res = await client.listBackups();
    assert.equal(res.read, true);
    assert.equal(res.write, true);
    assert.equal(res.quota, 25000000000);
    assert.equal(res.used, 0);
    assert.equal(res.remaining, 25000000000);
    assert.equal(res.authorizedUser, 'InfamousTester');
    assert.deepEqual(res.backups, []);
  });

  let uploadedId = '';
  const sampleBuf = Buffer.alloc(2500); // 3 parts (1024 + 1024 + 452)
  for (let i = 0; i < sampleBuf.length; i++) sampleBuf[i] = (i * 31) & 0xff;
  const samplePath = path.join(tmpDir, 'gta6_story.zip');
  await fs.writeFile(samplePath, sampleBuf);

  await test('uploads multi-part file without leaking credentials to signed storage URLs', async () => {
    const phases = [];
    const res = await client.uploadFile({
      filePath: samplePath,
      name: 'gta6_story.zip',
      titleId: 'ppsa38500',
      onProgress: p => phases.push(p.phase),
    });
    assert.equal(res.ok, true);
    assert.equal(res.title_id, 'PPSA38500');
    assert.equal(res.size_bytes, 2500);
    assert.equal(storageSawCredHeader, false, 'signed storage PUT must not receive GarlicSaves credentials');
    assert.ok(phases.includes('starting'));
    assert.ok(phases.includes('uploading'));
    assert.ok(phases.includes('finishing'));
    assert.ok(phases.includes('done'));
    uploadedId = res.id;
  });

  await test('downloads backup, verifies size, and matches bytes identically', async () => {
    const dest = path.join(tmpDir, 'downloaded.zip');
    const res = await client.downloadBackup({ id: uploadedId, destPath: dest, expectedSize: 2500, name: 'gta6_story.zip' });
    assert.equal(res.ok, true);
    assert.equal(res.size_bytes, 2500);
    assert.equal(storageSawCredHeader, false, 'signed storage GET must not receive GarlicSaves credentials');
    const got = await fs.readFile(dest);
    assert.deepEqual(got, sampleBuf);
  });

  await test('updates and clears backup description', async () => {
    await client.setDescription({ id: uploadedId, description: '100% story + modded garage' });
    let list = await client.listBackups();
    assert.equal(list.backups[0].description, '100% story + modded garage');
    await client.setDescription({ id: uploadedId, description: '' });
    list = await client.listBackups();
    assert.equal(list.backups[0].description, '');
  });

  await test('rejects truncated download and cleans up temp file', async () => {
    const corruptPath = path.join(tmpDir, 'corrupt.bin');
    await fs.writeFile(corruptPath, Buffer.alloc(100, 0x42));
    const up = await client.uploadFile({ filePath: corruptPath, name: 'corrupt.bin' });
    const outPath = path.join(tmpDir, 'should-not-exist.bin');
    await assert.rejects(
      () => client.downloadBackup({ id: up.id, destPath: outPath, expectedSize: 100 }),
      /Download size mismatch/
    );
    const files = await fs.readdir(tmpDir);
    assert.ok(!files.some(f => f.startsWith('should-not-exist.bin')));
    await client.deleteBackup({ id: up.id });
  });

  await test('deletes backup and reflects in list', async () => {
    await client.deleteBackup({ id: uploadedId });
    const list = await client.listBackups();
    assert.equal(list.backups.length, 0);
  });

  await test('surfaces friendly 401/403/409 errors and rejects missing workerKey', async () => {
    forcedStatus = { code: 403, error: 'Priority plan required' };
    await assert.rejects(() => client.listBackups(), /Priority plan required/);
    forcedStatus = { code: 409, error: 'Quota exceeded' };
    await assert.rejects(() => client.listBackups(), /Quota exceeded/);
    const unauth = createCloudClient({ getSettings: () => ({ serverUrl: `http://127.0.0.1:${port}`, workerKey: '' }) });
    await assert.rejects(() => unauth.listBackups(), /Connect GarlicSaves first/);
  });

  await test('lists and downloads community saves from Save DB', async () => {
    const res = await client.listSaveDb({ titleId: 'ppsa38500', page: 1 });
    assert.equal(res.title_id, 'PPSA38500');
    assert.equal(res.has_next, true);
    assert.equal(res.entries.length, 1);
    assert.equal(res.entries[0].id, 123);
    const outZip = path.join(tmpDir, 'savedb-123.zip');
    const dl = await client.downloadSaveDb({ entryId: 123, titleId: 'PPSA38500', destPath: outZip });
    assert.equal(dl.ok, true);
    const got = await fs.readFile(outZip);
    assert.equal(got.toString('latin1'), 'PK\x03\x04mock-savedb-zip');
  });

  console.log(`\nAll ${passed} Cloud Vault QA checks passed.`);
} finally {
  server.close();
  await fs.rm(tmpDir, { recursive: true, force: true });
}
