"""Windows DPAPI secret encryption at rest for Studio config.json.

Encrypts stored GarlicSaves worker keys and backup provider API keys with Windows
DPAPI (CryptProtectData, current-user scope) so keys are never stored in plain
text in config.json on Windows. Existing plain-text keys are automatically
migrated on load and re-saved encrypted.
"""
import base64
import copy
import os
import sys

PREFIX = 'dpapi:'


def _win_crypt(data: bytes, protect: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class DATA_BLOB(ctypes.Structure):
        _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_char))]

    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    buf = ctypes.create_string_buffer(data, len(data))
    in_blob = DATA_BLOB(len(data), buf)
    out_blob = DATA_BLOB()
    # CRYPTPROTECT_UI_FORBIDDEN = 0x01
    if protect:
        ok = crypt32.CryptProtectData(
            ctypes.byref(in_blob), 'InfamousGTA6-Config', None, None, None, 0x01, ctypes.byref(out_blob)
        )
    else:
        ok = crypt32.CryptUnprotectData(
            ctypes.byref(in_blob), None, None, None, None, 0x01, ctypes.byref(out_blob)
        )
    if not ok:
        raise OSError('Windows DPAPI operation failed')
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


def can_encrypt() -> bool:
    return os.name == 'nt' and sys.platform == 'win32'


def encrypt_secret(val: str) -> str:
    if not isinstance(val, str) or not val:
        return ''
    if val.startswith(PREFIX):
        return val
    if not can_encrypt():
        return val
    raw = _win_crypt(val.encode('utf-8'), protect=True)
    return PREFIX + base64.b64encode(raw).decode('ascii')


def decrypt_secret(val: str) -> str:
    if not isinstance(val, str) or not val:
        return ''
    if not val.startswith(PREFIX):
        return val
    if not can_encrypt():
        return ''
    try:
        raw = base64.b64decode(val[len(PREFIX):].encode('ascii'))
        return _win_crypt(raw, protect=False).decode('utf-8')
    except Exception:
        return ''


def _iter_secret_slots(cfg: dict):
    """Yield (parent_dict, key_name) for every stored API/worker key in config.json."""
    if not isinstance(cfg, dict):
        return
    gs = cfg.get('garlicSaves')
    if isinstance(gs, dict) and isinstance(gs.get('workerKey'), str):
        yield gs, 'workerKey'
    creds = cfg.get('garlicCredentials')
    if isinstance(creds, dict):
        for tier in ('oauth', 'apikey'):
            entry = creds.get(tier)
            if isinstance(entry, dict) and isinstance(entry.get('workerKey'), str):
                yield entry, 'workerKey'
    be = cfg.get('backends')
    if isinstance(be, dict):
        sec = be.get('secondary')
        if isinstance(sec, dict) and isinstance(sec.get('apiKey'), str):
            yield sec, 'apiKey'


def encrypt_config_secrets(cfg: dict) -> dict:
    """Return a deep copy of cfg with all stored keys encrypted via Windows DPAPI."""
    out = copy.deepcopy(cfg) if isinstance(cfg, dict) else {}
    for parent, key in _iter_secret_slots(out):
        val = parent.get(key) or ''
        if val:
            parent[key] = encrypt_secret(val)
    return out


def decrypt_config_secrets(cfg: dict) -> tuple[dict, bool]:
    """Decrypt stored keys in-place and return (cfg, needs_migration).

    needs_migration is True on Windows when at least one plain-text key was found
    and should be re-saved encrypted so plain-text copies are removed from disk.
    """
    needs_migration = False
    if not isinstance(cfg, dict):
        return {}, False
    for parent, key in _iter_secret_slots(cfg):
        val = parent.get(key) or ''
        if not val:
            continue
        if val.startswith(PREFIX):
            parent[key] = decrypt_secret(val)
        elif can_encrypt():
            needs_migration = True
    return cfg, needs_migration
