import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
const catalog = load('../src/app/electron/jb_catalog.cjs');
const { createUpdateChecker } = load('../src/app/electron/jb_updates.cjs');
const elf = Buffer.from('\x7fELFx', 'latin1');
const hex = crypto.createHash('sha256').update(elf).digest('hex');
const items = names => names.map(name => ({ id: `file:${name}`, name, bundled: false }));

test('covers the seventeen payloads and recognises its own file names', () => {
  assert.strictEqual(catalog.CATALOG.length, 17);
  assert.deepStrictEqual(catalog.missing(catalog.CATALOG.map(entry => entry.file)), []);
});

test('moves, regroups and pins payloads, keeping the order', () => {
  const list = items(['ViceTuner.elf', 'kstuff.elf', 'AniketosHEN.elf', 'mine.elf']);
  let layout = catalog.readLayout(path.join(os.tmpdir(), 'no-such-dir'));
  const names = () => catalog.arrange(list, layout).map(item => item.name);
  assert.deepStrictEqual(names(), ['kstuff.elf', 'AniketosHEN.elf', 'ViceTuner.elf', 'mine.elf']);
  layout = catalog.changeLayout(layout, list, { type: 'move', id: 'file:kstuff.elf', value: 1 });
  assert.deepStrictEqual(names().slice(0, 2), ['AniketosHEN.elf', 'kstuff.elf']);
  layout = catalog.changeLayout(layout, list, { type: 'pin', id: 'file:mine.elf', value: true });
  assert.strictEqual(names()[0], 'mine.elf');
  layout = catalog.changeLayout(layout, list, { type: 'group', id: 'file:ViceTuner.elf', value: 'Core' });
  assert.strictEqual(catalog.arrange(list, layout).find(item => item.name === 'ViceTuner.elf').group, 'Core');
  assert.throws(() => catalog.changeLayout(layout, list, { type: 'group', id: 'file:mine.elf', value: 'Nope' }));
});

function fetcher(served = elf) {
  return async url => {
    if (url === catalog.LIST_URL) return new Response(JSON.stringify({ payloads: ['shadowmountplus', 'ps5-app-dumper'].map(id => ({
      id, version: 'v1', checksum: hex, url: `https://TheHuskinator.github.io/ps5-1442-payloads/payloads/${id}/a.elf` })) }));
    if (!url.startsWith('https://api.')) return new Response(served);
    const repo = url.split('repos/')[1].split('/releases')[0];
    const names = ['kstuff.elf', 'AniketosHEN.elf', 'x-elninoautoloader.elf', 'ftpsrv-ps5.elf', 'ps5upload-1.0.elf', 'ps5-discord-ng.elf',
      'ViceTuner_v1.elf', 'map_1442.elf', 'map_1442_v2.elf', 'VImodloader-1.elf', 'OpenLeonidaMenu-1.elf', 'HearBridge-1.0.elf',
      'ps5-dump-forge-1.0-ps5.elf', 'ps5-dev-dumper.elf', 'ps5debug-NG_v1.elf', 'shadowmountplus.elf', 'leonida-ee.elf'];
    return new Response(JSON.stringify([{ tag_name: 'v1', published_at: '1', assets: names.map(name => ({ name, digest: `sha256:${hex}`,
      browser_download_url: `https://github.com/${repo}/releases/download/v1/${name}` })) }]));
  };
}

test('adds only the missing payloads and reports them current', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jbc-'));
  fs.writeFileSync(path.join(folder, 'kstuff.elf'), 'mine');
  const checker = createUpdateChecker(fetcher());
  const result = await checker.addMissing(folder, ['kstuff.elf']);
  assert.deepStrictEqual([result.added.length, result.failed], [16, []]);
  assert.strictEqual(fs.readFileSync(path.join(folder, 'kstuff.elf'), 'utf8'), 'mine');
  const found = await checker.check(result.added.map(name => ({ id: name, name, file: path.join(folder, name) })));
  assert.deepStrictEqual(Object.values(found).filter(entry => entry.state !== 'current'), []);
});

test('writes nothing when a download does not match its checksum', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jbc-'));
  const result = await createUpdateChecker(fetcher(Buffer.from('\x7fELFbad'))).addMissing(folder, []);
  assert.deepStrictEqual([result.added, result.failed.length, fs.readdirSync(folder)], [[], 17, []]);
});
