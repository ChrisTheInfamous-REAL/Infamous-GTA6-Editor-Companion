const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn } = require('node:child_process');
const { compareVersions, isUpdateUrl } = require('./updates.cjs');
const { fetchRemote } = require('./proxy.cjs');
const MAX_BYTES = 1024 * 1024 * 1024;

// The renderer never supplies an executable path, digest, or installer arguments.
async function stageUpdate(update, root, { proxyUrl = '', fetchImpl = fetchRemote } = {}) {
  if (!update.updateAvailable || !update.backgroundInstall || !isUpdateUrl(update.downloadUrl)
      || !/\.exe$/i.test(update.assetName) || !/^sha256:[a-f0-9]{64}$/i.test(update.assetDigest)
      || !Number.isSafeInteger(update.assetSize) || update.assetSize <= 0 || update.assetSize > MAX_BYTES) {
    throw new Error('A verified Windows update package is not available.');
  }
  await fsp.mkdir(root, { recursive: true });
  const directory = await fsp.mkdtemp(path.join(root, 'pending-'));
  const filename = path.join(directory, 'update.exe');
  try {
    const response = await fetchImpl(update.downloadUrl, {
      credentials: 'omit', signal: AbortSignal.timeout(20 * 60 * 1000),
    }, proxyUrl);
    if (!response.ok || !response.body) throw new Error('Update download failed: HTTP ' + response.status);
    const finalUrl = new URL(response.url || update.downloadUrl);
    if (finalUrl.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(finalUrl.hostname)) {
      await response.body.cancel();
      throw new Error('Untrusted update download location.');
    }
    let received = 0;
    const hash = createHash('sha256');
    const verify = new Transform({ transform(chunk, encoding, done) {
      received += chunk.length;
      if (received > update.assetSize) return done(new Error('Update exceeds expected size.'));
      hash.update(chunk); done(null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), verify, fs.createWriteStream(filename, { flags: 'wx' }));
    if (received !== update.assetSize || hash.digest('hex') !== update.assetDigest.slice(7).toLowerCase()) {
      throw new Error('Update checksum or size mismatch.');
    }
    await fsp.writeFile(path.join(directory, 'version.json'), JSON.stringify({ version: update.latestVersion }), { flag: 'wx' });
    return { directory, filename, version: update.latestVersion, digest: update.assetDigest.slice(7).toLowerCase() };
  } catch (error) {
    await fsp.rm(directory, { recursive: true, force: true });
    throw error;
  }
}

// Recheck the staged installer before handing it off to NSIS.
function launchUpdate(staged, { spawnImpl = spawn } = {}) {
  const hash = createHash('sha256');
  const fd = fs.openSync(staged.filename, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let n;
    while ((n = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, n));
  } finally { fs.closeSync(fd); }
  if (hash.digest('hex') !== staged.digest) throw new Error('Staged update checksum mismatch.');
  const child = spawnImpl(staged.filename, ['--updated', '/S', '--force-run'], {
    detached: true, stdio: 'ignore', windowsHide: true, shell: false,
  });
  child.on('error', error => console.error('Could not start update installer:', error.message));
  child.unref();
}

// Successful restart is the cleanup signal. Keep failed updates for inspection.
async function cleanUpdates(root, version) {
  const entries = await fsp.readdir(root, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^pending-[A-Za-z0-9]+$/.test(entry.name)) continue;
    const directory = path.join(root, entry.name);
    try {
      const marker = JSON.parse(await fsp.readFile(path.join(directory, 'version.json'), 'utf8'));
      if (compareVersions(version, marker.version) >= 0) await fsp.rm(directory, { recursive: true, force: true });
    } catch (error) { console.warn('Update cleanup deferred:', error.message); }
  }
}
module.exports = { stageUpdate, launchUpdate, cleanUpdates };
