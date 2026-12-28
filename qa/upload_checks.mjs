import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';

// Runs main.cjs's upload handling against a stand-in source process and clock.
const main = fs.readFileSync(new URL('../src/app/electron/main.cjs', import.meta.url), 'utf8');
const piece = name => {
  const start = main.indexOf(`function ${name}(`);
  return main.slice(start, main.indexOf('\n}\n', start) + 3);
};

async function startUpload() {
  const sent = [], timers = new Map();
  let clock = 0, next = 0;
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: { writable: true, end() {} },
    exitCode: null, killed: false, kill() { this.killed = true; },
  });
  const nothing = () => {};
  const context = {
    active: null, Array, String, Number, Object, JSON,
    send: (type, data) => sent.push([type, data.message]),
    setTimeout: (action, ms) => { timers.set(++next, { action, at: clock + ms }); return next; },
    clearTimeout: id => timers.delete(id),
    spawn: () => child,
    process: { platform: 'win32', env: {} },
    path: { resolve: value => value, dirname: () => '' }, fs: { mkdirSync: nothing },
    requireTransferAvailable: nothing, createMetadata: async () => {}, ensureOracle: async () => {},
    releaseUploadSession: nothing, stopOracle: nothing, titleName: id => id, transferWatch: { begin: nothing },
    pairingPrefixPath: () => '', pairingSessionRoot: () => '', metadataPath: () => '',
    pythonBin: () => 'python', resourceRoot: '', workDir: '',
  };
  vm.createContext(context);
  vm.runInContext(piece('stopActive') + piece('startUpload') + piece('finish'), context);
  context.startUpload({ uploadKind: 'save' });
  await new Promise(resolve => setImmediate(resolve));
  return {
    child,
    say: (...lines) => child.stdout.emit('data', lines.map(line => `${line}\r\n`).join('')),
    wait(ms) {
      clock += ms;
      for (const [id, timer] of [...timers]) if (timer.at <= clock && timers.delete(id)) timer.action();
    },
    ended: () => sent.filter(([type]) => type === 'done' || type === 'error'),
  };
}

// The order of a real Windows transfer that was wrongly reported as failed.
const SENT = ['[cmd] response complete cmd=0xb0', '[cmd] response complete cmd=0x93',
  '[cmd] response complete cmd=0xb3', '[cmd] response complete cmd=0x94'];
const CLOSING = ['[tcp] waiting for the next command connection on 1004',
  '[data] session ended: connection closed after 0/24 bytes'];

test('a delivered save counts as done, and the app stays open 3 more seconds', async () => {
  const upload = await startUpload();
  upload.say(...SENT, ...CLOSING);
  upload.wait(2900);
  assert.deepStrictEqual(upload.ended(), []);
  assert.strictEqual(upload.child.killed, false);
  upload.wait(100);
  assert.deepStrictEqual(upload.ended(), [['done', 'Save upload completed. The client may reboot to finish.']]);
  assert.strictEqual(upload.child.killed, true);
});

test('a source that exits during the wait still reports done once', async () => {
  const upload = await startUpload();
  upload.say(...SENT);
  upload.child.exitCode = 0;
  upload.child.emit('close', 0);
  upload.wait(10000);
  assert.strictEqual(upload.ended().length, 1);
  assert.strictEqual(upload.ended()[0][0], 'done');
});

test('a console that closes before any data still counts as failed', async () => {
  const upload = await startUpload();
  upload.say(...CLOSING);
  assert.strictEqual(upload.ended()[0][0], 'error');
});
