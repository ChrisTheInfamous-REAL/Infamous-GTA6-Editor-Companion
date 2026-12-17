# InfamousGTA6 Editor — Local Infamous's Custom NPC Builder bridge & Demonic theme proxy
"""Connects Studio to the user's local Custom NPC Builder folder (kept strictly local on the user's PC).

- Unlocked only via the Settings passcode ("InfamousNPC") stored in config.json under "infamousFeatures".
- Auto-detects the local Custom NPC Builder folder inside the application's install directory (or a custom path).
- Launches Custom-Build/server.py on 127.0.0.1:8793 with hidden console window (no batch window).
- Proxies /npcbuilder/* through Studio's localhost server, re-branding XENO -> Infamous's Custom NPC Builder,
  applying the Demonic obsidian/hellfire crimson & ember theme, adding a Back button, and syncing the active
  Studio save directly into /api/load and back out of /api/save.
"""
import atexit
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

SETTING = 'infamousFeatures'
PASSCODE = 'InfamousNPC'
PORT = int(os.environ.get('INFAMOUS_NPC_PORT') or 8793)
NOWIN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)

_LOCK = threading.Lock()
_PROC = None
_PROC_ROOT = None
_PROC_LOG = None

DEMONIC_CSS = r"""
<style id="infamous-demonic-npc-theme">
:root {
  --night: #080506 !important;
  --deep: #11090b !important;
  --panel: #170c0e !important;
  --raised: #241215 !important;
  --line: #4d1d22 !important;
  --magenta: #ff3b1f !important;
  --violet: #b91c22 !important;
  --sun: #ff7a33 !important;
  --cyan: #ff9c59 !important;
  --gold: #ffb84d !important;
  --ink: #f7ece8 !important;
  --mute: #b8948e !important;
}
body {
  background: radial-gradient(circle at 50% 18%, #220b0d 0%, #080506 68%) !important;
  color: #f7ece8 !important;
}
header {
  background: linear-gradient(180deg, #1a0a0d 0%, #0b0607 100%) !important;
  border-bottom: 1px solid #5a1e24 !important;
  box-shadow: 0 2px 18px rgba(255, 59, 31, 0.14) !important;
}
h1 {
  letter-spacing: 0.02em;
}
h1 span {
  background: linear-gradient(95deg, #ffb84d 0%, #ff4522 52%, #d91c29 100%) !important;
  -webkit-background-clip: text !important;
  background-clip: text !important;
  color: transparent !important;
  text-shadow: 0 0 18px rgba(255, 59, 31, 0.35);
}
button, .button {
  background: #211013 !important;
  border-color: #4d1d22 !important;
  color: #f7ece8 !important;
}
button:hover, .button:hover {
  border-color: #ff4522 !important;
  background: #2e1418 !important;
}
.primary {
  background: linear-gradient(135deg, #ff4522, #c81924) !important;
  border-color: #ff6b3d !important;
  color: #fff6f2 !important;
  box-shadow: 0 0 14px rgba(255, 59, 31, 0.32) !important;
}
.primary:hover {
  background: linear-gradient(135deg, #ff5d38, #df202c) !important;
  border-color: #ff9c59 !important;
}
.cyan {
  border-color: #ff7a33 !important;
  color: #ffb84d !important;
}
.seg button[aria-pressed=true],
.chips button[aria-pressed=true],
#nonstop[aria-pressed=true],
#spin[aria-pressed=true] {
  background: linear-gradient(135deg, #b91c22, #7a1118) !important;
  border-color: #ff4522 !important;
  color: #fff5f0 !important;
}
#slots {
  background: #10080a !important;
  border-right-color: #4d1d22 !important;
}
#slots h2 {
  color: #ff7a33 !important;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
#slots button[aria-current=true] {
  background: #261216 !important;
  border-left-color: #ff3b1f !important;
}
#slots .ico, .tile .art {
  background: radial-gradient(circle at 50% 38%, #4b191d, #15090b 78%) !important;
}
#slots .dot::after {
  background: #ff3b1f !important;
  box-shadow: 0 0 8px #ff3b1f !important;
}
#shelf {
  background: #140a0c !important;
  border-right-color: #4d1d22 !important;
}
.tile {
  background: #0b0607 !important;
  border-color: #3e171b !important;
}
.tile:hover {
  border-color: #ff4522 !important;
  box-shadow: 0 0 12px rgba(255, 59, 31, 0.2) !important;
}
#stage {
  background: radial-gradient(circle at 50% 56%, rgba(190, 28, 34, 0.26) 0%, rgba(45, 11, 14, 0.45) 42%, #070405 78%) !important;
}
#inf-npc-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: linear-gradient(135deg, #2b1115, #18090c) !important;
  border: 1px solid #ff4522 !important;
  color: #ffd7c4 !important;
  font-weight: 600 !important;
  padding: 6px 12px !important;
  margin-right: 4px;
}
#inf-npc-back-btn:hover {
  background: linear-gradient(135deg, #42171d, #240c10) !important;
  color: #ffffff !important;
}
#inf-npc-toast {
  position: fixed;
  bottom: 18px;
  right: 18px;
  z-index: 99999;
  background: linear-gradient(135deg, #260d10, #120608);
  border: 1px solid #ff4522;
  color: #fff2ec;
  padding: 10px 16px;
  border-radius: 10px;
  box-shadow: 0 8px 28px rgba(0,0,0,0.65), 0 0 16px rgba(255, 59, 31, 0.28);
  font: 600 13px/1.4 var(--text);
  max-width: 420px;
}
</style>
"""

