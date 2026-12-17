// InfamousGTA6 Editor — Shared Velocity API v1 bridge for Electron PS5 Transfer, Pairing, Upload & Save Crypto.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { fetchRemote } = require('./proxy.cjs');

const DEFAULT_URL = 'https://api.vty.dev';
const UA = 'InfamousGTA6-Editor/VelocityClient';

function studioDataDir() {
  const desktop = Boolean(
    (app && app.isPackaged) ||
    process.env.SAVEGARAGE_DESKTOP === '1' ||
    process.env.VICECUSTOM_DESKTOP === '1'
  );
  if (!desktop) {
    return path.resolve(__dirname, '..', '..', 'infamous', 'data');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'InfamousGTA6 Studio');
  }
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || os.homedir(), 'InfamousGTA6 Studio');
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'InfamousGTA6 Studio');
}

function getVelocityConfig() {
  try {
    const cfgPath = path.join(studioDataDir(), 'config.json');
    if (!fs.existsSync(cfgPath)) return { active: false, unlocked: false, url: DEFAULT_URL };
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const be = raw && typeof raw.backends === 'object' ? raw.backends : {};
    const vel = be && typeof be.velocity === 'object' ? be.velocity : {};
    const unlocked = true;
    const enabled = Boolean(vel.enabled);
    const active = Boolean(enabled && be.primary === 'velocity');
    const url = String(vel.url || DEFAULT_URL).trim().replace(/\/+$/, '') || DEFAULT_URL;
    return { active, unlocked, enabled, url };
  } catch {
    return { active: false, unlocked: false, url: DEFAULT_URL };
  }
}

async function parseJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Velocity returned a non-JSON response (${response.status}): ${text.slice(0, 200)}`);
  }
}

function errMsg(data, status) {
  if (data && typeof data === 'object') {
    if (data.error && typeof data.error === 'object' && data.error.message) return String(data.error.message);
    if (typeof data.error === 'string' && data.error) return data.error;
    if (data.message) return String(data.message);
  }
  return `Velocity HTTP ${status}`;
}

function safeName(name) {
  const cleaned = String(name || '').replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned.slice(0, 96) || 'save.bin';
}

async function deriveKeys({ url = DEFAULT_URL, clientValue, serverValue, address = '192.168.1.50', proxyUrl, onLog }) {
  const base = String(url || DEFAULT_URL).replace(/\/+$/, '');
  const submitRes = await fetchRemote(`${base}/v1/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify({
      platform: 'ps5',
      operation: 'pairing-keys',
      client_value: String(clientValue || '').toLowerCase(),
      server_value: String(serverValue || '').toLowerCase(),
      address: String(address || '192.168.1.50'),
    }),
  }, proxyUrl);
  const created = await parseJson(submitRes);
  if (!submitRes.ok) throw new Error(errMsg(created, submitRes.status));
  const jobId = created.job_id;
  const readToken = created.read_token || '';
  if (!jobId || !readToken) throw new Error('Velocity did not return a job ID and read token');
  if (onLog) onLog(`[velocity] submitted pairing-keys job ${jobId} via ${base}`);

  const deadline = Date.now() + 90000;
  let lastState = '';
  while (Date.now() < deadline) {
    const res = await fetchRemote(`${base}/v1/jobs/${jobId}/result`, {
      headers: { Authorization: `Bearer ${readToken}`, 'User-Agent': UA },
    }, proxyUrl);
    const data = await parseJson(res);
    if (!res.ok) throw new Error(errMsg(data, res.status));
    const st = data.state || data.status || '';
    if (st && st !== lastState) {
      lastState = st;
      if (onLog && st !== 'completed') onLog(`[velocity] pairing-keys state: ${st}`);
    }
    if (st === 'completed') {
      const payload = data.result || data;
      const khex = String(payload.keys || '').trim();
      if (khex && /^[0-9a-f]{80}$/i.test(khex)) {
        return Buffer.from(khex, 'hex');
      }
      const key1 = payload.key1 || payload.key_1 || '';
      const key2 = payload.key2 || payload.key_2 || '';
      const nonce1 = payload.nonce1 || payload.nonce_1 || '';
      const nonce2 = payload.nonce2 || payload.nonce_2 || '';
      for (const [k, v, len] of [['key1', key1, 32], ['key2', key2, 32], ['nonce1', nonce1, 8], ['nonce2', nonce2, 8]]) {
        if (typeof v !== 'string' || v.length !== len || !/^[0-9a-f]+$/i.test(v)) {
          throw new Error(`Velocity returned an invalid ${k}`);
        }
      }
      return Buffer.concat([
        Buffer.from(key1, 'hex'),
        Buffer.from(key2, 'hex'),
        Buffer.from(nonce1, 'hex'),
        Buffer.from(nonce2, 'hex'),
      ]);
    }
    if (st === 'failed' || st === 'cancelled') {
      throw new Error(errMsg(data, res.status) || `Velocity pairing-keys ${st}`);
    }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Velocity pairing-keys timed out');
}

