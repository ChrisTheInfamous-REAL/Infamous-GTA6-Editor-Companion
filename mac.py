"""Build the macOS app: python3 mac.py arm64|x64. On a Mac it also signs (ad hoc) and writes the .dmg; elsewhere it
only assembles build/mac-<arch>, which is useful for checking the layout."""
import hashlib, os, plistlib, shutil, struct, subprocess, sys, tarfile, urllib.request
from pathlib import Path
from zipfile import ZipFile
from release_common import private_parts, private_files, builder_stub

os.chdir(Path(__file__).parent.resolve())
arch = sys.argv[1] if len(sys.argv) == 2 else ''
if arch not in ('arm64', 'x64'):
    sys.exit('usage: python3 mac.py arm64|x64')
NAME = 'InfamousGTA6 Editor'
BUNDLE_ID = 'com.infamous.gta6editor'
MAC = sys.platform == 'darwin'
deps = Path('deps/mac')
out = Path('build') / ('mac-' + arch)
shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
deps.mkdir(parents=True, exist_ok=True)

files = {}
for line in Path('mac-dependencies.txt').read_text().splitlines():
    if line.startswith('#') or not line.strip():
        continue
    a, digest, name, url = line.split()
    if a != arch:
        continue
    path = deps / name
    if not path.exists():
        urllib.request.urlretrieve(url, path)
    with path.open('rb') as f:
        assert hashlib.file_digest(f, 'sha256').hexdigest() == digest, 'checksum mismatch: %s' % path
    files[name] = path
electron = next(p for n, p in files.items() if n.startswith('electron-'))
runtime = next(p for n, p in files.items() if n.startswith('python-'))

# Electron, with its symlinks (zipfile would turn them into plain files)
subprocess.run(['ditto', '-x', '-k', electron, out] if MAC else ['unzip', '-q', electron, '-d', out], check=True)
app = out / (NAME + '.app')
(out / 'Electron.app').rename(app)
contents = app / 'Contents'
resources = contents / 'Resources'

def rename(bundle, old, new, ident):
    """A bundle's executable and Info.plist under the new name."""
    exe = bundle / 'Contents' / 'MacOS'
    (exe / old).rename(exe / new)
    path = bundle / 'Contents' / 'Info.plist'
    info = plistlib.loads(path.read_bytes())
    info.update(CFBundleExecutable=new, CFBundleName=new, CFBundleDisplayName=new, CFBundleIdentifier=ident)
    path.write_bytes(plistlib.dumps(info))
    return info

version = __import__('json').loads(Path('src/app/package.json').read_text())['version']
info = rename(app, 'Electron', NAME, BUNDLE_ID)
# Electron looks for its helper apps by the app's name
for suffix in ('', ' (GPU)', ' (Plugin)', ' (Renderer)'):
    helper = contents / 'Frameworks' / ('Electron Helper%s.app' % suffix)
    new = '%s Helper%s' % (NAME, suffix)
    rename(helper, 'Electron Helper' + suffix, new, BUNDLE_ID + '.helper')
    helper.rename(helper.with_name(new + '.app'))

# the app icon: the 256 px PNG inside the Windows .ico, in an .icns
ico = Path('src/infamous.ico').read_bytes()
for i in range(struct.unpack_from('<H', ico, 4)[0]):
    size, offset = struct.unpack_from('<II', ico, 14 + 16 * i)
    if ico[offset:offset + 4] == b'\x89PNG':
        png = ico[offset:offset + size]
        break
(resources / 'infamous.icns').write_bytes(b'icns' + struct.pack('>I', 16 + len(png)) + b'ic08' + struct.pack('>I', 8 + len(png)) + png)
info.update(CFBundleIconFile='infamous.icns', CFBundleShortVersionString=version, CFBundleVersion=version,
            NSLocalNetworkUsageDescription='%s talks to your PS5 on your home network to pull and return saves.' % NAME)
info.pop('ElectronAsarIntegrity', None)
(contents / 'Info.plist').write_bytes(plistlib.dumps(info))
(resources / 'default_app.asar').unlink()
(resources / 'electron.icns').unlink(missing_ok=True)

for p in Path('src').rglob('*'):
    rel = p.relative_to('src')
    if rel in private_files or any(part in private_parts for part in rel.parts):
        continue
    if not p.is_file() or p.suffix in ('.pyc', '.log') or '__pycache__' in p.parts:
        continue
    (resources / rel).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(p, resources / rel)
(resources / 'infamous/engine/npcbuilder.py').write_text(builder_stub, encoding='utf8')
for name in ('LICENSE', 'LICENSES.chromium.html'):
    shutil.copy(out / name, resources / ('electron-' + name))

# Python, where paths.cjs looks for it (Resources/python/bin/python3), with the two packages the transfer needs
with tarfile.open(runtime) as t:
    t.extractall(resources, filter='tar')
site = resources / 'python' / 'lib' / 'python3.13' / 'site-packages'
for name, path in sorted(files.items()):
    if name.endswith('.whl'):
        ZipFile(path).extractall(site)
assert (resources / 'python/bin/python3').exists()

if MAC:
    subprocess.run(['codesign', '--force', '--deep', '--sign', '-', app], check=True)
    subprocess.run(['codesign', '--verify', '--deep', '--strict', app], check=True)
    stage = out / 'dmg'
    stage.mkdir()
    subprocess.run(['ditto', app, stage / app.name], check=True)
    (stage / 'Applications').symlink_to('/Applications')
    Path('dist-assets').mkdir(exist_ok=True)
    dmg = Path('dist-assets') / ('InfamousGTA6-Editor-macOS-%s.dmg' % arch)
    subprocess.run(['hdiutil', 'create', '-volname', NAME, '-srcfolder', stage, '-ov', '-format', 'UDZO', dmg], check=True)
    print('Built', dmg)
else:
    print('Assembled', app, '(signing and the .dmg need a Mac)')