BRIDGE_JS = r"""
<script id="infamous-studio-bridge">
(function() {
  const params = new URLSearchParams(window.location.search);
  const slotFile = params.get('slot') || '';
  const origFetch = window.fetch.bind(window);
  const origCreateObjectURL = URL.createObjectURL.bind(URL);

  // Prevent Chromium/Electron from appending .txt to extensionless SARC0000 Blob downloads
  URL.createObjectURL = function(obj) {
    if (obj instanceof Blob && !obj.type) {
      obj = new Blob([obj], { type: 'application/octet-stream' });
    }
    return origCreateObjectURL(obj);
  };

  function showToast(msg, isErr) {
    let el = document.getElementById('inf-npc-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'inf-npc-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.borderColor = isErr ? '#ff2a55' : '#ff5a2b';
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 5200);
  }

  // Rewrite root-relative /api/, /web/, /data/, /gen/, /ex/, /tex/ fetches through /npcbuilder/
  // and intercept /api/save so edited JSAV bytes are written straight back to Studio's active save!
  window.fetch = async function(input, init) {
    let url = typeof input === 'string' ? input : (input && input.url) || '';
    let isSaveCall = false;
    if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('/npcbuilder/') && !url.startsWith('/api/npcbuilder/')) {
      if (url === '/api/save') isSaveCall = true;
      url = '/npcbuilder' + url;
      input = typeof input === 'string' ? url : new Request(url, input);
    } else if (typeof url === 'string' && url === '/npcbuilder/api/save') {
      isSaveCall = true;
    }

    const resp = await origFetch(input, init);
    if (isSaveCall && resp.ok && slotFile) {
      try {
        const clone = resp.clone();
        const data = await clone.json();
        const files = data && data.files;
        if (files && typeof files === 'object') {
          const pickedName = files[slotFile] ? slotFile : Object.keys(files)[0];
          const b64 = pickedName ? files[pickedName] : '';
          if (b64) {
            const applyRes = await origFetch('/api/npcbuilder/apply-save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ file: slotFile, data: b64 }),
            });
            const applyJson = await applyRes.json().catch(() => ({}));
            if (applyRes.ok && applyJson.ok) {
              showToast('Saved directly to your active InfamousGTA6 Editor save (' + slotFile + ') — no download needed!');
              try { window.parent.postMessage({ type: 'infamous-npc-saved', file: slotFile }, '*'); } catch {}
              // Replace the old folder/download result box with a clean direct-save confirmation
              setTimeout(() => {
                const resEl = document.getElementById('result');
                if (resEl) {
                  resEl.innerHTML =
                    '<div class="done" style="border:1px solid #ff4522;background:rgba(38,13,16,0.9);border-radius:10px;padding:14px;">' +
                    '<strong style="color:#ffb84d;display:block;margin-bottom:6px;">\u2713 Saved directly to your active save (' + slotFile + ')!</strong>' +
                    '<p style="margin:0 0 12px;color:#e7d4cf;font-size:13px;">Your custom NPC changes are now live in InfamousGTA6 Editor — no separate file download needed. You can keep editing or return to Edit your save.</p>' +
                    '<button type="button" id="inf-npc-return-after-save" class="primary" style="padding:8px 16px;font-weight:600;cursor:pointer;">\u2190 Return to Edit your save</button>' +
                    '</div>';
                  const retBtn = document.getElementById('inf-npc-return-after-save');
                  if (retBtn) {
                    retBtn.onclick = () => {
                      try { window.parent.postMessage({ type: 'infamous-npc-back' }, '*'); } catch {}
                    };
                  }
                }
              }, 80);
            } else {
              showToast('Builder saved locally, but Studio sync failed: ' + (applyJson.detail || applyJson.error || applyRes.status), true);
            }
          }
        }
      } catch (e) {
        showToast('Could not sync edited save back to Studio: ' + (e && e.message || e), true);
      }
    }
    return resp;
  };

  window.addEventListener('DOMContentLoaded', () => {
    const hdr = document.querySelector('header');
    if (hdr && slotFile && !document.getElementById('inf-npc-back-btn')) {
      const btn = document.createElement('button');
      btn.id = 'inf-npc-back-btn';
      btn.type = 'button';
      btn.textContent = '\u2190 Back to Edit your save';
      btn.onclick = () => {
        try { window.parent.postMessage({ type: 'infamous-npc-back' }, '*'); } catch {}
      };
      hdr.insertBefore(btn, hdr.firstChild);
    }
    const makeBtn = document.getElementById('make');
    if (makeBtn && slotFile) {
      makeBtn.textContent = 'Save to current save';
      makeBtn.title = 'Save this custom NPC build directly into your currently open InfamousGTA6 Editor save (no download needed)';
    }
    const saveBoxH2 = document.querySelector('#savebox .boxhead h2');
    if (saveBoxH2 && slotFile) saveBoxH2.textContent = 'Save to current save';
    const writeBtn = document.getElementById('write');
    if (writeBtn && slotFile) writeBtn.textContent = 'Save to current save';
    // Auto-load the active Studio save into the builder's file input if a save is open
    if (slotFile) {
      setTimeout(async () => {
        try {
          const r = await origFetch('/api/npcbuilder/current-save?file=' + encodeURIComponent(slotFile));
          if (!r.ok) return;
          const j = await r.json();
          if (!j || !j.ok || !j.data) return;
          const binStr = atob(j.data);
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
          const f = new File([bytes], j.name || slotFile, { type: 'application/octet-stream' });
          const dt = new DataTransfer();
          dt.items.add(f);
          // Trigger the builder's drag-and-drop save loader cleanly
          const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
          document.body.dispatchEvent(ev);
          showToast('Loaded your active save (' + (j.name || slotFile) + ') into Infamous\'s Custom NPC Builder.');
        } catch {}
      }, 900);
    }
  });
})();
</script>
"""


