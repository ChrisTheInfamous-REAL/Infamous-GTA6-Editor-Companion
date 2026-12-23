"""Stage the independent Windows desktop distribution."""
from pathlib import Path
from zipfile import ZipFile
import hashlib,shutil,subprocess,os
here=Path(__file__).parent.resolve()
os.chdir(here)
deps=Path('deps')
root=Path('build/win')
root.mkdir(parents=True,exist_ok=True)
dest=root/'resources'
private_parts={'Custom-Build','Custom NPC Builder','gta6-extract'}
private_files={Path('infamous/engine/npcbuilder.py'),Path('infamous/npc_standalone.py')}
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
def remove_private_staged_files():
    for path in sorted(dest.rglob('*'),key=lambda p:len(p.parts),reverse=True):
        rel=path.relative_to(dest)
        if any(part in private_parts for part in rel.parts) or rel in private_files:
            if path.is_dir() and not path.is_symlink():shutil.rmtree(path,ignore_errors=True)
            else:
                try:path.unlink()
                except FileNotFoundError:pass
    for path in (dest/'infamous/engine/__pycache__').glob('npcbuilder*.pyc') if (dest/'infamous/engine/__pycache__').exists() else ():
        try:path.unlink()
        except FileNotFoundError:pass
remove_private_staged_files()
def verify(path,expect):
    with open(path,'rb') as f: assert hashlib.file_digest(f,'sha256').hexdigest()==expect, path
for line in Path('dependencies.sha256').read_text().splitlines():
    h,p=line.split()
    verify(p,h)
if not (deps/'win32'/'electron.exe').exists(): ZipFile(deps/'electron-v45.7.0-win32-x64.zip').extractall(deps/'win32')
def link(a,b):
    if b.exists() and a.samefile(b):return
    if b.exists():b.unlink()
    b.parent.mkdir(parents=True,exist_ok=True)
    try:os.link(a,b)
    except OSError:shutil.copyfile(a,b)
for p in (deps/'win32').rglob('*'):
    rel=p.relative_to(deps/'win32')
    if rel.parts[0] in ('resources','electron.exe') or not p.is_file():continue
    link(p,root/rel)
if not (root/'InfamousGTA6 Editor.exe').exists():subprocess.run(['node','deps/icon.mjs'],check=True)
for p in Path('src').rglob('*'):
    rel=p.relative_to('src')
    if rel in private_files or any(part in private_parts for part in rel.parts):continue
    if not p.is_file() or p.suffix in ('.pyc','.log') or '__pycache__' in p.parts:continue
    link(p,dest/rel)
(dest/'infamous/engine/npcbuilder.py').write_text(builder_stub,encoding='utf8')
py=dest/'python'
py.mkdir(parents=True,exist_ok=True)
ZipFile(deps/'python.zip').extractall(py)
for w in sorted((deps/'wheels').glob('*.whl')): ZipFile(w).extractall(py)
(py/'python313._pth').write_text('python313.zip\n.\n..\nimport site\n',encoding='ascii')
assert (py/'python.exe').exists()
def q(p):return str(p.relative_to(root)).replace('/','\\').replace('$','$$')
with Path('build/uninstall.nsh').open('w',encoding='utf8') as f:
    for p in sorted(root.rglob('*'),key=lambda p:(-len(p.parts),str(p))):
        f.write(('Delete' if p.is_file() else 'RMDir')+' "$INSTDIR\\'+q(p)+'"\n')
print('Payload',len(list(root.rglob('*'))),'entries.')

