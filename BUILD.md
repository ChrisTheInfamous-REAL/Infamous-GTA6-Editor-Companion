# Rebuild InfamousGTA6 Editor

The complete application source is under src. This is the desktop edition. It does not need the Xeno web project, a Lovable session or credentials from the author. No user profiles, save samples or device approvals are provided.

## Windows x64 packaging

The reference build used a Linux host, Node 24, Python 3.12, NSIS 3.11 and Electron 45.7.0. Start in the extracted source directory. Run these commands from Bash with curl, sha256sum and makensis installed. The checksums cover the original upstream runtime files. The resedit script changes the executable icon and product metadata and produces an unsigned binary. Use a fresh staging directory when changing the file set.

```bash
mkdir -p deps/wheels release
curl -fL https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-win32-x64.zip -o deps/electron-v45.7.0-win32-x64.zip
curl -fL https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip -o deps/python.zip
python -m pip download -d deps/wheels --platform win_amd64 --python-version 3.13 --implementation cp --abi cp313 --only-binary=:all: cryptography==44.0.3 psutil==7.2.2 cffi==2.1.1 pycparser==3.12
sha256sum -c dependencies.sha256
npm ci --prefix deps --ignore-scripts --no-fund --no-audit
python stage.py
makensis setup.nsi
```

The resulting setup executable goes under release. For a portable archive, put all contents of build/win inside one folder called InfamousGTA6 Editor, then ZIP that folder. Launch InfamousGTA6 Editor.exe from the fully extracted folder.

## macOS packaging

`python3 mac.py arm64` (Apple Silicon) or `python3 mac.py x64` (Intel) downloads the pinned Electron, Python and packages in `mac-dependencies.txt`, builds the app and, on a Mac, signs it ad hoc and writes a `.dmg` to `dist-assets`. The release workflow does this for each tag. Elsewhere the script only assembles `build/mac-<arch>`.

The app is not notarized by Apple (that needs a paid Apple Developer account), so macOS warns on first launch. Open it once, then choose **System Settings → Privacy & Security → Open Anyway**. If macOS still blocks it, run `xattr -dr com.apple.quarantine "/Applications/InfamousGTA6 Editor.app"`. Allow Local Network access when asked, or the app can't reach the PS5.

Move the app to Applications before using it. From there it updates itself like the Windows installer version: it downloads the new `.dmg`, checks it against GitHub's SHA-256, replaces the app and reopens it. Run from the `.dmg` or a read-only place, it opens the download instead.

## Development and verification

Local source mode requires Electron 45.7.0 and Python 3.10+ with the packages listed in src/requirements.txt. Point a locally installed Electron at src/app. Isolate test profiles and use disposable copies of your own saves. On Windows, the runtime normally uses the embedded Python inside the packaged build. To run the offline vault tests use `python -B qa/vault_checks.py` from this directory.

The launcher and secure native bridge live in src/app/electron. The original home screen and save vault UI are in src/app/electron/infamous. src/vault.py handles save bundles and versioned exports. The GTA VI service starts from src/infamous/studio.py. It listens on loopback, checks a fresh session token and exits when the desktop process closes its input pipe. src/poc contains the upstream transfer modules used by GarlicTransfer and src/data contains the credited title catalogs. Only remote GarlicSaves processing is offered in the desktop workspace. Do not add account keys or console profiles to a build.

See src/README.md, src/LICENSE and src/infamous/NOTICE. Deliver the corresponding source archive with the application if sharing a copy. Runtime dependencies are distributed separately by their maintainers. Sources for Electron and CPython are available at https://github.com/electron/electron/tree/v45.7.0 and https://github.com/python/cpython/tree/v3.13.12 . Python dependency sources are on PyPI under the versions above. The Windows folders contain the licenses for Electron, Chromium, Python and their included packages. Third-party assets and names remain subject to their respective rights.

Based on Save Garage by NotHGM (https://github.com/NotHGM/save-garage)

