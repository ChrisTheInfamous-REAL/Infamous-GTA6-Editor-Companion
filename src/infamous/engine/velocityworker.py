# InfamousGTA6 Editor — Velocity API Backend Client (https://api.vty.dev)
"""Velocity PS5 pairing-key & save-crypto backend client.

Speaks the Velocity API v1 protocol (verified against InertiaUX/velocity-desktop & live https://api.vty.dev):
  * GET  /v1/health                       -> {"ok": true, "version": "...", "queue": {...}}
  * POST /v1/jobs                         -> {"job_id": "...", "read_token": "..."}
      - pairing-keys: {"platform": "ps5", "operation": "pairing-keys",
                       "client_value": "<32hex>", "server_value": "<32hex>", "address": "<ip>"}
      - save crypto:  {"platform": "ps5", "operation": "decrypt"|"encrypt"|"resign",
                       "inputs": [{"id": "save", "artifact_id": "pending"}], "options": {...}}
  * POST /v1/artifacts                    -> upload raw save bytes (Bearer read_token, X-Velocity-Job, X-Velocity-Name)
  * GET  /v1/jobs/{job_id}/result         -> poll state ("queued"|"claimed"|"completed"|"failed"|"cancelled")
  * GET  /v1/jobs/{job_id}/outputs/{name} -> download output artifact ("save-image" or "save-tree")
  * POST /v1/jobs/{job_id}/cancel         -> cancel an in-flight job

Duck-types localworker.LocalWorker / garlic.Garlic so backends.py's ChainKeys & ChainCrypto can use Velocity
as Primary or Failback seamlessly alongside GarlicSaves, Local PS5 Worker, and Secondary Backup.
"""
import json
import os
import re
import shutil
import tempfile
import time
import urllib.error
import urllib.request
import uuid
import zipfile

import garlic
import localworker

DEFAULT_URL = 'https://api.vty.dev'
PASSCODE = 'Infamous Velocity'
VALUE_RE = re.compile(r'^[0-9a-fA-F]{32}$')
HEX16_RE = re.compile(r'^[0-9a-fA-F]{16}$')
KEY_TIMEOUT = 60.0
JOB_TIMEOUT = 300.0
POLL_KEY_STEP = 0.25
POLL_JOB_STEP = 1.0
UA = 'InfamousGTA6-Editor/VelocityClient'


class VelocityError(garlic.GarlicError):
    pass


def _req(url, *, method='GET', data=None, headers=None, timeout=30.0):
    hdrs = {'User-Agent': UA}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        body = b''
        try:
            body = e.read()
        except Exception:
            pass
        return e.code, body
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise garlic.NetworkError('Velocity API unreachable: %s' % e) from e


