// InfamousGTA6 Editor • GarlicSaves Cloud Vault client. GPL-3.0.
// Built against https://garlicsaves.com/api/docs (#backups).
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { fetchRemote } = require('./proxy.cjs');

const DEFAULT_PART_SIZE = 32 * 1024 * 1024; // 32 MiB (33,554,432 bytes)
const MAX_BACKUPS = 500;
const MAX_NAME_LEN = 200;
const MAX_DESC_LEN = 1500;
const BACKUP_ID_RE = /^[a-f0-9]{32}$/;
const TITLE_ID_RE = /^(PPSA|CUSA)\d{5}$/i;

function normalizeOrigin(serverUrl) {
  const origin = String(serverUrl || 'https://garlicsaves.com').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(origin)) throw new Error('Enter a valid GarlicSaves server URL in Settings.');
  return origin;
}

function sanitizeBackupName(rawName) {
  const leaf = String(rawName || '').trim().split(/[\\/]/).pop() || '';
  const base = leaf
    .replace(/[\x00-\x1f\x7f\\/]+/g, '_')
    .trim();
  if (!base || base === '.' || base === '..') throw new Error('Choose a valid filename for the cloud backup.');
  if (base.length <= MAX_NAME_LEN) return base;
  const ext = path.extname(base).slice(0, 20);
  const stem = base.slice(0, MAX_NAME_LEN - ext.length);
  return (stem || 'backup') + ext;
}

function normalizeTitleId(raw) {
  const text = String(raw || '').trim().toUpperCase();
  if (!text) return null;
  if (!TITLE_ID_RE.test(text)) {
    throw new Error('Title ID must be PPSA or CUSA followed by 5 digits (for example PPSA38500).');
  }
  return text;
}

function assertBackupId(id) {
  const text = String(id || '').trim().toLowerCase();
  if (!BACKUP_ID_RE.test(text)) throw new Error('Invalid cloud backup ID.');
  return text;
}

function normalizeDescription(raw) {
  const text = String(raw ?? '');
  if (text.length > MAX_DESC_LEN) {
    throw new Error(`Description must be at most ${MAX_DESC_LEN} characters.`);
  }
  return text;
}

function assertEntryId(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new Error('Invalid Save DB entry ID.');
  return n;
}

function normalizePage(page) {
  const n = Number(page || 1);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error('Page must be between 1 and 100.');
  return n;
}

