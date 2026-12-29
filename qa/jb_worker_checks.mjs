import test from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const worker = createRequire(import.meta.url)('../src/app/electron/jb_worker.cjs');

function fake(options = {}) {
  const ps5 = { running: true, loader: true, launches: 0, works: true, clock: 0 };
  const keeper = worker.createKeeper({
    probe: async () => ({ running: ps5.running, loader: ps5.loader }),
    launch: async () => { ps5.launches++; ps5.running = ps5.works; },
    log: async () => 'last words',
    send: async () => { ps5.running = false; },
    now: () => ps5.clock, every: 1e9, wait: async () => {}, ...options,
  });
  return { ps5, keeper };
}

test('restarts a stopped worker after two misses and keeps its log', async () => {
  const { ps5, keeper } = fake();
  keeper.keep('1.2.3.4', true);
  await keeper.tick();
  ps5.running = false;
  await keeper.tick();
  assert.equal(ps5.launches, 0);
  await keeper.tick();
  assert.equal(ps5.launches, 1);
  assert.equal(keeper.state('1.2.3.4').lastLog, 'last words');
  keeper.off();
});

test('waits without an ELF loader, and Stop does not restart', async () => {
  const { ps5, keeper } = fake();
  keeper.keep('1.2.3.4', true);
  await keeper.tick();
  Object.assign(ps5, { running: false, loader: false });
  for (let i = 0; i < 4; i++) await keeper.tick();
  assert.equal(ps5.launches, 0);
  Object.assign(ps5, { running: true, loader: true });
  await keeper.tick();
  assert.equal(await keeper.stop('1.2.3.4'), true);
  for (let i = 0; i < 3; i++) await keeper.tick();
  assert.equal(ps5.launches, 0);
  assert.equal(keeper.state('1.2.3.4').keep, false);
});

test('gives up after five starts in an hour', async () => {
  const { ps5, keeper } = fake();
  ps5.running = false; ps5.works = false;
  keeper.keep('1.2.3.4', true);
  for (let i = 0; i < 40; i++) await keeper.tick();
  assert.equal(ps5.launches, 5);
  assert.equal(keeper.state('1.2.3.4').keep, false);
});

test('reads the stop port and whether a key is set', () => {
  assert.deepEqual(worker.parseConfig('workerKey=abc\r\nkillPort=9999\r\n'), { killPort: 9999, hasKey: true });
  assert.deepEqual(worker.parseConfig('workerKey=changeme'), { killPort: 8088, hasKey: false });
});
