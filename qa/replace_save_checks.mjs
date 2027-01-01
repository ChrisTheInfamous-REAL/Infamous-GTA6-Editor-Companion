import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
const source = fs.readFileSync(new URL('../src/app/electron/save_editor.cjs', import.meta.url), 'utf8');

// Accepting "Replace" must reach the first name check, or the save is refused again.
test('the accepted replacement is passed to the Save storage folder check', () => {
  assert.match(source, /checkImportFolder\(options\.localRoot, outputs, \{ replace \}\)/);
});

test('an accepted replacement passes the check, replaces the save and keeps the old one', async () => {
  const { LocalPcStore } = load('../src/app/electron/local_pc.cjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-'));
  const root = path.join(temp, 'Saves'), backups = path.join(temp, 'backups');
  fs.mkdirSync(root);
  const store = new LocalPcStore({ backupRoot: backups, persistState: false });
  await store.setRoot(root);
  const chosen = (await store.status()).root;
  const write = (name, text) => { const file = path.join(temp, name); fs.writeFileSync(file, text); return file; };
  const save = source => [{ titleId: 'PPSA01547', accountId: '2d11246efdc971cf', filename: 'sdimg_SAVEDATASARC0001', source }];
  const [target] = await store.importEncrypted(chosen, save(write('old', 'old save')));
  const next = save(write('new', 'new save'));
  await assert.rejects(store.checkImportFolder(chosen, next), { code: 'GARLIC_SAVE_EXISTS' });
  assert.strictEqual(await store.checkImportFolder(chosen, next, { replace: true }), null);
  await store.importEncrypted(chosen, next, undefined, { replace: true });
  assert.strictEqual(fs.readFileSync(target, 'utf8'), 'new save');
  const kept = fs.readdirSync(backups, { recursive: true }).map(name => path.join(backups, name)).filter(file => fs.statSync(file).isFile());
  assert.ok(kept.some(file => fs.readFileSync(file, 'utf8') === 'old save'));
});
