import test from 'node:test';
import assert from 'node:assert';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const jb = createRequire(import.meta.url)('../src/app/electron/jb.cjs');

// A small FTP server over an in-memory file table.
async function fakePs5(files, { corrupt = false } = {}) {
  let corrupted = false;
  const server = net.createServer(socket => {
    let cwd = '/', passive, buffer = '';
    const say = text => socket.write(`${text}\r\n`);
    const data = () => new Promise(resolve => passive.once('connection', resolve));
    say('220 hello');
    socket.on('error', () => {});
    socket.on('data', async chunk => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const [verb, argument = ''] = [line.split(' ')[0], line.slice(line.indexOf(' ') + 1)];
        if (verb === 'USER' || verb === 'TYPE') say(verb === 'USER' ? '230 ok' : '200 ok');
        else if (verb === 'QUIT') socket.end('221 bye\r\n');
        else if (verb === 'PASV') {
          passive = net.createServer().listen(0, '127.0.0.1');
          await new Promise(resolve => passive.once('listening', resolve));
          const { port } = passive.address();
          passive.pending = data();
          say(`227 (0,0,0,0,${port >> 8},${port & 255})`);
        } else if (verb === 'CWD') {
          if (Object.keys(files).some(name => name.startsWith(`${argument}/`))) { cwd = argument; say('250 ok'); } else say('550 missing');
        } else if (verb === 'SIZE') say(files[argument] ? `213 ${files[argument].length}` : '550 missing');
        else if (verb === 'RNFR') { socket.from = argument; say('350 ok'); }
        else if (verb === 'RNTO') { files[argument] = files[socket.from]; delete files[socket.from]; say('250 ok'); }
        else if (verb === 'DELE') { delete files[argument]; say('250 ok'); }
        else if (['LIST', 'RETR', 'STOR'].includes(verb)) {
          say('150 go');
          const stream = await passive.pending;
          if (verb === 'STOR') {
            const parts = [];
            for await (const part of stream) parts.push(part);
            files[argument] = Buffer.concat(parts);
            if (corrupt && !corrupted) { corrupted = true; files[argument] = Buffer.from('damaged'); }
          } else if (verb === 'RETR') await new Promise(resolve => stream.end(files[argument], resolve));
          else {
            const names = new Map();
            for (const [name, body] of Object.entries(files)) {
              if (!name.startsWith(`${cwd}/`)) continue;
              const rest = name.slice(cwd.length + 1).split('/');
              names.set(rest[0], rest.length > 1 ? `drwxr-xr-x 2 root wheel 512 Jan 1 12:00 ${rest[0]}`
                : `-rwxr-xr-x 1 root wheel ${body.length} Jan 1 2026 ${rest[0]}`);
            }
            await new Promise(resolve => stream.end([...names.values()].join('\r\n'), resolve));
          }
          passive.close();
          say('226 done');
        } else say('502 no');
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, close: () => server.close() };
}

const image = fill => { const bytes = Buffer.alloc(4096, fill); bytes.write('pfsSKKey', 0x800); return bytes; };
const remote = '/user/home/1a2b3c4d/savedata_prospero/PPSA12345/SLOT1';
const save = { user: '1a2b3c4d', platform: 'ps5', title: 'PPSA12345', name: 'SLOT1', size: 4096 };
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jb-'));

test('lists, backs up and replaces a PS5 save', async () => {
  const files = { [remote]: image(1) }, ps5 = await fakePs5(files), root = temporary();
  files['/user/home/1a2b3c4d/username.dat'] = Buffer.from('Infamous\0\0');
  files['/user/appmeta/PPSA12345/param.json'] = Buffer.from(JSON.stringify({ localizedParameters: { defaultLanguage: 'en-US', 'en-US': { titleName: 'Test Game' } } }));
  const listed = await jb.listSaves('127.0.0.1', ps5.port);
  assert.deepStrictEqual(listed.saves, [save]);
  assert.strictEqual(listed.users['1a2b3c4d'], 'Infamous');
  assert.strictEqual(listed.games.PPSA12345.name, 'Test Game');
  const copy = await jb.backupSave('127.0.0.1', ps5.port, save, root);
  assert.ok(fs.readFileSync(path.join(copy, 'SLOT1')).equals(image(1)));
  const all = await jb.backupSaves('127.0.0.1', ps5.port, [save], root);
  assert.match(path.basename(all), /^all-saves-/);
  assert.ok(fs.readFileSync(path.join(all, 'SLOT1')).equals(image(1)));
  assert.throws(() => jb.backupSaves('127.0.0.1', ps5.port, [save, { ...save, title: 'PPSA99999' }], root), /Choose a game/);
  const edited = path.join(root, 'edited');
  fs.writeFileSync(edited, image(2));
  const picked = await jb.backupSave('127.0.0.1', ps5.port, save, root, jb.downloadFolder);
  assert.strictEqual(path.dirname(picked), root);
  const original = await jb.replaceSave('127.0.0.1', ps5.port, save, edited, root);
  assert.ok(files[remote].equals(image(2)));
  assert.ok(fs.readFileSync(path.join(original, 'SLOT1')).equals(image(1)));
  ps5.close();
});

test('puts the original back when the upload is damaged', async () => {
  const files = { [remote]: image(1) }, ps5 = await fakePs5(files, { corrupt: true }), root = temporary();
  const edited = path.join(root, 'edited');
  fs.writeFileSync(edited, image(2));
  await assert.rejects(jb.replaceSave('127.0.0.1', ps5.port, save, edited, root), /original save was put back/);
  assert.ok(files[remote].equals(image(1)));
  ps5.close();
});

test('refuses a decrypted file and unsafe names without touching the console', async () => {
  const plain = path.join(temporary(), 'plain');
  fs.writeFileSync(plain, Buffer.alloc(4096));
  await assert.rejects(jb.replaceSave('127.0.0.1', 1, save, plain, temporary()), /not an encrypted/);
  assert.throws(() => jb.backupSave('127.0.0.1', 1, { ...save, name: '../x' }, temporary()), /Choose a save/);
});

test('sends only ELF payloads', async () => {
  const received = [];
  const loader = net.createServer(socket => socket.on('data', data => received.push(data)));
  await new Promise(resolve => loader.listen(0, '127.0.0.1', resolve));
  const elf = path.join(temporary(), 'a.elf');
  fs.writeFileSync(elf, '\x7fELFpayload', 'latin1');
  await jb.sendPayload('127.0.0.1', elf, loader.address().port);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.strictEqual(Buffer.concat(received).toString('latin1'), '\x7fELFpayload');
  fs.writeFileSync(elf, 'nope');
  await assert.rejects(jb.sendPayload('127.0.0.1', elf, loader.address().port), /ELF/);
  loader.close();
});

test('reports the helper as alive only for its control greeting', async () => {
  const greet = protocol => net.createServer(socket => {
    socket.on('error', () => {});
    const body = Buffer.from(JSON.stringify({ type: 'hello', protocol }));
    const size = Buffer.alloc(4); size.writeUInt32BE(body.length);
    socket.write(Buffer.concat([size, body]));
  });
  for (const [protocol, expected] of [['garlic-local-control-v1', true], ['something-else', false]]) {
    const server = greet(protocol);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    assert.strictEqual(await jb.helperAlive('127.0.0.1', server.address().port, 500), expected);
    server.close();
  }
});

test('searches only home-network addresses', () => {
  const targets = jb.scanTargets({
    Ethernet: [{ family: 'IPv4', internal: false, address: '192.168.1.20' }],
    'vEthernet (WSL)': [{ family: 'IPv4', internal: false, address: '172.20.0.1' }],
    Mobile: [{ family: 'IPv4', internal: false, address: '100.80.1.1' }],
  });
  assert.strictEqual(targets.length, 253);
  assert.ok(targets.includes('192.168.1.127') && !targets.includes('192.168.1.20'));
});

test('keeps system folders, user homes and odd paths safe', () => {
  for (const path of ['/system/x', '/data', '/user/home', '/user/home/1a2b3c4d', '/data/../system', 'relative']) {
    assert.throws(() => jb.removeEntries('127.0.0.1', 1, [{ path }]), /protected|Invalid/, path);
  }
  assert.throws(() => jb.makeDirectory('127.0.0.1', 1, '/system', 'x'), /protected/);
  assert.throws(() => jb.makeDirectory('127.0.0.1', 1, '/data', '../x'), /Invalid name/);
});

test('keeps a payload library with a startup set', () => {
  const root = temporary(), library = path.join(root, 'library'), elf = path.join(root, 'tool.elf');
  fs.writeFileSync(elf, '\x7fELFx', 'latin1');
  jb.addToLibrary(library, elf);
  jb.setStartup(library, 'file:tool.elf', true);
  assert.deepStrictEqual(jb.listLibrary(library).map(item => item.name), ['tool.elf']);
  assert.deepStrictEqual(jb.startupIds(library), ['file:tool.elf']);
  assert.throws(() => jb.libraryFile(library, '../tool.elf'), /Choose a payload/);
  fs.writeFileSync(elf, 'text');
  assert.throws(() => jb.addToLibrary(library, elf), /ELF/);
});

test('replaces a file under its own name and keeps a copy', async () => {
  const files = { '/data/mod/a.bin': Buffer.from('old') }, ps5 = await fakePs5(files), root = temporary();
  const source = path.join(root, 'other.bin');
  fs.writeFileSync(source, 'new contents');
  const { backup } = await jb.replaceFile('127.0.0.1', ps5.port, '/data/mod/a.bin', source, root);
  assert.deepStrictEqual(Object.keys(files), ['/data/mod/a.bin']);
  assert.strictEqual(String(files['/data/mod/a.bin']), 'new contents');
  assert.strictEqual(fs.readFileSync(backup, 'utf8'), 'old');
  ps5.close();
});

test('leaves the original alone when a replacement arrives damaged', async () => {
  const files = { '/data/mod/a.bin': Buffer.from('old') }, ps5 = await fakePs5(files, { corrupt: true }), root = temporary();
  const source = path.join(root, 'other.bin');
  fs.writeFileSync(source, 'new contents');
  await assert.rejects(jb.replaceFile('127.0.0.1', ps5.port, '/data/mod/a.bin', source, root), /incomplete|intact/);
  assert.deepStrictEqual(Object.keys(files), ['/data/mod/a.bin']);
  assert.strictEqual(String(files['/data/mod/a.bin']), 'old');
  ps5.close();
});

const editor = async (contents, name = '/data/a.ini') => {
  const files = { [name]: contents }, ps5 = await fakePs5(files), root = temporary();
  const opened = await jb.openFile('127.0.0.1', ps5.port, name);
  return { files, ps5, root, opened, id: opened.id, save: () => jb.saveFile(opened.id, ps5.port, root) };
};
const done = async edit => { await jb.closeFile(edit.id); edit.ps5.close(); };

test('edits a text file in place, keeping its line endings', async () => {
  const edit = await editor(Buffer.from('\ufeff[general]\r\ndebug=0\r\n'));
  const { opened } = edit;
  assert.strictEqual(opened.mode, 'text');
  await jb.writePage(edit.id, { ...opened, content: opened.content.replace('debug=0', 'debug=1') });
  const saved = await edit.save();
  assert.strictEqual(edit.files['/data/a.ini'].toString(), '\ufeff[general]\r\ndebug=1\r\n');
  assert.ok(fs.readFileSync(saved.backup, 'utf8').includes('debug=0'));
  edit.files['/data/a.ini'] = Buffer.from('changed elsewhere');
  await assert.rejects(edit.save(), /changed on the PS5/);
  assert.strictEqual(String(edit.files['/data/a.ini']), 'changed elsewhere');
  await done(edit);
});

test('pages through a large text file without breaking lines or characters', async () => {
  const original = Buffer.from(Array.from({ length: 60000 }, (_, i) => `line ${i} é€😀\r\n`).join('') + 'x'.repeat(100000) + '€'.repeat(50000));
  const edit = await editor(original);
  let page = edit.opened, joined = page.content;
  while (page.end < page.size) {
    page = await jb.readPage(edit.id, { at: page.end });
    joined += page.content;
  }
  assert.strictEqual(joined, original.toString().replaceAll('\r\n', '\n'));
  let back = '';
  for (let end = page.size; end > 0;) {
    const previous = await jb.readPage(edit.id, { before: end });
    assert.ok(previous.start < end);
    back = previous.content + back; end = previous.start;
  }
  assert.strictEqual(back, joined);
  const hit = await jb.findInFile(edit.id, 'line 45000 ');
  assert.strictEqual(hit.content.slice(hit.select.start, hit.select.end), 'line 45000 ');
  await jb.writePage(edit.id, { ...hit, content: hit.content.replace('line 45000 ', 'LINE CHANGED\nextra ') });
  await edit.save();
  assert.ok(edit.files['/data/a.ini'].equals(Buffer.from(original.toString().replace('line 45000 ', 'LINE CHANGED\r\nextra '))));
  await done(edit);
});

test('edits large binary files as hex, one page at a time', async () => {
  const original = Buffer.alloc(3 * 1024 * 1024, 0);
  original.set([0xde, 0xad, 0xbe, 0xef], 2 * 1024 * 1024 - 2);
  const edit = await editor(original, '/data/b.bin');
  assert.strictEqual(edit.opened.mode, 'hex');
  const hit = await jb.findInFile(edit.id, 'de ad be ef');
  assert.strictEqual(hit.offset, 2 * 1024 * 1024 - 2);
  const page = hit;
  assert.match(page.content.slice(hit.select.start, hit.select.end), /^de ad.*be ef$/s);
  const first = await jb.readPage(edit.id);
  const second = await jb.readPage(edit.id, { at: first.end });
  assert.deepStrictEqual(await jb.readPage(edit.id, { before: second.start }), first);
  assert.strictEqual((await jb.readPage(edit.id, { before: first.size })).end, first.size);
  await assert.rejects(jb.writePage(edit.id, { ...page, content: '0' }), /two hexadecimal/);
  await jb.writePage(edit.id, { ...page, content: page.content.replace('be ef', 'ca fe') });
  await edit.save();
  const expected = Buffer.from(original); expected.set([0xca, 0xfe], 2 * 1024 * 1024);
  assert.ok(edit.files['/data/b.bin'].equals(expected));
  assert.throws(() => jb.editHost('gone'), /Open the file again/);
  await assert.rejects(jb.openFile('127.0.0.1', edit.ps5.port, '/system/x.txt'), /protected/);
  await done(edit);
});

test('reads the end of a file over FTP', async () => {
  const ps5 = await fakePs5({ '/data/garlic/log.txt': Buffer.from('one\ntwo\n') });
  try {
    await jb.withFtp('127.0.0.1', ps5.port, async ftp => {
      assert.equal(await ftp.tail('/data/garlic/log.txt', 64), 'one\ntwo\n');
      assert.equal(await ftp.tail('/data/garlic/missing', 64), '');
    });
  } finally { ps5.close(); }
});
