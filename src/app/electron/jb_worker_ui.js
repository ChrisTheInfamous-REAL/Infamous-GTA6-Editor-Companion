// InfamousJB, GarlicWorker tab. Watching and restarting happen in the main process.
(() => {
  const jb = window.infJb;
  if (!jb?.api.workerState) return;
  const $ = id => document.getElementById(id);
  const api = jb.api;
  let checking = false, readingLog = false, shownStop = '', changes = 0;
  const wantKeep = () => localStorage.getItem('infGarlicKeep') === '1';
  const setKeep = on => { localStorage.setItem('infGarlicKeep', on ? '1' : '0'); $('jbWorkerKeep').checked = on; };
  const wantLiveLog = () => localStorage.getItem('infGarlicLiveLog') === '1';
  const setLiveLog = on => {
    localStorage.setItem('infGarlicLiveLog', on ? '1' : '0');
    const el = $('jbWorkerLiveLog');
    if (el) el.checked = on;
  };
  const visible = () => $('jbWorkerState').getClientRects().length > 0;

  // The saved choice is handed to the keeper once per start and console; after that the keeper decides.
  let apply = wantKeep();

  async function refresh() {
    if (checking || !jb.valid() || (!visible() && !wantKeep())) return;
    checking = true;
    const address = jb.host(), before = changes;
    try {
      const state = await api.workerState(address);
      if (address !== jb.host() || before !== changes) return;
      // It turns itself off after too many starts, or when stopped from Payloads.
      if (apply) { apply = false; await api.workerKeep(address, true); state.keep = true; }
      else if (state.keep !== wantKeep()) setKeep(state.keep);
      $('jbWorkerGet').hidden = Boolean(state.file);
      $('jbWorkerState').textContent = state.running ? `Running on ${address}${state.keep ? ' · kept running' : ''}`
        : state.loader ? 'Stopped. The ELF loader is ready.' : 'Not running, and the ELF loader does not answer.';
      $('jbWorkerEvents').replaceChildren(...state.events.map(item => {
        const row = jb.element('li', undefined, item.kind);
        row.append(jb.element('time', new Date(item.at).toLocaleTimeString()), item.text);
        return row;
      }));
      if (state.lastLog && state.lastLog !== shownStop) {
        shownStop = state.lastLog;
        $('jbWorkerLogTitle').textContent = 'Log from the last stop';
        $('jbWorkerLog').textContent = state.lastLog;
      }
    } catch (error) { $('jbWorkerState').textContent = String(error.message || error); }
    finally { checking = false; }
  }

  async function readLog(silent = false) {
    if (readingLog || !jb.valid()) return;
    readingLog = true;
    const runFetch = async () => {
      const address = jb.host();
      const found = await api.workerDetails(address);
      if (address !== jb.host()) return '';
      if (!found) return silent ? '' : 'No FTP server found. Launch InfamousFTP from Payloads first.';
      const logEl = $('jbWorkerLog');
      const nextText = found.log || 'No log yet. GarlicWorker writes it the first time it runs.';
      const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 28;
      $('jbWorkerLogTitle').textContent = silent ? `Worker log · updated ${new Date().toLocaleTimeString()}` : 'Worker log';
      if (logEl.textContent !== nextText) {
        logEl.textContent = nextText;
        if (atBottom || !silent) logEl.scrollTop = logEl.scrollHeight;
      }
      return found.hasKey ? 'Log read.' : 'Log read. No worker key is set in /data/garlic/config.ini, so it cannot take jobs.';
    };
    try {
      if (silent) { await runFetch().catch(() => {}); }
      else { await jb.run('Reading the worker log…', runFetch); }
    } finally { readingLog = false; }
  }

  const act = (working, action) => async () => {
    if (!jb.valid()) { $('jbWorkerState').textContent = 'Enter your PS5’s IP first.'; return; }
    await jb.run(working, action);
    refresh();
  };
  $('jbWorkerStart').addEventListener('click', act('Starting GarlicWorker…', async () => {
    const result = await api.workerStart(jb.host());
    return { running: 'GarlicWorker is already running.', started: 'GarlicWorker started.',
      failed: 'GarlicWorker was sent but is not running. Read the log.' }[result];
  }));
  $('jbWorkerStop').addEventListener('click', act('Stopping GarlicWorker…', async () => {
    changes++; apply = false; setKeep(false);
    return await api.workerStop(jb.host()) ? 'GarlicWorker is stopped.' : 'GarlicWorker did not stop.';
  }));
  $('jbWorkerGet').addEventListener('click', act('Downloading GarlicWorker from its official releases…', async () => {
    await api.workerGet();
    document.dispatchEvent(new Event('jb-refresh'));
    return 'GarlicWorker added to your payloads.';
  }));
  $('jbWorkerRead').addEventListener('click', () => { if (jb.valid()) readLog(false); });
  $('jbWorkerLiveLog')?.addEventListener('change', () => {
    const on = $('jbWorkerLiveLog').checked;
    setLiveLog(on);
    if (on && visible() && jb.valid()) readLog(true);
  });
  $('jbWorkerKeep').addEventListener('change', async () => {
    const on = $('jbWorkerKeep').checked;
    if (on && !jb.valid()) { setKeep(false); $('jbWorkerState').textContent = 'Enter your PS5’s IP first.'; return; }
    changes++; apply = false; setKeep(on);
    if (jb.valid()) await api.workerKeep(jb.host(), on);
    refresh();
  });
  document.addEventListener('jb-tab', event => {
    if (event.detail === 'worker') {
      refresh();
      if (wantLiveLog() && jb.valid()) readLog(true);
    }
  });
  document.addEventListener('jb-host-changed', () => {
    shownStop = ''; changes++; apply = wantKeep();
    $('jbWorkerLogTitle').textContent = 'Worker log';
    $('jbWorkerLog').textContent = 'Click Read log. This needs InfamousFTP running on the PS5.';
    refresh();
  });
  setKeep(wantKeep());
  setLiveLog(wantLiveLog());
  refresh();
  setInterval(() => {
    refresh();
    if (wantLiveLog() && visible() && jb.valid()) readLog(true);
  }, 5000);
})();