async function runVelocitySaveJob({
  url = DEFAULT_URL, operation, platform = 'ps5', accountId = '', inputs = [],
  resultPath, proxyUrl, signal, onLog, onStatus,
}) {
  const base = String(url || DEFAULT_URL).replace(/\/+$/, '');
  if (!inputs.length) throw new Error('No input save file provided for Velocity job');
  const inputFile = inputs[0];
  const fileName = safeName(path.basename(inputFile));
  const opts = {};
  if (operation === 'decrypt') {
    opts.include_sce_sys = true;
  } else if (accountId) {
    opts.account_id = String(accountId).toLowerCase();
  }

  if (onLog) onLog(`[velocity] submitting ${operation} job to ${base}`);
  const submitRes = await fetchRemote(`${base}/v1/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify({
      platform: platform || 'ps5',
      operation,
      inputs: [{ id: 'save', artifact_id: 'pending' }],
      options: opts,
    }),
    signal,
  }, proxyUrl);
  const created = await parseJson(submitRes);
  if (!submitRes.ok) throw new Error(errMsg(created, submitRes.status));
  const jobId = created.job_id;
  const readToken = created.read_token || '';
  if (!jobId || !readToken) throw new Error('Velocity did not return a job ID');
  if (onLog) onLog(`[velocity] job ${jobId} created — uploading ${fileName}`);

  const rawBytes = await fsp.readFile(inputFile);
  const upRes = await fetchRemote(`${base}/v1/artifacts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${readToken}`,
      'Content-Type': 'application/octet-stream',
      'X-Velocity-Job': jobId,
      'X-Velocity-Name': fileName,
      'User-Agent': UA,
    },
    body: rawBytes,
    signal,
  }, proxyUrl);
  if (!upRes.ok) {
    const upData = await parseJson(upRes).catch(() => ({}));
    throw new Error(errMsg(upData, upRes.status));
  }
  if (onLog) onLog(`[velocity] uploaded ${rawBytes.length} bytes — waiting for worker`);
  if (onStatus) onStatus(`${operation}: queued on Velocity…`);

  const deadline = Date.now() + 600000;
  let lastState = '';
  let outputs = [];
  while (Date.now() < deadline) {
    if (signal && signal.aborted) {
      fetchRemote(`${base}/v1/jobs/${jobId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${readToken}`, 'User-Agent': UA },
      }, proxyUrl).catch(() => {});
      throw new Error('Canceled');
    }
    const pollRes = await fetchRemote(`${base}/v1/jobs/${jobId}/result`, {
      headers: { Authorization: `Bearer ${readToken}`, 'User-Agent': UA },
      signal,
    }, proxyUrl);
    const data = await parseJson(pollRes);
    if (!pollRes.ok) throw new Error(errMsg(data, pollRes.status));
    const st = data.state || data.status || '';
    if (st && st !== lastState) {
      lastState = st;
      if (onLog) onLog(`[velocity] job ${jobId}: ${st}`);
      if (onStatus) onStatus(`${operation}: ${st} (Velocity)`);
    }
    if (st === 'completed') {
      outputs = Array.isArray(data.outputs) ? data.outputs : (Array.isArray(data.result?.outputs) ? data.result.outputs : []);
      break;
    }
    if (st === 'failed' || st === 'cancelled') {
      throw new Error(errMsg(data, pollRes.status) || `Velocity ${operation} ${st}`);
    }
    await new Promise(r => setTimeout(r, 1000));
  }

  const preferred = operation === 'decrypt' ? 'save-tree' : 'save-image';
  let outName = preferred;
  if (outputs.length) {
    const names = outputs.map(o => (typeof o === 'string' ? o : (o && (o.name || o.id)) || '')).filter(Boolean);
    if (names.includes(preferred)) outName = preferred;
    else if (names.length) outName = names[0];
  }

  if (onStatus) onStatus('Downloading result from Velocity…');
  const dlRes = await fetchRemote(`${base}/v1/jobs/${jobId}/outputs/${encodeURIComponent(outName)}`, {
    headers: { Authorization: `Bearer ${readToken}`, 'User-Agent': UA },
    signal,
  }, proxyUrl);
  if (!dlRes.ok) {
    const dlData = await parseJson(dlRes).catch(() => ({}));
    throw new Error(errMsg(dlData, dlRes.status));
  }
  const outBuf = Buffer.from(await dlRes.arrayBuffer());
  await fsp.mkdir(path.dirname(resultPath), { recursive: true });
  await fsp.writeFile(resultPath, outBuf);
  if (onLog) onLog(`[velocity] downloaded ${outName} (${outBuf.length} bytes)`);
  return { jobId };
}

module.exports = { DEFAULT_URL, getVelocityConfig, deriveKeys, runVelocitySaveJob };
