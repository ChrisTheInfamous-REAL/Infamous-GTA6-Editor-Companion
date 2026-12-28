const net = require('node:net');
const { fetchRemote } = require('./proxy.cjs');
const { deriveKeys: velocityDeriveKeys } = require('./velocity_bridge.cjs');

// GarlicSaves answers that retrying cannot fix (from GarlicTransfer's free_queue.cjs, GPL-3.0).
const CLOSED_WORDS = /\bsuspend(?:ed|s)?\b|until further notice|free (?:queue|tier|jobs|submissions)[^.]{0,40}\b(?:paused|disabled|unavailable|not available|stopped)\b|(?:priority|supporters?|paid|subscribers?)(?: members)? only|only (?:for )?(?:priority|supporters?|paid|subscribers?)/i;
const DAILY_WORDS = /\b(?:daily|per[- ]day|today|24 ?h(?:ours)?)\b[^\n]{0,60}\b(?:limit|quota|jobs?)\b|\b(?:limit|quota)\b[^\n]{0,60}\b(?:daily|per[- ]day|today|24 ?h(?:ours)?)\b/i;

function refusal(text) {
  const message = DAILY_WORDS.test(text || '')
    ? 'You have used your free GarlicSaves jobs for today (50 a day per user). Try again tomorrow, or use a Priority Queue subscription or a jailbroken PS5 as local oracle.'
    : CLOSED_WORDS.test(text || '')
      ? 'GarlicSaves has closed its free queue for now. Transfers need a Priority Queue subscription or a jailbroken PS5 as local oracle.'
      : '';
  return message ? Object.assign(new Error(message), { final: true }) : null;
}

function apiBase(serverUrl) {
  return serverUrl.replace(/\/+$/, '');
}

async function responseJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`HTOS returned a non-JSON response (${response.status}): ${text.slice(0, 200)}`);
  }
}

async function submitDerivation(serverUrl, workerKey, clientValue, serverValue, proxyUrl) {
  const form = new FormData();
  form.append('operation', 'ppr_derive');
  form.append('client_value', clientValue);
  form.append('server_value', serverValue);
  const response = await fetchRemote(`${apiBase(serverUrl)}/api/v1/jobs`, {
    method: 'POST',
    headers: { 'X-Worker-Key': workerKey },
    body: form,
  }, proxyUrl);
  const data = await responseJson(response);
  if (!response.ok) throw refusal(data.error) || new Error(data.error || `HTOS rejected the derivation (${response.status})`);
  if (!data.job_id) throw new Error('HTOS did not return a job ID');
  return { jobId: data.job_id, jobToken: data.job_token || '' };
}

async function derivationResult(serverUrl, workerKey, jobId, jobToken, onLog, proxyUrl) {
  const deadline = Date.now() + 600000;
  let logCount = 0;
  let queuePosition = 0;
  while (Date.now() < deadline) {
    const response = await fetchRemote(`${apiBase(serverUrl)}/api/v1/jobs/${jobId}`, {
      headers: { 'X-Worker-Key': workerKey, 'X-Job-Token': jobToken },
    }, proxyUrl);
    const data = await responseJson(response);
    if (!response.ok) throw new Error(data.error || 'Could not read the derivation job');
    const jobLogs = data.logs || [];
    for (const entry of jobLogs.slice(logCount)) {
      if (entry.msg) onLog(`[worker] ${entry.msg}`);
    }
    logCount = jobLogs.length;
    if (data.status === 'queued' && data.queue_position > 0 && data.queue_position !== queuePosition) {
      queuePosition = data.queue_position;
      onLog(`[oracle] Queue position ${queuePosition} of ${data.queue_total}`);
    }
    if (data.status === 'done') break;
    if (data.status === 'failed') throw refusal(data.error) || new Error(data.error || 'The volunteer worker failed');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const response = await fetchRemote(`${apiBase(serverUrl)}/api/v1/jobs/${jobId}/result`, {
    headers: { 'X-Worker-Key': workerKey, 'X-Job-Token': jobToken },
  }, proxyUrl);
  const data = await responseJson(response);
  if (!response.ok) throw new Error(data.error || 'Could not download the derivation result');
  for (const name of ['key1', 'key2', 'nonce1', 'nonce2']) {
    if (typeof data[name] !== 'string') throw new Error(`Worker result is missing ${name}`);
    const expected = name.startsWith('key') ? 32 : 8;
    if (data[name].length !== expected || !/^[0-9a-f]+$/i.test(data[name])) {
      throw new Error(`Worker returned an invalid ${name}`);
    }
  }
  return Buffer.concat([
    Buffer.from(data.key1, 'hex'),
    Buffer.from(data.key2, 'hex'),
    Buffer.from(data.nonce1, 'hex'),
    Buffer.from(data.nonce2, 'hex'),
  ]);
}

async function startRemoteOracle({ serverUrl, workerKey, proxyUrl, velocity, address, onLog, onRefused }) {
  const sockets = new Set();
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    sockets.add(socket);
    let input = Buffer.alloc(0);
    let running = false;
    socket.on('data', (chunk) => {
      if (running) return;
      input = Buffer.concat([input, chunk]);
      if (input.length < 32) return;
      running = true;
      const clientValue = input.subarray(0, 16).toString('hex');
      const serverValue = input.subarray(16, 32).toString('hex');
      (async () => {
        if (velocity && velocity.active) {
          const result = await velocityDeriveKeys({
            url: velocity.url,
            clientValue,
            serverValue,
            address: address || '192.168.1.50',
            proxyUrl,
            onLog,
          });
          socket.end(result);
          return;
        }
        const { jobId, jobToken } = await submitDerivation(serverUrl, workerKey, clientValue, serverValue, proxyUrl);
        onLog(`[oracle] submitted PPR job ${jobId}`);
        const result = await derivationResult(serverUrl, workerKey, jobId, jobToken, onLog, proxyUrl);
        socket.end(result);
      })().catch((error) => {
        onLog(`[oracle] ${error.message}`);
        socket.destroy();
        if (error.final) onRefused?.(error);
      });
    });
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, sockets, port: server.address().port };
}

function stopRemoteOracle(relay) {
  if (!relay) return;
  for (const socket of relay.sockets) socket.destroy();
  relay.server.close();
}

module.exports = { startRemoteOracle, stopRemoteOracle };