def read_config(cfg):
    cfg = cfg if isinstance(cfg, dict) else {}
    raw = cfg.get(SETTING) if isinstance(cfg.get(SETTING), dict) else {}
    return {
        'npcBuilderUnlocked': bool(raw.get('npcBuilderUnlocked', False)),
        'npcBuilderPath': str(raw.get('npcBuilderPath') or '').strip(),
    }


def _candidate_roots(custom_path=''):
    out = []
    if custom_path:
        out.append(Path(custom_path))
    env_inst = os.environ.get('INFAMOUS_INSTALL_DIR') or ''
    if env_inst:
        p = Path(env_inst)
        out.extend([
            p / 'Custom NPC Builder',
            p / 'Custom-Build',
            p.parent / 'Custom NPC Builder',
            p.parent / 'Custom-Build',
        ])
    # Also check relative to the running Studio folder (portable / dev)
    here = Path(__file__).resolve().parent.parent.parent
    out.extend([
        here / 'Custom NPC Builder',
        here.parent / 'Custom NPC Builder',
        here.parent / 'Custom-Build',
    ])
    if os.name == 'nt':
        local = Path(os.environ.get('LOCALAPPDATA', str(Path.home())))
        out.extend([
            local / 'Programs' / 'InfamousGTA6 Editor' / 'Custom NPC Builder',
            local / 'Programs' / 'InfamousGTA6 Editor' / 'Custom-Build',
        ])
    seen, uniq = set(), []
    for p in out:
        try:
            rp = str(p.resolve())
        except OSError:
            rp = str(p)
        if rp not in seen:
            seen.add(rp)
            uniq.append(p)
    return uniq


