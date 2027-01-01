// Talks to The Infernal Circle server. The server decides what this account may do.
'use strict';

const http = require('node:http');
const tls = require('node:tls');
const https = require('node:https');

// The community server's address, and the fingerprint of its own certificate.
// Both are public. A new server certificate needs a new fingerprint here.
const COMMUNITY_URL = 'https://212.192.28.235:8094';
const COMMUNITY_FINGERPRINT = 'F1:54:1C:4A:35:B6:47:DD:22:57:7A:FE:FD:FE:A0:E5:68:43:EF:42:C6:5E:CD:29:53:37:C4:0E:8B:15:2E:3B';

const ROUTES = {
  me: () => ['GET', '/me'],
  username: ({ username }) => ['PUT', '/me/username', { username }],
  members: ({ q }) => ['GET', '/members?q=' + encodeURIComponent(String(q || ''))],
  member: ({ id, change }) => {
    if (!/^\d{5,25}$/.test(String(id))) throw new Error('Choose a member from the list.');
    return ['PATCH', '/members/' + id, change];
  },
  announcements: () => ['GET', '/announcements'],
  announce: ({ body }) => ['POST', '/announcements', { body }],
  unannounce: ({ id }) => ['DELETE', '/announcements/' + Number(id)],
  create: ({ meta }) => ['POST', '/uploads', meta],
  uploads: ({ scope, kind, q }) => ['GET', '/uploads?' + new URLSearchParams({ scope: scope || 'all', kind: kind || '', q: q || '' })],
  copied: ({ id }) => ['POST', one(id) + '/copied'],
  like: ({ id, on }) => [on ? 'PUT' : 'DELETE', one(id) + '/like'],
  report: ({ id, reason }) => ['POST', one(id) + '/report', { reason }],
  dismiss: ({ id }) => ['DELETE', one(id) + '/reports'],
  review: ({ id, status, note }) => ['PATCH', one(id), { status, note }],
  verify: ({ id, verified }) => ['PATCH', one(id), { verified: verified === 'broken' ? verified : verified === true }],
  remove: ({ id }) => ['DELETE', one(id)],
  shot: ({ id, n }) => ['GET', one(id) + '/shots/' + Number(n)],
  download: ({ id }) => ['GET', one(id) + '/file'],
};

const MAX_REPLY = 110 * 1024 * 1024;
const one = id => {
  if (!Number.isInteger(Number(id)) || Number(id) < 1) throw new Error('Choose an upload from the list.');
  return '/uploads/' + Number(id);
};

// A secure connection to a server with its own certificate. It is handed over for use
// only after the certificate matches, so nothing is ever sent to an impostor.
function pinned(url, fingerprint) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: url.hostname, port: Number(url.port || 443), rejectUnauthorized: false });
    socket.setTimeout(20000, () => socket.destroy(new Error('timeout')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      if (socket.getPeerCertificate().fingerprint256 === fingerprint) return resolve(socket);
      socket.destroy();
      reject(Object.assign(new Error("The community server's identity didn't match, so nothing was sent."), { shown: true }));
    });
  });
}

async function request(url, { method, headers, body }, fingerprint) {
  const local = url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !local) throw Object.assign(new Error('The community server address must be secure.'), { shown: true });
  const transport = url.protocol === 'https:' ? https : http;
  const options = { method, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) } };
  if (url.protocol === 'https:' && fingerprint) {
    const socket = await pinned(url, fingerprint.toUpperCase());
    options.createConnection = () => socket;
    options.headers.Connection = 'close';
  }
  return new Promise((resolve, reject) => {
    const req = transport.request(url, options, res => {
      const chunks = [];
      let size = 0;
      res.on('data', chunk => { chunks.push(chunk); size += chunk.length; if (size > MAX_REPLY) req.destroy(new Error('too large')); });
      res.on('error', reject);
      res.on('end', () => {
        const bytes = Buffer.concat(chunks);
        const type = String(res.headers['content-type'] || '');
        let data = {};
        if (type.startsWith('application/json')) {
          try { data = JSON.parse(bytes.toString('utf8')); } catch { /* not our server */ }
        }
        resolve({ status: res.statusCode, type, bytes, data });
      });
    });
    req.setTimeout(60000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

function createCommunityClient(
  base = process.env.INFAMOUS_COMMUNITY_URL || COMMUNITY_URL,
  fingerprint = process.env.INFAMOUS_COMMUNITY_FINGERPRINT || COMMUNITY_FINGERPRINT,
) {
  const root = String(base).replace(/\/+$/, '');
  let session = null;

  async function send(method, route, body, token) {
    const binary = Buffer.isBuffer(body);
    let reply;
    try {
      reply = await request(new URL(root + '/api/community' + route), {
        method,
        headers: { 'Content-Type': binary ? 'application/octet-stream' : 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: binary ? body : body ? JSON.stringify(body) : undefined,
      }, fingerprint);
    } catch (error) {
      if (error.shown) throw error;
      throw new Error('Could not reach the community server. Check your internet connection.');
    }
    if (reply.status !== 200) {
      const missing = reply.status === 404 && !reply.data.error && route.startsWith('/uploads');
      throw Object.assign(new Error(missing ? 'Sharing needs the newer server file on the bot host.'
        : reply.data.error || 'The community server is not available right now.'), { status: reply.status });
    }
    return reply.type.startsWith('application/json') ? reply.data : { bytes: reply.bytes, type: reply.type };
  }

  async function call({ discordToken, action, ...options } = {}) {
    if (action === 'status') return { online: Boolean(root) };
    if (!root) throw new Error("The community server isn't online yet.");
    if (action === 'upload') return upload(discordToken, options);
    if (!Object.hasOwn(ROUTES, action)) throw new Error('Unknown community action.');
    if (!discordToken) throw new Error('Sign in with Discord first.');
    const [method, route, body] = ROUTES[action](options);
    for (let attempt = 0; ; attempt++) {
      if (session?.discordToken !== discordToken) {
        const made = await send('POST', '/session', { accessToken: discordToken });
        session = { discordToken, value: made.session };
      }
      try {
        return await send(method, route, body, session.value);
      } catch (error) {
        if (error.status !== 401 || attempt) throw error;
        session = null;
      }
    }
  }

  // Sends the details, then each file. Nothing becomes visible until every part has arrived.
  async function upload(discordToken, { meta, file, shots = [] }) {
    const { id } = await call({ discordToken, action: 'create', meta });
    try {
      if (file) await send('PUT', one(id) + '/file', file, session.value);
      for (const shot of shots) await send('PUT', one(id) + '/shot', shot, session.value);
      return await send('POST', one(id) + '/publish', undefined, session.value);
    } catch (error) {
      await call({ discordToken, action: 'remove', id }).catch(() => {});
      throw error;
    }
  }

  return call;
}

module.exports = { createCommunityClient, COMMUNITY_URL };
