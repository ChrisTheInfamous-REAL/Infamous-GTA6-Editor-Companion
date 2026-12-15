"""Stage the independent Windows desktop distribution."""
from pathlib import Path
from zipfile import ZipFile
import hashlib,shutil,subprocess,os
here=Path(__file__).parent.resolve()
os.chdir(here)
deps=Path('deps')
root=Path('build/win')
root.mkdir(parents=True,exist_ok=True)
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
dest=root/'resources'
for p in Path('src').rglob('*'):
    rel=p.relative_to('src')
    if not p.is_file() or p.suffix in ('.pyc','.log') or '__pycache__' in p.parts:continue
    link(p,dest/rel)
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