def _validate_root(p):
    """Return (builder_root, custom_build_dir) if p is a valid Custom NPC Builder folder, else (None, None)."""
    if not p or not p.is_dir():
        return None, None
    if (p / 'Custom-Build' / 'server.py').is_file():
        return p, p / 'Custom-Build'
    if (p / 'server.py').is_file() and (p / 'web' / 'index.html').is_file():
        return p.parent, p
    return None, None


def locate(cfg):
    fcfg = read_config(cfg)
    for cand in _candidate_roots(fcfg['npcBuilderPath']):
        root, cb = _validate_root(cand)
        if root is not None:
            has_game = (root / 'gta6-extract' / 'sixng_out' / 'clothes2').is_dir()
            return {
                'found': True,
                'root': str(root),
                'customBuild': str(cb),
                'hasGameExtract': has_game,
                'ready': bool(has_game),
            }
    return {'found': False, 'root': '', 'customBuild': '', 'hasGameExtract': False, 'ready': False}


def _port_open(port=PORT):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=0.35):
            return True
    except OSError:
        return False


def public_state(cfg):
    fcfg = read_config(cfg)
    loc = locate(cfg)
    return {
        'npcBuilderUnlocked': fcfg['npcBuilderUnlocked'],
        'npcBuilderPath': fcfg['npcBuilderPath'],
        'found': loc['found'],
        'ready': loc['ready'],
        'running': _port_open(PORT),
        'detectedRoot': loc['root'],
        'hasGameExtract': loc['hasGameExtract'],
    }


def merge_settings(cur, patch):
    if not isinstance(patch, dict):
        raise ValueError('infamousFeatures must be an object')
    out = dict(cur)
    if 'passcode' in patch:
        code = str(patch.get('passcode') or '').strip()
        if code != PASSCODE:
            raise ValueError('Invalid passcode.')
        out['npcBuilderUnlocked'] = True
    if patch.get('lock') is True:
        out['npcBuilderUnlocked'] = False
    if 'npcBuilderPath' in patch:
        p = str(patch.get('npcBuilderPath') or '').strip()
        if p:
            root, _ = _validate_root(Path(p))
            if root is None:
                raise ValueError('That folder does not contain Custom-Build/server.py.')
            out['npcBuilderPath'] = str(root)
        else:
            out['npcBuilderPath'] = ''
    return out


def stop():
    global _PROC, _PROC_ROOT, _PROC_LOG
    with _LOCK:
        if _PROC is not None:
            try:
                _PROC.terminate()
                _PROC.wait(timeout=3)
            except Exception:
                try:
                    _PROC.kill()
                except Exception:
                    pass
            _PROC = None
            _PROC_ROOT = None
        if _PROC_LOG is not None:
            try:
                _PROC_LOG.close()
            except Exception:
                pass
            _PROC_LOG = None


atexit.register(stop)


def _tail_log(log_path):
    try:
        txt = Path(log_path).read_text('utf-8', 'replace').strip()
        if not txt:
            return ''
        lines = [l.strip() for l in txt.splitlines() if l.strip()]
        return ' | '.join(lines[-4:])[:360]
    except Exception:
        return ''


