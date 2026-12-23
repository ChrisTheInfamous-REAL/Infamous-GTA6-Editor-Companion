// InfamousGTA6 Editor — Standalone EXE-only Discord Sign-In & JSON Allowlist Checker
// Uses Discord OAuth2 Implicit Grant (public Client ID only, no Client Secret, no backend server needed).
// Redirect URI to add in Discord Developer Portal -> OAuth2 -> Redirects:
//   http://127.0.0.1:48765/callback
'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const { shell } = require('electron');

const CALLBACK_PORT = 48765;
const REDIRECT_URI = `http://127.0.0.1:${CALLBACK_PORT}/callback`;

// Baked-in defaults (fill these in before building your final EXE so users never see any config fields):
const DEFAULT_CLIENT_ID = '1583215607908929738';
const DEFAULT_ALLOWLIST_URL = 'https://gist.githubusercontent.com/ChrisTheInfamous-REAL/ec14ea350b2e9d3539a6f53942f48787/raw/allowlist.json';
const OWNER_DISCORD_ID = '818129246102355998';
const DEFAULT_GIST_ID = 'ec14ea350b2e9d3539a6f53942f48787';
const DEFAULT_GIST_FILE = 'allowlist.json';

function isOwnerId(discordId) {
  return String(discordId || '').trim() === OWNER_DISCORD_ID;
}

function normalizeEntries(json) {
  if (!Array.isArray(json)) return [];
  const out = [];
  const seen = new Set();
  for (const x of json) {
    let id = '';
    let note = '';
    if (typeof x === 'string' || typeof x === 'number') {
      id = String(x).trim();
    } else if (x && typeof x === 'object') {
      id = String(x.id || x.discordId || '').trim();
      note = String(x.note || '').trim();
    }
    if (/^\d{17,22}$/.test(id) && !seen.has(id)) {
      seen.add(id);
      out.push({ id, note });
    }
  }
  return out;
}

async function gistAdminLoad({ token, gistId } = {}) {
  const tok = String(token || '').trim();
  const gid = String(gistId || DEFAULT_GIST_ID).trim();
  if (!tok) throw new Error('Enter your GitHub Gist token first.');
  const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gid)}`, {
    headers: {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'InfamousGTA6-Editor',
    },
  });
  if (resp.status === 401 || resp.status === 403) throw new Error('GitHub token rejected — make sure it has the "gist" permission.');
  if (!resp.ok) throw new Error(`GitHub Gist read failed (${resp.status}).`);
  const gist = await resp.json();
  const file = gist.files && (gist.files[DEFAULT_GIST_FILE] || Object.values(gist.files)[0]);
  const raw = file && file.content ? file.content : '[]';
  const parsed = JSON.parse(raw);
  return { entries: normalizeEntries(parsed), fileName: (file && file.filename) || DEFAULT_GIST_FILE };
}

async function gistAdminSave({ token, gistId, entries } = {}) {
  const tok = String(token || '').trim();
  const gid = String(gistId || DEFAULT_GIST_ID).trim();
  if (!tok) throw new Error('Enter your GitHub Gist token first.');
  const clean = normalizeEntries(entries);
  const payload = clean.map((e) => (e.note ? { id: e.id, note: e.note } : e.id));
  const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gid)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${tok}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'InfamousGTA6-Editor',
    },
    body: JSON.stringify({
      files: {
        [DEFAULT_GIST_FILE]: {
          content: JSON.stringify(payload, null, 2) + '\n',
        },
      },
    }),
  });
  if (resp.status === 401 || resp.status === 403) throw new Error('GitHub token lacks write access — make sure it has the "gist" permission.');
  if (!resp.ok) throw new Error(`GitHub Gist update failed (${resp.status}).`);
  return { ok: true, entries: clean };
}

function parseAllowlist(json, discordId) {
  const id = String(discordId || '').trim();
  if (!id || !json) return { npcBuilder: false };
  if (Array.isArray(json)) {
    const hit = json.some((x) => {
      if (typeof x === 'string' || typeof x === 'number') return String(x).trim() === id;
      if (x && typeof x === 'object') return String(x.id || x.discordId || '').trim() === id && x.npcBuilder !== false;
      return false;
    });
    return { npcBuilder: hit };
  }
  if (typeof json === 'object') {
    if (Array.isArray(json.allowed) || Array.isArray(json.npcBuilder)) {
      const list = json.npcBuilder || json.allowed || [];
      return parseAllowlist(list, id);
    }
    const entry = json[id];
    if (entry === true) return { npcBuilder: true };
    if (entry && typeof entry === 'object') return { npcBuilder: entry.npcBuilder !== false };
  }
  return { npcBuilder: false };
}

async function fetchAllowlistFeatures(allowlistUrl, discordId) {
  const url = String(allowlistUrl || DEFAULT_ALLOWLIST_URL).trim();
  if (!url) return { npcBuilder: false, reason: 'No allowlist URL configured.' };
  const sep = url.includes('?') ? '&' : '?';
  const resp = await fetch(`${url}${sep}_t=${Date.now()}`, {
    headers: { 'Cache-Control': 'no-cache', Accept: 'application/json, text/plain' },
  });
  if (!resp.ok) throw new Error(`Could not fetch allowlist (${resp.status}).`);
  const data = await resp.json();
  return parseAllowlist(data, discordId);
}

async function verifyDiscordToken(accessToken) {
  const resp = await fetch('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (resp.status === 401) throw new Error('Discord session expired. Please sign in again.');
  if (!resp.ok) throw new Error(`Discord profile lookup failed (${resp.status}).`);
  const me = await resp.json();
  return {
    id: String(me.id || ''),
    username: String(me.username || ''),
    displayName: String(me.global_name || me.username || ''),
    avatar: me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png` : '',
  };
}