function formatApiError(status, payload, fallback) {
  const serverMsg = payload && typeof payload.error === 'string' && payload.error.trim() ? payload.error.trim() : '';
  if (status === 401) {
    return serverMsg || 'GarlicSaves authorization is missing or expired. Re-connect GarlicSaves in Settings.';
  }
  if (status === 403) {
    return serverMsg || 'This key lacks authorized installation API access on GarlicSaves.';
  }
  if (status === 404) {
    if (!serverMsg || /^unavailable$/i.test(serverMsg)) {
      return 'Private Cloud Backups is not currently available for this account or installation on GarlicSaves.';
    }
    return serverMsg;
  }
  if (status === 409) {
    return serverMsg || 'Storage quota, 500-backup limit, or upload state conflict.';
  }
  if (status === 400) {
    return serverMsg || 'Invalid request fields.';
  }
  return serverMsg || `${fallback} (HTTP ${status})`;
}

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function createCloudClient({
  getSettings,
  fetchImpl = (url, options, proxyUrl) => fetchRemote(url, options, proxyUrl),
} = {}) {
  function requireCredentials() {
    const settings = (typeof getSettings === 'function' ? getSettings() : getSettings) || {};
    const workerKey = String(settings.workerKey || '').trim();
    const installationId = String(settings.installationId || '').trim();
    if (!workerKey) {
      throw new Error('Connect GarlicSaves first before using Cloud Vault.');
    }
    return {
      origin: normalizeOrigin(settings.serverUrl),
      proxyUrl: String(settings.proxyUrl || '').trim(),
      workerKey,
      installationId,
      authorizedUser: String(settings.authorizedUser || '').trim(),
    };
  }

  function authHeaders(creds, json = false) {
    const headers = {
      Accept: 'application/json',
      'X-Worker-Key': creds.workerKey,
      'Cache-Control': 'no-store',
    };
    if (creds.installationId) headers['X-Installation-Id'] = creds.installationId;
    if (json) headers['Content-Type'] = 'application/json';
    return headers;
  }

  async function apiRequest(endpoint, { method = 'GET', body, fallbackError = 'Cloud request failed' } = {}) {
    const creds = requireCredentials();
    const url = `${creds.origin}/api/v1/cloud/${endpoint.replace(/^\/+/, '')}`;
    const options = {
      method,
      headers: authHeaders(creds, body !== undefined),
      credentials: 'omit',
      cache: 'no-store',
    };
    if (body !== undefined) options.body = JSON.stringify(body);
    const response = await fetchImpl(url, options, creds.proxyUrl);
    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      throw new Error(formatApiError(response.status, payload, fallbackError));
    }
    return { payload: payload || {}, creds };
  }

  async function listBackups() {
    const { payload, creds } = await apiRequest('list', {
      method: 'GET',
      fallbackError: 'Could not load cloud backups',
    });
    const quota = Number(payload.quota || 0);
    const used = Number(payload.used || 0);
    const backups = Array.isArray(payload.backups) ? payload.backups.map(b => ({
      id: String(b.id || ''),
      name: String(b.name || ''),
      title_id: b.title_id ? String(b.title_id) : null,
      size_bytes: Number(b.size_bytes || 0),
      state: String(b.state || 'ready'),
      created_at: b.created_at ? String(b.created_at) : '',
      description: typeof b.description === 'string' ? b.description : '',
    })) : [];
    return {
      read: Boolean(payload.read),
      write: Boolean(payload.write),
      expiry: payload.expiry ? String(payload.expiry) : null,
      quota,
      used,
      remaining: Math.max(0, quota - used),
      maxBackups: MAX_BACKUPS,
      count: backups.length,
      authorizedUser: creds.authorizedUser,
      backups,
    };
  }

  async function uploadFile({ filePath, name, titleId = '', onProgress }) {
    const emit = (info) => { if (typeof onProgress === 'function') onProgress(info); };
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw new Error('Select a file to upload.');
    const totalSize = stat.size;
    if (totalSize <= 0) throw new Error('Cannot upload an empty file.');

    const cleanName = sanitizeBackupName(name || path.basename(filePath));
    const cleanTitleId = normalizeTitleId(titleId);
    const startBody = { name: cleanName, size: totalSize };
    if (cleanTitleId) startBody.title_id = cleanTitleId;

    emit({ phase: 'starting', name: cleanName, loaded: 0, total: totalSize, part: 0, parts: 0 });
    const { payload: started, creds } = await apiRequest('start', {
      method: 'POST',
      body: startBody,
      fallbackError: 'Could not start cloud upload',
    });

    const id = assertBackupId(started.id);
    const partSize = Number(started.part_size || DEFAULT_PART_SIZE);
    const urls = Array.isArray(started.urls) ? started.urls : [];
    const expectedParts = Math.ceil(totalSize / partSize);
    if (!urls.length || urls.length < expectedParts) {
      throw new Error('GarlicSaves returned an incomplete upload plan.');
    }

    const fh = await fsp.open(filePath, 'r');
    let uploadedBytes = 0;
    try {
      for (let i = 0; i < expectedParts; i++) {
        const offset = i * partSize;
        const length = Math.min(partSize, totalSize - offset);
        const buf = Buffer.allocUnsafe(length);
        let filled = 0;
        while (filled < length) {
          const { bytesRead } = await fh.read(buf, filled, length - filled, offset + filled);
          if (bytesRead <= 0) throw new Error('Unexpected end of file while reading upload part.');
          filled += bytesRead;
        }
        emit({
          phase: 'uploading',
          id,
          name: cleanName,
          loaded: uploadedBytes,
          total: totalSize,
          part: i + 1,
          parts: expectedParts,
        });
        // Send NO GarlicSaves credentials to signed storage URLs.
        const partUrl = String(urls[i]);
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const putResp = await fetchImpl(partUrl, {
              method: 'PUT',
              body: buf,
              headers: { 'Content-Length': String(length) },
              credentials: 'omit',
              cache: 'no-store',
            }, creds.proxyUrl);
            if (!putResp.ok) {
              throw new Error(`Storage upload failed on part ${i + 1}/${expectedParts} (HTTP ${putResp.status}).`);
            }
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            if (attempt === 0) await new Promise(r => setTimeout(r, 600));
          }
        }
        if (lastErr) throw lastErr;
        uploadedBytes += length;
        emit({
          phase: 'uploading',
          id,
          name: cleanName,
          loaded: uploadedBytes,
          total: totalSize,
          part: i + 1,
          parts: expectedParts,
        });
      }
    } finally {
      await fh.close();
    }

    emit({ phase: 'finishing', id, name: cleanName, loaded: totalSize, total: totalSize, part: expectedParts, parts: expectedParts });
    const { payload: finished } = await apiRequest('finish', {
      method: 'POST',
      body: { id },
      fallbackError: 'Could not finalize cloud upload',
    });
    if (finished && finished.ok === false) {
      throw new Error(finished.error || 'Server could not verify uploaded parts.');
    }
    emit({ phase: 'done', id, name: cleanName, loaded: totalSize, total: totalSize, part: expectedParts, parts: expectedParts });
    return { ok: true, id, name: cleanName, size_bytes: totalSize, title_id: cleanTitleId };
  }

  async function downloadBackup({ id, destPath, expectedSize = 0, name = '', onProgress }) {
    const emit = (info) => { if (typeof onProgress === 'function') onProgress(info); };
    const cleanId = assertBackupId(id);
    emit({ phase: 'starting', id: cleanId, name, loaded: 0, total: Number(expectedSize || 0) });

    const { payload, creds } = await apiRequest('download', {
      method: 'POST',
      body: { id: cleanId },
      fallbackError: 'Could not get cloud download link',
    });
    const signedUrl = String(payload.url || '').trim();
    if (!/^https?:\/\//i.test(signedUrl)) {
      throw new Error('GarlicSaves returned an invalid download link.');
    }

    // Fetch from signed storage URL with NO GarlicSaves credentials.
    const response = await fetchImpl(signedUrl, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
    }, creds.proxyUrl);
    if (!response.ok) {
      throw new Error(`Cloud storage download failed (HTTP ${response.status}).`);
    }

    const total = Number(expectedSize || response.headers?.get?.('content-length') || 0);
    const tmpPath = `${destPath}.part-${Date.now()}`;
    let written = 0;
    const out = fs.createWriteStream(tmpPath);
    try {
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = Buffer.from(value);
          if (!out.write(chunk)) {
            await new Promise(resolve => out.once('drain', resolve));
          }
          written += chunk.length;
          emit({ phase: 'downloading', id: cleanId, name, loaded: written, total });
        }
      } else {
        const buf = Buffer.from(await response.arrayBuffer());
        out.write(buf);
        written = buf.length;
        emit({ phase: 'downloading', id: cleanId, name, loaded: written, total: total || written });
      }
      await new Promise((resolve, reject) => {
        out.on('error', reject);
        out.end(resolve);
      });

      if (expectedSize > 0 && written !== Number(expectedSize)) {
        throw new Error(`Download size mismatch: expected ${expectedSize} bytes, received ${written} bytes.`);
      }
      await fsp.rename(tmpPath, destPath);
      emit({ phase: 'done', id: cleanId, name, loaded: written, total: written });
      return { ok: true, id: cleanId, path: destPath, size_bytes: written };
    } catch (err) {
      out.destroy();
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  async function setDescription({ id, description }) {
    const cleanId = assertBackupId(id);
    const cleanDesc = normalizeDescription(description);
    await apiRequest('description', {
      method: 'POST',
      body: { id: cleanId, description: cleanDesc },
      fallbackError: 'Could not update backup description',
    });
    return { ok: true, id: cleanId, description: cleanDesc };
  }

  async function deleteBackup({ id }) {
    const cleanId = assertBackupId(id);
    await apiRequest('delete', {
      method: 'POST',
      body: { id: cleanId },
      fallbackError: 'Could not delete cloud backup',
    });
    return { ok: true, id: cleanId };
  }

  async function listSaveDb({ titleId, page = 1 }) {
    const cleanTitleId = normalizeTitleId(titleId);
    if (!cleanTitleId) throw new Error('Enter a Title ID (PPSA or CUSA followed by 5 digits).');
    const cleanPage = normalizePage(page);
    const creds = requireCredentials();
    const url = `${creds.origin}/api/v1/savedb?title_id=${encodeURIComponent(cleanTitleId)}&page=${cleanPage}`;
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: authHeaders(creds, false),
      credentials: 'omit',
      cache: 'no-store',
    }, creds.proxyUrl);
    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      throw new Error(formatApiError(response.status, payload, 'Could not load Save DB entries'));
    }
    const entries = Array.isArray(payload?.entries) ? payload.entries.map(e => ({
      id: Number(e.id || 0),
      title: String(e.title || ''),
      title_id: String(e.title_id || cleanTitleId).toUpperCase(),
      description: String(e.description || ''),
      platform: String(e.platform || (cleanTitleId.startsWith('PPSA') ? 'ps5' : 'ps4')).toLowerCase(),
      score: Number(e.score || 0),
    })) : [];
    return {
      title_id: cleanTitleId,
      page: cleanPage,
      has_next: Boolean(payload?.has_next),
      entries,
    };
  }

  async function downloadSaveDb({ entryId, titleId, destPath, onProgress }) {
    const emit = (info) => { if (typeof onProgress === 'function') onProgress(info); };
    const cleanEntryId = assertEntryId(entryId);
    const cleanTitleId = normalizeTitleId(titleId);
    if (!cleanTitleId) throw new Error('Enter a valid Title ID.');
    const creds = requireCredentials();
    const name = `savedb-${cleanEntryId}.zip`;
    emit({ phase: 'starting', id: String(cleanEntryId), name, loaded: 0, total: 0 });
    const url = `${creds.origin}/api/v1/savedb/${cleanEntryId}/download?title_id=${encodeURIComponent(cleanTitleId)}`;
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: authHeaders(creds, false),
      credentials: 'omit',
      cache: 'no-store',
    }, creds.proxyUrl);
    if (!response.ok) {
      const payload = await parseJsonSafe(response);
      throw new Error(formatApiError(response.status, payload, 'Could not download Save DB archive'));
    }
    const total = Number(response.headers?.get?.('content-length') || 0);
    const tmpPath = `${destPath}.part-${Date.now()}`;
    let written = 0;
    const out = fs.createWriteStream(tmpPath);
    try {
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = Buffer.from(value);
          if (!out.write(chunk)) {
            await new Promise(resolve => out.once('drain', resolve));
          }
          written += chunk.length;
          emit({ phase: 'downloading', id: String(cleanEntryId), name, loaded: written, total });
        }
      } else {
        const buf = Buffer.from(await response.arrayBuffer());
        out.write(buf);
        written = buf.length;
        emit({ phase: 'downloading', id: String(cleanEntryId), name, loaded: written, total: total || written });
      }
      await new Promise((resolve, reject) => {
        out.on('error', reject);
        out.end(resolve);
      });
      if (written <= 0) throw new Error('Downloaded Save DB archive was empty.');
      await fsp.rename(tmpPath, destPath);
      emit({ phase: 'done', id: String(cleanEntryId), name, loaded: written, total: written });
      return { ok: true, id: cleanEntryId, title_id: cleanTitleId, path: destPath, size_bytes: written };
    } catch (err) {
      out.destroy();
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  return {
    listBackups,
    uploadFile,
    downloadBackup,
    setDescription,
    deleteBackup,
    listSaveDb,
    downloadSaveDb,
  };
}

module.exports = {
  DEFAULT_PART_SIZE,
  MAX_BACKUPS,
  MAX_NAME_LEN,
  MAX_DESC_LEN,
  sanitizeBackupName,
  normalizeTitleId,
  assertBackupId,
  assertEntryId,
  normalizePage,
  normalizeDescription,
  createCloudClient,
};
