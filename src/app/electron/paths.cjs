const { app } = require('electron');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const packaged = app.isPackaged;
const resourceRoot = packaged
  ? process.resourcesPath
  : path.resolve(__dirname, '..', '..');

const pythonDir = path.join(resourceRoot, 'poc');
const dataDir = path.join(resourceRoot, 'data');
const payloadDir = path.join(pythonDir, 'payloads');
const localWorkerElf = path.join(pythonDir, 'local_worker', 'infamous-helper.elf');

// Python cwd must be writable and outside the asar virtual FS.
// resourcesPath on Windows contains app.asar — mkdir there throws FileExistsError.
const workDir = packaged ? app.getPath('userData') : path.resolve(__dirname, '..', '..');

const defaultDownloads = packaged
  ? path.join(app.getPath('documents'), 'InfamousGTA6 Editor', 'PS5')
  : path.join(app.getPath('userData'), 'PS5');

let selectedMacPython = null;

// The bundled Python must not write caches into a signed macOS app.
if (process.platform === 'darwin' && packaged) process.env.PYTHONDONTWRITEBYTECODE = '1';

function usableMacPython(python) {
  const result = spawnSync(python, [
    '-c', 'import sys; assert sys.version_info >= (3, 10); import cryptography, psutil; from cryptography.hazmat.primitives import cmac; psutil.net_if_addrs()',
  ], { stdio: 'ignore', timeout: 5000, windowsHide: true });
  return result.status === 0;
}

function pythonBin() {
  if (process.platform === 'win32') {
    const bundled = path.join(resourceRoot, 'python', 'python.exe');
    try { fs.accessSync(bundled); return bundled; } catch {}
    return 'python';
  }
  if (process.platform === 'darwin') {
    if (selectedMacPython) return selectedMacPython;
    const nativeBundled = path.join(resourceRoot, 'python', process.arch, 'bin', 'python3');
    const bundled = path.join(resourceRoot, 'python', 'bin', 'python3');
    const candidates = [
      nativeBundled,
      bundled,
      '/opt/homebrew/bin/python3', '/usr/local/bin/python3',
      'python3', 'python3.14', 'python3.13', 'python3.12', 'python3.11', 'python3.10',
    ];
    for (const candidate of new Set(candidates)) {
      if ([nativeBundled, bundled].includes(candidate) && !fs.existsSync(candidate)) continue;
      if (usableMacPython(candidate)) {
        selectedMacPython = candidate;
        return selectedMacPython;
      }
    }
    selectedMacPython = 'python3';
  }
  return process.platform === 'darwin' ? selectedMacPython : 'python3';
}

module.exports = { resourceRoot, pythonDir, dataDir, localWorkerElf, payloadDir, workDir, defaultDownloads, pythonBin, packaged };
