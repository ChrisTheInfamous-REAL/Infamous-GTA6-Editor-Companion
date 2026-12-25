/**
 * The macOS self-update: download, unpack, swap the app after it quits, reopen.
 * With MAC_DMG=<file> on a Mac the real hdiutil, ditto and codesign run on a real build; elsewhere they are stand-ins.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';

const { stageUpdate, launchUpdate, canReplace, macBundle } = createRequire(import.meta.url)('../src/app/electron/background_update.cjs');
const real = process.env.MAC_DMG;
const APP = 'InfamousGTA6 Editor.app';

test('a Mac app replaces itself with the downloaded version and reopens', { skip: process.platform === 'win32' }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mac update ')));
  const target = path.join(tmp, 'Applications', APP);
  fs.mkdirSync(path.join(target, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(target, 'Contents', 'old'), 'old');
  assert.equal(canReplace(target), true);
  assert.equal(macBundle(path.join(target, 'Contents', 'MacOS', 'x')), target);
  assert.equal(canReplace('/private/var/folders/AppTranslocation/1/d/' + APP), false);

  const dmg = real ? fs.readFileSync(real) : Buffer.from('not really a disk image');
  const url = 'https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/download/v9.0.0/InfamousGTA6-Editor-macOS-arm64.dmg';
  const update = {
    updateAvailable: true, backgroundInstall: true, downloadUrl: url, latestVersion: '9.0.0',
    assetName: path.basename(url), assetSize: dmg.length, assetDigest: 'sha256:' + createHash('sha256').update(dmg).digest('hex'),
  };
  const options = { platform: 'darwin', target, fetchImpl: async () => ({ ok: true, url, body: Readable.toWeb(Readable.from([dmg])) }) };
  if (!real) options.run = async (command, args) => {
    if (command === 'hdiutil' && args[0] === 'attach') {
      const mounted = path.join(args.at(-1), APP, 'Contents');
      fs.mkdirSync(mounted, { recursive: true });
      fs.writeFileSync(path.join(mounted, 'new'), 'new');
    }
    if (command === 'ditto') fs.cpSync(args[0], args[1], { recursive: true });
  };
  const staged = await stageUpdate(update, path.join(tmp, 'pending'), options);

  // `open` (and `ditto` off a Mac) are stand-ins on PATH, so nothing is really launched
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  stub('open', 'echo "$1" > "' + path.join(tmp, 'opened') + '"');
  if (!real) stub('ditto', 'cp -R "$1" "$2"');

  const running = spawn('sleep', ['1']);
  let swap;
  launchUpdate(staged, {
    pid: running.pid,
    spawnImpl: (command, args) => (swap = spawn(command, args, { stdio: 'inherit', env: { ...process.env, PATH: bin + ':' + process.env.PATH } })),
  });
  swap.ref();   // the app quits without waiting for it (unref); the test has to wait
  await new Promise(resolve => swap.on('close', resolve));

  assert.equal(fs.readFileSync(path.join(tmp, 'opened'), 'utf8').trim(), target);
  assert.equal(fs.existsSync(path.join(target, 'Contents', 'old')), false, 'old app replaced');
  assert.equal(fs.existsSync(target + '.update-old'), false);
  if (real) assert.equal(spawnSync('codesign', ['--verify', '--deep', '--strict', target]).status, 0, 'new app is intact');
  else assert.equal(fs.readFileSync(path.join(target, 'Contents', 'new'), 'utf8'), 'new');
  fs.rmSync(tmp, { recursive: true, force: true });
});