function callbackHtml() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>InfamousGTA6 Editor — Discord Sign-In</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 50% 20%,#240b0e,#080506 70%);color:#f7ece8;font:500 15px/1.5 system-ui,sans-serif;padding:24px}
  .card{max-width:440px;width:100%;background:#140a0c;border:1px solid #ff4522;border-radius:16px;padding:26px;box-shadow:0 18px 50px rgba(0,0,0,.65)}
  h1{margin:0 0 8px;font-size:20px;color:#fff6f2}p{margin:0;color:#d6b8b2}
</style></head><body><div class="card"><h1 id="h">Completing Discord sign-in…</h1><p id="p">Connecting back to InfamousGTA6 Editor.</p></div>
<script>
(async()=>{
  const hash=new URLSearchParams(location.hash.slice(1));
  const qs=new URLSearchParams(location.search);
  const token=hash.get('access_token')||'';
  const state=hash.get('state')||qs.get('state')||'';
  const err=hash.get('error_description')||hash.get('error')||qs.get('error_description')||qs.get('error')||'';
  try{
    const r=await fetch('/finish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,state,error:err})});
    const j=await r.json().catch(()=>({}));
    if(r.ok&&j.ok){
      document.getElementById('h').textContent='Signed in as '+(j.displayName||'Discord user');
      document.getElementById('p').textContent='You can close this browser tab and return to InfamousGTA6 Editor.';
    }else{
      document.getElementById('h').textContent='Sign-in did not complete';
      document.getElementById('p').textContent=j.error||err||'Please try again from InfamousGTA6 Editor.';
    }
  }catch(e){
    document.getElementById('h').textContent='Connection closed';
    document.getElementById('p').textContent='Return to InfamousGTA6 Editor and try again.';
  }
})();
</script></body></html>`;
}

function signIn({ clientId, allowlistUrl } = {}) {
  const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
  if (!cid) {
    return Promise.reject(new Error('Discord Client ID is not configured yet.'));
  }
  return new Promise((resolve, reject) => {
    const expectedState = crypto.randomBytes(32).toString('hex');
    let settled = false;
    let timer = null;
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url || '/', `http://127.0.0.1:${CALLBACK_PORT}`);
      if (req.method === 'GET' && u.pathname === '/callback') {
        const html = callbackHtml();
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }
      if (req.method === 'POST' && u.pathname === '/finish') {
        let body = '';
        req.on('data', (c) => { body += c.toString(); });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body || '{}');
            if (parsed.error || !parsed.token) {
              throw new Error(parsed.error || 'Discord sign-in was cancelled.');
            }
            const gotState = String(parsed.state || '');
            const aBuf = Buffer.from(gotState, 'utf8');
            const bBuf = Buffer.from(expectedState, 'utf8');
            if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
              throw new Error('Discord sign-in state verification failed. Please try again from InfamousGTA6 Editor.');
            }
            const user = await verifyDiscordToken(parsed.token);
            const features = await fetchAllowlistFeatures(allowlistUrl, user.id);
            features.isOwner = isOwnerId(user.id);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, displayName: user.displayName }));
            done(null, { token: parsed.token, user, features });
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: e.message || 'Sign-in failed.' }));
            done(e);
          }
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    function done(err, val) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { srv.close(); } catch {}
      err ? reject(err) : resolve(val);
    }

    srv.on('error', (err) => {
      done(new Error(err.code === 'EADDRINUSE'
        ? `Port ${CALLBACK_PORT} is already in use. Close any other sign-in window and try again.`
        : (err.message || 'Could not start local Discord callback.')));
    });

    srv.listen(CALLBACK_PORT, '127.0.0.1', () => {
      const params = new URLSearchParams({
        client_id: cid,
        response_type: 'token',
        redirect_uri: REDIRECT_URI,
        scope: 'identify',
        state: expectedState,
      });
      shell.openExternal(`https://discord.com/oauth2/authorize?${params.toString()}`);
      timer = setTimeout(() => done(new Error('Discord sign-in timed out after 3 minutes.')), 180000);
    });
  });
}

async function checkAccess({ token, allowlistUrl } = {}) {
  const user = await verifyDiscordToken(token);
  const features = await fetchAllowlistFeatures(allowlistUrl, user.id);
  features.isOwner = isOwnerId(user.id);
  return { user, features };
}

module.exports = {
  REDIRECT_URI,
  DEFAULT_CLIENT_ID,
  DEFAULT_ALLOWLIST_URL,
  OWNER_DISCORD_ID,
  signIn,
  checkAccess,
  gistAdminLoad,
  gistAdminSave,
};