def _json_req(url, *, method='GET', body=None, headers=None, timeout=30.0):
    hdrs = dict(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        hdrs['Content-Type'] = 'application/json'
    code, raw = _req(url, method=method, data=data, headers=hdrs, timeout=timeout)
    try:
        parsed = json.loads(raw.decode('utf-8', 'replace')) if raw else {}
    except Exception:
        parsed = {}
    return code, parsed, raw


def _err_msg(parsed, code):
    if isinstance(parsed, dict):
        err = parsed.get('error')
        if isinstance(err, dict) and err.get('message'):
            return str(err['message'])
        if isinstance(err, str) and err:
            return err
        if parsed.get('message'):
            return str(parsed['message'])
    return 'HTTP %d' % code


def _safe_name(name):
    cleaned = ''.join(c for c in (name or '') if c.isalnum() or c in '.-_')
    return cleaned[:96] or 'save.bin'


class VelocityWorker:
    """Velocity API client duck-typing localworker.LocalWorker & garlic.Garlic."""

    SERVICE = 'Velocity'

    def __init__(self, url=DEFAULT_URL, *, keys=None, key_timeout=KEY_TIMEOUT, job_timeout=JOB_TIMEOUT,
                 ps5_address='192.168.1.50'):
        self.url = (url or DEFAULT_URL).strip().rstrip('/')
        self.keys = keys
        self.key_timeout = float(key_timeout)
        self.job_timeout = float(job_timeout)
        self.ps5_address = ps5_address or '192.168.1.50'

    def check(self, timeout=8.0):
        """Probe GET /v1/health -> {'ok': bool, 'version': str, 'queue': dict, 'error': str|None}."""
        try:
            code, data, _ = _json_req(self.url + '/v1/health', timeout=timeout)
        except garlic.GarlicError as e:
            return {'ok': False, 'error': str(e)}
        if code != 200 or not isinstance(data, dict) or not data.get('ok'):
            return {'ok': False, 'error': _err_msg(data, code)}
        return {
            'ok': True,
            'version': str(data.get('version') or ''),
            'accounts': bool(data.get('accounts', False)),
            'queue': data.get('queue') or {},
            'error': None,
        }

    def reachable(self):
        return bool(self.check(timeout=5.0).get('ok'))

    def _cancel(self, job_id, token):
        try:
            _json_req(
                '%s/v1/jobs/%s/cancel' % (self.url, job_id),
                method='POST',
                headers={'Authorization': 'Bearer ' + token},
                timeout=8.0,
            )
        except Exception:
            pass

    def derive(self, client_hex, server_hex, timeout=None, on_request=None, on_status=None, wanted=None, on_progress=None):
        """Derive 40-byte PS5 Data Transfer session keys via Velocity POST /v1/jobs (operation='pairing-keys')."""
        if not all(isinstance(v, str) and VALUE_RE.fullmatch(v) for v in (client_hex, server_hex)):
            raise VelocityError('derive failed: client and server values must be 16-byte hex strings')
        if wanted is not None and not wanted():
            raise VelocityError('derive cancelled')

        def tell(status):
            if on_status:
                try:
                    on_status(0, status, None)
                except Exception:
                    pass

        if on_request:
            try:
                on_request()
            except Exception:
                pass

        wait = float(timeout if timeout is not None else self.key_timeout)
        deadline = time.monotonic() + wait
        code, sub, _ = _json_req(
            self.url + '/v1/jobs',
            method='POST',
            body={
                'platform': 'ps5',
                'operation': 'pairing-keys',
                'client_value': client_hex.lower(),
                'server_value': server_hex.lower(),
                'address': self.ps5_address,
            },
            timeout=min(12.0, wait),
        )
        if code == 429:
            raise garlic.RateLimited('Velocity API rate limited (%s)' % _err_msg(sub, code))
        if code >= 500:
            raise garlic.Unavailable('Velocity API unavailable (%s)' % _err_msg(sub, code))
        if code < 200 or code >= 300 or not sub.get('job_id') or not sub.get('read_token'):
            raise VelocityError('Velocity pairing-keys rejected: %s' % _err_msg(sub, code))

        job_id, token = str(sub['job_id']), str(sub['read_token'])
        tell('running')
        while True:
            if wanted is not None and not wanted():
                self._cancel(job_id, token)
                raise VelocityError('derive cancelled')
            if time.monotonic() >= deadline:
                self._cancel(job_id, token)
                tell('failed')
                raise garlic.JobTimedOut('Velocity pairing-keys timed out after %gs' % wait)
            pcode, pdata, _ = _json_req(
                '%s/v1/jobs/%s/result' % (self.url, job_id),
                headers={'Authorization': 'Bearer ' + token},
                timeout=10.0,
            )
            if pcode >= 500:
                time.sleep(POLL_KEY_STEP)
                continue
            if pcode < 200 or pcode >= 300:
                tell('failed')
                raise VelocityError('Velocity pairing-keys poll failed: %s' % _err_msg(pdata, pcode))
            state = str(pdata.get('state') or '')
            if state == 'completed':
                khex = ((pdata.get('result') or {}).get('keys') or '').strip()
                try:
                    raw_keys = bytes.fromhex(khex)
                except ValueError as e:
                    tell('failed')
                    raise garlic.BadResult('Velocity returned invalid key hex') from e
                if len(raw_keys) != 40:
                    tell('failed')
                    raise garlic.BadResult('Velocity returned %d key bytes (expected 40)' % len(raw_keys))
                tell('done')
                return raw_keys
            if state in ('failed', 'cancelled'):
                tell('failed')
                raise garlic.JobFailed('Velocity pairing-keys %s: %s' % (state, _err_msg(pdata.get('result') or pdata, pcode)))
            time.sleep(POLL_KEY_STEP)

    def _run_save_job(self, operation, file_path, out_path, *, options=None, output_names=('save-image', 'save-tree'),
                      on_status=None, stop=None):
        """Submit a save job (decrypt/encrypt/resign), upload artifact, poll result, download output."""
        body = {
            'platform': 'ps5',
            'operation': operation,
            'inputs': [{'id': 'save', 'artifact_id': 'pending'}],
        }
        if options:
            body['options'] = dict(options)

        code, sub, _ = _json_req(self.url + '/v1/jobs', method='POST', body=body, timeout=30.0)
        if code == 429:
            raise garlic.RateLimited('Velocity API rate limited (%s)' % _err_msg(sub, code))
        if code >= 500:
            raise garlic.Unavailable('Velocity API unavailable (%s)' % _err_msg(sub, code))
        if code < 200 or code >= 300 or not sub.get('job_id') or not sub.get('read_token'):
            raise VelocityError('Velocity %s rejected: %s' % (operation, _err_msg(sub, code)))

        job_id, token = str(sub['job_id']), str(sub['read_token'])
        with open(file_path, 'rb') as f:
            payload = f.read()

        if stop is not None and stop.is_set():
            self._cancel(job_id, token)
            raise garlic.Cancelled()

        ucode, uraw = _req(
            self.url + '/v1/artifacts',
            method='POST',
            data=payload,
            headers={
                'Authorization': 'Bearer ' + token,
                'X-Velocity-Job': job_id,
                'X-Velocity-Name': _safe_name(os.path.basename(file_path)),
                'Content-Type': 'application/octet-stream',
            },
            timeout=120.0,
        )
        if ucode < 200 or ucode >= 300:
            self._cancel(job_id, token)
            try:
                uparsed = json.loads(uraw.decode('utf-8', 'replace'))
            except Exception:
                uparsed = {}
            raise VelocityError('Velocity artifact upload failed (%s)' % _err_msg(uparsed, ucode))

        deadline = time.monotonic() + self.job_timeout
        result = None
        while True:
            if stop is not None and stop.is_set():
                self._cancel(job_id, token)
                raise garlic.Cancelled()
            if time.monotonic() >= deadline:
                self._cancel(job_id, token)
                raise garlic.JobTimedOut('Velocity %s timed out after %gs' % (operation, self.job_timeout))
            pcode, pdata, _ = _json_req(
                '%s/v1/jobs/%s/result' % (self.url, job_id),
                headers={'Authorization': 'Bearer ' + token},
                timeout=30.0,
            )
            if pcode >= 500:
                time.sleep(POLL_JOB_STEP)
                continue
            if pcode < 200 or pcode >= 300:
                raise VelocityError('Velocity %s poll failed: %s' % (operation, _err_msg(pdata, pcode)))
            state = str(pdata.get('state') or '')
            if on_status:
                try:
                    on_status(state)
                except Exception:
                    pass
            if state == 'completed':
                result = pdata.get('result') if isinstance(pdata.get('result'), dict) else pdata
                break
            if state in ('failed', 'cancelled'):
                raise garlic.JobFailed('Velocity %s %s: %s' % (operation, state, _err_msg(pdata.get('result') or pdata, pcode)))
            time.sleep(POLL_JOB_STEP)

        outputs = result.get('outputs') if isinstance(result, dict) else None
        avail = {o.get('id') for o in (outputs or []) if isinstance(o, dict) and o.get('id')}
        chosen = next((n for n in output_names if n in avail), None)
        if not chosen:
            raise garlic.BadResult('Velocity %s finished with no expected output artifact' % operation)

        dcode, data = _req(
            '%s/v1/jobs/%s/outputs/%s' % (self.url, job_id, chosen),
            headers={'Authorization': 'Bearer ' + token},
            timeout=120.0,
        )
        if dcode < 200 or dcode >= 300 or not data:
            raise garlic.BadResult('Velocity output download failed (HTTP %d)' % dcode)
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        with open(out_path, 'wb') as f:
            f.write(data)
        return out_path

    def decrypt(self, image_path, out_dir, on_status=None, *, stop=None, **kw):
        """Decrypt an encrypted PS5 save image into out_dir and decode native ASAV -> editable JSAV."""
        os.makedirs(out_dir, exist_ok=True)
        base = os.path.join(out_dir, '.%s.vel-%s' % (os.path.basename(image_path), uuid.uuid4().hex))
        result_zip, staged = base + '.zip', base + '.d'
        try:
            self._run_save_job(
                'decrypt', image_path, result_zip,
                output_names=('save-tree', 'save-image'),
                on_status=on_status, stop=stop,
            )
            top = localworker._extract(result_zip, out_dir, staged)
            return localworker._decode_dir(top, self.keys) if self.keys is not None else top
        finally:
            localworker._remove(result_zip, staged)

    def _encode_pack(self, workspace_zip, dest):
        with tempfile.TemporaryDirectory() as tmp:
            with zipfile.ZipFile(workspace_zip) as z:
                for i in z.infolist():
                    n = i.filename.replace('\\', '/')
                    if n.startswith('/') or '..' in n.split('/') or ':' in n:
                        raise VelocityError('unsafe workspace archive')
                z.extractall(tmp)
            if self.keys is not None:
                for d in sorted(os.listdir(tmp)):
                    dp = os.path.join(tmp, d)
                    if os.path.isdir(dp):
                        localworker._encode_dir(dp, self.keys)
            with zipfile.ZipFile(dest, 'x', zipfile.ZIP_STORED, allowZip64=False) as zout:
                for root, ds, fs in os.walk(tmp):
                    ds.sort()
                    for f in sorted(fs):
                        fp = os.path.join(root, f)
                        zout.write(fp, os.path.relpath(fp, tmp).replace(os.sep, '/'))

    def encrypt(self, workspace_zip, account_id_hex, out_path, on_status=None, *, stop=None, **kw):
        """Re-encode JSAV -> ASAV and encrypt workspace ZIP via Velocity API for account_id_hex."""
        acc = (account_id_hex or '').strip().lower()
        if not HEX16_RE.fullmatch(acc):
            raise VelocityError('Velocity encrypt requires a 16-hex account ID')
        tmp_zip = os.path.join(tempfile.gettempdir(), 'vel-enc-%s.zip' % uuid.uuid4().hex)
        try:
            self._encode_pack(workspace_zip, tmp_zip)
            return self._run_save_job(
                'encrypt', tmp_zip, out_path,
                options={'account_id': acc},
                output_names=('save-image',),
                on_status=on_status, stop=stop,
            )
        finally:
            localworker._remove(tmp_zip)

    def resign(self, image_path, account_id_hex, out_path, on_status=None, *, stop=None, **kw):
        """Resign an encrypted PS5 save image to account_id_hex via Velocity API."""
        acc = (account_id_hex or '').strip().lower()
        if not HEX16_RE.fullmatch(acc):
            raise VelocityError('Velocity resign requires a 16-hex account ID')
        return self._run_save_job(
            'resign', image_path, out_path,
            options={'account_id': acc, 'output_image': 'true'},
            output_names=('save-image',),
            on_status=on_status, stop=stop,
        )
