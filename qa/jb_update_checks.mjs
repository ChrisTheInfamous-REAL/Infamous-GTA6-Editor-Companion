import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const { createUpdateChecker } = createRequire(import.meta.url)('../src/app/electron/jb_updates.cjs');
const elf = text => Buffer.from(`\x7fELF${text}`, 'latin1');
const sha = bytes => `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
const repo = 'earthonion/garlic-worker';
const release = (tag, bytes) => ({ tag_name: tag, published_at: tag, assets: [{ name: 'garlic-worker-ps5.elf', digest: sha(bytes),
  browser_download_url: `https://github.com/${repo}/releases/download/${tag}/garlic-worker-ps5.elf` }] });

function setup(contents, served = elf('new')) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jbu-')), 'garlic-worker.elf');
  fs.writeFileSync(file, contents);
  const list = [release('v2', elf('new')), release('v1', elf('old'))];
  const checker = createUpdateChecker(async url => url.startsWith('https://api.')
    ? new Response(JSON.stringify(list)) : new Response(served));
  return { checker, item: { id: 'file:garlic-worker.elf', name: 'garlic-worker.elf', file } };
}

test('flags an old payload and updates it, keeping the old file', async () => {
  const { checker, item } = setup(elf('old'));
  assert.strictEqual((await checker.check([item]))[item.id].state, 'outdated');
  await checker.update(item);
  assert.ok(fs.readFileSync(item.file).equals(elf('new')));
  assert.ok(fs.readFileSync(`${item.file}.old`).equals(elf('old')));
  assert.strictEqual((await checker.check([item]))[item.id].state, 'current');
});

test('does not guess the version of an unrecognised file', async () => {
  const { checker, item } = setup(elf('custom'));
  assert.strictEqual((await checker.check([item]))[item.id].state, 'unknown');
});

test('keeps the old payload when the download does not match its checksum', async () => {
  const { checker, item } = setup(elf('old'), elf('tampered'));
  await assert.rejects(checker.update(item), /checksum/);
  assert.ok(fs.readFileSync(item.file).equals(elf('old')));
});

test('shows no note for payloads included with the app', async () => {
  const checker = createUpdateChecker(async () => { throw new Error('should not be called'); });
  assert.deepStrictEqual(await checker.check([{ id: 'builtin:helper', name: 'InfamousHelper.elf', bundled: true }]), {});
});