def ensure_running(cfg, timeout=90.0):
    """Ensure local Custom-Build/server.py is running on 127.0.0.1:PORT."""
    global _PROC, _PROC_ROOT, _PROC_LOG
    fcfg = read_config(cfg)
    if not fcfg['npcBuilderUnlocked']:
        raise RuntimeError('Unlock Infamous Features in Settings with the passcode first.')
    if _port_open(PORT):
        return {'ok': True, 'port': PORT, 'alreadyRunning': True}

    loc = locate(cfg)
    if not loc['found']:
        raise RuntimeError(
            'Custom NPC Builder folder not found. Move your "Custom NPC Builder" folder into the '
            'InfamousGTA6 Editor install directory or select it in Settings -> Unlock Infamous Features.'
        )
    if not loc['hasGameExtract']:
        raise RuntimeError(
            'Found Custom-Build at %s, but gta6-extract/sixng_out/clothes2 is missing next to it.' % loc['root']
        )

    root = Path(loc['root'])
    cb = Path(loc['customBuild'])
    py_exe = root / 'runtime' / 'python' / ('python.exe' if os.name == 'nt' else 'python3')
    if not py_exe.is_file():
        py_exe = Path(sys.executable)

    env = {
        k: v for k, v in os.environ.items()
        if not k.upper().startswith(('ELECTRON_', 'CHROME_', 'NODE_', 'PYTHON', 'SAVEGARAGE_', 'INFAMOUS_'))
    }
    env['CUSTOM_BUILD_PORT'] = str(PORT)
    env['PYTHONUTF8'] = '1'
    env['PYTHONDONTWRITEBYTECODE'] = '1'
    node_dir = root / 'runtime' / 'node'
    if node_dir.is_dir():
        env['PATH'] = str(node_dir) + os.pathsep + env.get('PATH', '')

    log_path = cb / 'infamous-npc-server.log'
    flags = NOWIN | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0)
    with _LOCK:
        if not _port_open(PORT):
            if _PROC is not None and _PROC.poll() is not None:
                _PROC = None
            if _PROC is None:
                try:
                    if _PROC_LOG is not None:
                        _PROC_LOG.close()
                except Exception:
                    pass
                _PROC_LOG = open(log_path, 'w', encoding='utf-8', errors='replace')
                _PROC = subprocess.Popen(
                    [str(py_exe), '-u', '-E', '-s', '-B', '-X', 'utf8', 'server.py'],
                    cwd=str(cb),
                    env=env,
                    stdin=subprocess.DEVNULL,
                    stdout=_PROC_LOG,
                    stderr=subprocess.STDOUT,
                    creationflags=flags,
                )
                _PROC_ROOT = str(root)

    deadline = time.monotonic() + float(timeout)
    while time.monotonic() < deadline:
        if _port_open(PORT):
            return {'ok': True, 'port': PORT, 'root': str(root)}
        if _PROC is not None and _PROC.poll() is not None:
            detail = _tail_log(log_path)
            raise RuntimeError(
                'Local Custom NPC Builder server exited (code %s)%s'
                % (_PROC.returncode, (': ' + detail) if detail else '.')
            )
        time.sleep(0.25)
    detail = _tail_log(log_path)
    raise RuntimeError(
        'Local Custom NPC Builder server did not open port %d within %ds%s'
        % (PORT, int(timeout), ('. Last output: ' + detail) if detail else '.')
    )


def _rewrite_html(raw_bytes):
    html = raw_bytes.decode('utf-8', 'replace')
    html = html.replace('<title>XENO Custom Build</title>', "<title>Infamous's Custom NPC Builder</title>")
    html = html.replace('<h1><span>XENO</span> Custom Build</h1>', "<h1><span>INFAMOUS'S</span> Custom NPC Builder</h1>")
    html = html.replace('XENO Custom Build', "Infamous's Custom NPC Builder")
    # Prefix static asset links cleanly so they load through /npcbuilder/
    html = html.replace('href="/web/', 'href="/npcbuilder/web/')
    html = html.replace('src="/web/', 'src="/npcbuilder/web/')
    html = html.replace('"/web/vendor/', '"/npcbuilder/web/vendor/')
    if '</head>' in html:
        html = html.replace('</head>', DEMONIC_CSS + BRIDGE_JS + '\n</head>', 1)
    else:
        html = DEMONIC_CSS + BRIDGE_JS + html
    return html.encode('utf-8')


def proxy_request(subpath, *, method='GET', body=None, content_type=None, query=''):
    """Forward a request to 127.0.0.1:PORT and return (status, ctype, raw_bytes)."""
    rel = subpath if subpath.startswith('/') else '/' + subpath
    target = 'http://127.0.0.1:%d%s%s' % (PORT, rel, ('?' + query) if query else '')
    hdrs = {'Host': '127.0.0.1:%d' % PORT, 'X-Builder': '1'}
    if content_type:
        hdrs['Content-Type'] = content_type
    req = urllib.request.Request(target, data=body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120.0) as resp:
            raw = resp.read()
            ctype = resp.headers.get('Content-Type') or 'application/octet-stream'
            if rel in ('/', '/web/index.html') or ctype.startswith('text/html'):
                raw = _rewrite_html(raw)
                ctype = 'text/html; charset=utf-8'
            return resp.status, ctype, raw
    except urllib.error.HTTPError as e:
        raw = e.read() if hasattr(e, 'read') else b''
        ctype = (e.headers.get('Content-Type') if e.headers else None) or 'application/json'
        return e.code, ctype, raw
    except (urllib.error.URLError, OSError) as e:
        return 502, 'application/json', ('{"error":"Local Custom NPC Builder is not reachable: %s"}' % str(e)).encode('utf-8')
