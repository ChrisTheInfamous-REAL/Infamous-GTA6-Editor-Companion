# InfamousGTA6 Editor — Electron IPC helper for Infamous's Secret Toggle (Velocity <-> GarlicSaves)
"""Reads/writes Velocity backend settings in Studio's config.json and tests https://api.vty.dev."""
import json
import os
import sys
from pathlib import Path

ENGINE = Path(__file__).resolve().parent / 'engine'
sys.path.insert(0, str(ENGINE))

import backends
import garlic
import secretstore
import velocityworker
try:
    import npcbuilder
except ImportError:
    npcbuilder = None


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


def _cfg_path():
    return _data_dir() / 'config.json'


def _load_cfg():
    p = _cfg_path()
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text('utf-8'))
        if not isinstance(data, dict):
            return {}
        data, needs_mig = secretstore.decrypt_config_secrets(data)
        if needs_mig:
            _save_cfg(data)
        return data
    except Exception:
        return {}


def _save_cfg(cfg):
    p = _cfg_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix('.tmp')
    enc = secretstore.encrypt_config_secrets(cfg)
    tmp.write_text(json.dumps(enc, indent=2) + '\n', encoding='utf-8')
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, p)


def _state(cfg):
    bcfg = backends.read_config(cfg)
    return {
        'primary': bcfg['primary'],
        'unlocked': bool(bcfg['velocity']['unlocked']),
        'enabled': bool(bcfg['velocity']['enabled']),
        'url': bcfg['velocity']['url'] or velocityworker.DEFAULT_URL,
    }


def handle(req):
    action = str((req or {}).get('action') or 'state')
    cfg = _load_cfg()
    cur = backends.read_config(cfg)

    if action == 'state':
        return _state(cfg)

    if action == 'unlock':
        code = str(req.get('passcode') or '').strip()
        nxt = backends.merge_settings(cur, {'velocityPasscode': code})
        cfg[backends.SETTING] = nxt
        _save_cfg(cfg)
        return _state(cfg)

    if action == 'switch':
        to = str(req.get('primary') or '').strip()
        if to not in ('garlic', 'velocity'):
            raise ValueError('Primary backend must be garlic or velocity.')
        patch = {'primary': to}
        if to == 'velocity':
            patch['velocity'] = {'enabled': True, 'url': str(req.get('url') or cur['velocity']['url'] or velocityworker.DEFAULT_URL).strip()}
        else:
            patch['velocity'] = {'enabled': False}
        nxt = backends.merge_settings(cur, patch)
        cfg[backends.SETTING] = nxt
        _save_cfg(cfg)
        return _state(cfg)

    if action == 'lock':
        nxt = backends.merge_settings(cur, {'velocity': {'lock': True}})
        cfg[backends.SETTING] = nxt
        _save_cfg(cfg)
        return _state(cfg)

    if action == 'test':
        g = garlic.Garlic('https://garlicsaves.com', None)
        return backends.test_backend('velocity', {'url': req.get('url') or cur['velocity']['url']}, cfg, g)

    if action in ('npc_state', 'npc_unlock', 'npc_set_path', 'npc_lock', 'npc_set_unlocked'):
        if npcbuilder is None:
            return {'unlocked': False, 'available': False}
        if action == 'npc_state':
            return npcbuilder.public_state(cfg)
        if action == 'npc_unlock':
            fcur = npcbuilder.read_config(cfg)
            nxt = npcbuilder.merge_settings(fcur, {'passcode': str(req.get('passcode') or '').strip()})
            cfg[npcbuilder.SETTING] = nxt
            _save_cfg(cfg)
            return npcbuilder.public_state(cfg)
        if action == 'npc_set_path':
            fcur = npcbuilder.read_config(cfg)
            nxt = npcbuilder.merge_settings(fcur, {'npcBuilderPath': str(req.get('path') or '').strip()})
            cfg[npcbuilder.SETTING] = nxt
            _save_cfg(cfg)
            return npcbuilder.public_state(cfg)
        if action == 'npc_lock':
            fcur = npcbuilder.read_config(cfg)
            nxt = npcbuilder.merge_settings(fcur, {'lock': True})
            cfg[npcbuilder.SETTING] = nxt
            _save_cfg(cfg)
            return npcbuilder.public_state(cfg)
        if action == 'npc_set_unlocked':
            fcur = npcbuilder.read_config(cfg)
            fcur['npcBuilderUnlocked'] = bool(req.get('unlocked'))
            cfg[npcbuilder.SETTING] = fcur
            _save_cfg(cfg)
            return npcbuilder.public_state(cfg)

    raise ValueError('Unknown action: ' + action)


def main():
    try:
        raw = sys.stdin.read()
        req = json.loads(raw) if raw.strip() else {'action': 'state'}
        val = handle(req)
        sys.stdout.write(json.dumps({'ok': True, 'value': val}))
    except Exception as e:
        sys.stdout.write(json.dumps({'ok': False, 'error': str(e)}))


if __name__ == '__main__':
    main()
