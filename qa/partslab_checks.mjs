// Safety rules of the parts list and car compare (ui/partslab.js), on the shipped catalog.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const { rules } = createRequire(import.meta.url)('../src/infamous/ui/partslab.js');
const db = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('../src/infamous/ui/partsdb/parts.json.gz', import.meta.url))));
const R = rules(db);
const byName = name => Object.keys(db.mods).find(w => db.mods[w][0] === name);

test('one part per slot, but all four, front and rear handling words stack', () => {
  const all = byName('cmn_statmod_suspension_lower_05'), lower = byName('cmn_statmod_suspension_lower_10'), front = byName('cmn_statmod_suspension_front_lower_10');
  assert.ok(all && lower && front);
  assert.deepEqual(R.check([all], lower, null, 'thrax').drop, [all]);
  assert.deepEqual(R.check([all], front, null, 'thrax').drop, []);
  assert.match(R.check([all], all, null, 'thrax').problem, /already/);
});

test('another model’s part needs Monster Mods', () => {
  const part = byName('buccaneer_exhaust_mu_18');
  assert.match(R.check([], part, null, 'thrax').problem, /another model/);
  assert.equal(R.check([], part, null, 'thrax', true).problem, undefined);
  assert.equal(R.check([], part, null, 'buccaneer').problem, undefined);
});

test('uncertain and reserved parts stay locked, and the car holds 250 at most', () => {
  const uncertain = Object.keys(db.review)[0];
  assert.equal(R.lock(uncertain, new Set()), 'Slot uncertain');
  assert.ok(R.check([], uncertain, null, 'thrax', true).problem);
  assert.ok(R.check([], db.reserved[0], null, 'thrax', true).problem);
  const full = Array.from({ length: 250 }, (_, i) => 'aa' + String(i).padStart(6, '0'));
  assert.match(R.check(full, 'bb000000', null, 'thrax').problem, /250/);
});

test('compare offers only safe slot-for-slot copies', () => {
  const a = byName('cmn_paint1_colour_candy_red'), b = byName('cmn_paint1_colour_garnet_red'), foreign = byName('buccaneer_exhaust_mu_18');
  const rows = R.compare([a], [b, foreign], 'thrax');
  assert.equal(rows.find(r => r.left.includes(a)).action, 'Replace');
  assert.equal(rows.find(r => r.right.includes(foreign)).allow, false);
  assert.equal(R.compare([a], [a], 'thrax')[0].action, 'Same');
});
