# InfamousGTA6 Editor — Standalone Demonic proxy server for Companion -> Custom NPC Builder
"""Runs a local Demonic-themed proxy in front of the user's local Custom-Build/server.py (127.0.0.1:8793)
for the Companion's Workspace -> Custom NPC Builder window. Exits cleanly when stdin closes."""
import http.server
import json
import os
import sys
import threading
from pathlib import Path
from urllib.parse import urlsplit

ENGINE = Path(__file__).resolve().parent / 'engine'
sys.path.insert(0, str(ENGINE))

import npcbuilder  # noqa: E402


def _data_dir():
    desktop = getattr(sys, 'frozen', False) or os.environ.get('SAVEGARAGE_DESKTOP') == '1' or os.environ.get('VICECUSTOM_DESKTOP') == '1'
    if not desktop:
        return Path(__file__).resolve().parent / 'data'
    if sys.platform == 'darwin':
        base = Path.home() / 'Library' / 'Application Support'
    elif os.name == 'nt':
        base = Path(os.environ.get('LOCALAPPDATA', str(Path.home())))
    else:
        base = Path(os.environ.get('XDG_DATA_HOME') or (Path.home() / '.local' / 'share'))
    return base / 'InfamousGTA6 Studio'


def _load_cfg():
    p = _data_dir() / 'config.json'
    try:
        if p.is_file():
            d = json.loads(p.read_text('utf-8'))
            if isinstance(d, dict):
                return d
    except Exception:
        pass
    return {}


class ProxyHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        return

    def _send(self, code, ctype, raw, cache='no-store'):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', cache)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        u = urlsplit(self.path)
        sub = u.path[len('/npcbuilder'):] if u.path.startswith('/npcbuilder/') else (u.path or '/')
        code, ctype, raw = npcbuilder.proxy_request(sub, method='GET', query=u.query)
        cc = 'private, max-age=3600' if sub.startswith(('/tex/', '/gen/', '/ex/', '/data/thumbs/')) else 'no-store'
        self._send(code, ctype, raw, cache=cc)

    def do_POST(self):
        u = urlsplit(self.path)
        n = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(n) if n > 0 else b''
        sub = u.path[len('/npcbuilder'):] if u.path.startswith('/npcbuilder/') else (u.path or '/')
        code, ctype, raw = npcbuilder.proxy_request(
            sub, method='POST', body=body,
            content_type=self.headers.get('Content-Type') or 'application/json',
            query=u.query,
        )
        self._send(code, ctype, raw)


def main():
    cfg = _load_cfg()
    try:
        npcbuilder.ensure_running(cfg, timeout=90.0)
    except Exception as e:
        print('NPC_ERROR ' + str(e), flush=True)
        sys.exit(1)

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), ProxyHandler)
    port = srv.server_address[1]
    print('NPC_READY %d' % port, flush=True)

    def watch_stdin():
        try:
            sys.stdin.read()
        except Exception:
            pass
        npcbuilder.stop()
        os._exit(0)

    threading.Thread(target=watch_stdin, daemon=True).start()
    try:
        srv.serve_forever()
    finally:
        npcbuilder.stop()


if __name__ == '__main__':
    main()
