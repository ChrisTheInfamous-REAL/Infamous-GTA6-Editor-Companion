// GarlicWorker (earthonion/garlic-worker) on a jailbroken PS5: status, start, stop, log and keep-running.
const DATA = '/data/garlic';
const KILL_PORT = 8088, LOADER_PORT = 9021;
const NAME = /^garlic[-_ ]?worker(?!.*ps4)/i;
const LOG_BYTES = 16 * 1024;

function parseConfig(text) {
  const values = {};
  for (const line of String(text).split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0 && !/^[#;]/.test(line)) values[line.slice(0, at)] = line.slice(at + 1).trim();
  }
  const port = Number(values.killPort);
  return { killPort: Number.isInteger(port) && port > 0 && port < 65536 ? port : KILL_PORT,
    hasKey: Boolean(values.workerKey) && !['changeme', 'PASTE_YOUR_WORKER_KEY_HERE'].includes(values.workerKey) };
}

// The key stays on the console; only whether one is set leaves this function.
function readConfig(jb, host, ftpPort) {
  return jb.withFtp(host, ftpPort, async ftp => parseConfig(await ftp.tail(`${DATA}/config.ini`, 4096)));
}

function readLog(jb, host, ftpPort) {
  return jb.withFtp(host, ftpPort, async ftp => {
    const lines = (await ftp.tail(`${DATA}/log.txt`, LOG_BYTES)).split(/\r?\n/);
    // Never show a key, should a worker build ever log one.
    return lines.slice(-80).join('\n').replace(/(workerKey=|"key":"|X-Worker-Key: )[^\s"]+/g, '$1(hidden)').trim();
  });
}

/*
 * Watches one console and relaunches the worker when it stops.
 *   probe(host)  -> { running, loader }
 *   launch(host) -> sends the payload
 *   log(host)    -> the end of the worker's log, or '' when it cannot be read
 *   send(host)   -> asks the running worker to exit
 */
function createKeeper({ probe, launch, log, send, now = Date.now, every = 15000, limit = 5,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let keep = false, host = '', timer = null, misses = 0, up = false, waiting = false, restarts = [], events = [], lastLog = '';
  let queue = Promise.resolve();
  // One thing at a time, so a check can never start a second copy during a manual start or stop.
  const locked = action => { const result = queue.then(action); queue = result.catch(() => {}); return result; };
  const note = (text, kind) => { events = [{ at: now(), text, kind }, ...events].slice(0, 30); };

  function off() {
    keep = false;
    clearInterval(timer);
    timer = null;
  }

  async function settle() {
    for (let attempt = 0; attempt < 20; attempt++) {
      if ((await probe(host)).running) return true;
      await wait(500);
    }
    return false;
  }

  async function check() {
    if (!keep) return;
    const found = await probe(host);
    if (found.running) {
      if (waiting) note('GarlicWorker is running.', 'on');
      up = true; waiting = false; misses = 0;
      return;
    }
    // Two misses in a row: the worker restarts itself briefly when it updates.
    if (++misses < 2) return;
    if (up) {
      up = false;
      lastLog = await log(host).catch(() => '');
      note('GarlicWorker stopped.', 'down');
    }
    if (!found.loader) {
      if (!waiting) note('Waiting for the PS5’s ELF loader. It may be asleep, off or need the jailbreak run again.', 'down');
      waiting = true;
      return;
    }
    restarts = restarts.filter(at => now() - at < 3600000);
    if (restarts.length >= limit) {
      off();
      note(`Keep running turned off after ${limit} starts in an hour. Check the log for the cause.`, 'down');
      return;
    }
    restarts.push(now());
    waiting = false;
    try {
      await launch(host);
      up = await settle();
      note(up ? 'Started GarlicWorker.' : 'Sent GarlicWorker, but it did not stay running.', up ? 'on' : 'down');
      // Give a failed start time before trying again.
      misses = up ? 0 : -2;
    } catch (error) { note(`Could not start GarlicWorker: ${error.message}`, 'down'); misses = -2; }
  }

  function tick() { return locked(check).catch(error => note(error.message, 'down')); }

  return {
    tick,
    off,
    keep(target, enabled) {
      if (!enabled) { off(); return; }
      if (keep && target === host) return;
      off();
      if (target !== host) { up = false; restarts = []; lastLog = ''; }
      host = target; keep = true; misses = 1; waiting = false;
      timer = setInterval(tick, every);
      timer.unref?.();
      tick();
    },
    start: target => locked(async () => {
      if ((await probe(target)).running) return 'running';
      await launch(target);
      host = target; misses = 0; restarts = [];
      up = await settle();
      note(up ? 'Started GarlicWorker.' : 'Sent GarlicWorker, but it did not stay running.', up ? 'on' : 'down');
      return up ? 'started' : 'failed';
    }),
    stop: target => { off(); return locked(async () => {
      if (!(await probe(target)).running) return true;
      await send(target);
      up = false;
      for (let attempt = 0; attempt < 10; attempt++) {
        if (!(await probe(target)).running) { note('You stopped GarlicWorker.'); return true; }
        await wait(500);
      }
      return false;
    }); },
    state: target => ({ keep: keep && target === host, events: target === host ? events : [], lastLog: target === host ? lastLog : '' }),
  };
}

module.exports = { NAME, KILL_PORT, LOADER_PORT, parseConfig, readConfig, readLog, createKeeper };
