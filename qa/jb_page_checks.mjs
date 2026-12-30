import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

// A second function of the same name silently replaces the first: the Files tab's change() was lost that way.
test('the InfamousJB page scripts declare each function once', () => {
  for (const name of ['jb_ui.js', 'jb_manage.js', 'jb_worker_ui.js']) {
    const source = fs.readFileSync(new URL(`../src/app/electron/${name}`, import.meta.url), 'utf8');
    const names = [...source.matchAll(/^ {2}(?:async )?function (\w+)/gm)].map(match => match[1]);
    assert.deepStrictEqual(names.filter((item, at) => names.indexOf(item) !== at), [], name);
  }
});
