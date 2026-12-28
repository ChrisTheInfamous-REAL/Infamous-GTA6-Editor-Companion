"""What no release may contain, shared by the Windows (stage.py) and macOS (mac.py) builds."""
from pathlib import Path
private_parts={'Custom-Build','Custom NPC Builder','gta6-extract'}
private_files={Path('infamous/engine/npcbuilder.py'),Path('infamous/npc_standalone.py'),
               Path('infamous/data/config.json')}  # written by running the app from source
builder_stub="""\"\"\"Release stub: the local-only Custom NPC Builder is not distributed.\"\"\"
SETTING = 'infamousFeatures'

def read_config(cfg):
    return {'npcBuilderUnlocked': False, 'npcBuilderPath': ''}

def public_state(cfg):
    return {
        'included': False, 'npcBuilderUnlocked': False, 'npcBuilderPath': '',
        'found': False, 'ready': False, 'running': False,
        'detectedRoot': '', 'hasGameExtract': False,
    }

def merge_settings(cur, patch):
    return read_config({})

def stop():
    return None

def _port_open(port=8793):
    return False

def ensure_running(cfg, timeout=90.0):
    raise RuntimeError('The Custom NPC Builder is not included in this release.')

def proxy_request(subpath, *, method='GET', body=None, content_type=None, query=''):
    return 404, 'application/json; charset=utf-8', b'{\"error\":\"not_included\"}'
"""
