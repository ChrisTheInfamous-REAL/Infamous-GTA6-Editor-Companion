// InfamousJB tab: console search, live status, payload sender and FTP save vault.
(() => {
  const $ = id => document.getElementById(id);
  const api = window.jbTools;
  if (!api || !$('jbPage')) return;
  const NAMES = { loader: 'ELF loader', ftp: 'FTP server', helper: 'Infamous Helper', keys: 'Transfer keys' };
  const POLL_MS = 3000, FULL_EVERY = 4; // Loader and key ports are touched less often.
  let saves = [], users = {}, games = {}, busy = false, state = {}, tick = 0, generation = 0, polling = false, searched = false;
  const host = () => $('jbHost').value.trim();
  const validHost = value => /^(\d{1,3}\.){3}\d{1,3}$/.test(value) && value.split('.').every(part => Number(part) <= 255);
  const status = text => { $('jbStatus').textContent = text; };
  const reason = error => String(error?.message || error).replace(/^Error invoking remote method .*?: (?:Error: )?/, '');
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  function feed(text, kind) {
    $('jbFeed').querySelector('.empty')?.remove();
    const item = element('li', undefined, kind);
    item.append(element('time', new Date().toLocaleTimeString()), text);
    $('jbFeed').prepend(item);
    while ($('jbFeed').children.length > 40) $('jbFeed').lastChild.remove();
  }

  function paint(service, up, detail) {
    const tile = $('jbPage').querySelector(`[data-service="${service}"]`);
    const next = up === null ? 'off' : up ? 'on' : 'down';
    tile.dataset.state = next;
    tile.querySelector('strong').textContent = up === null ? 'Waiting' : up ? 'Online' : 'Offline';
    if (detail) tile.querySelector('small').textContent = detail;
  }

  function summary() {
    const online = Object.values(state).some(Boolean);
    $('jbSigil').dataset.state = online ? 'on' : 'off';
    $('jbLink').textContent = !host() ? 'No console linked yet.' : online ? `Linked to ${host()}` : `No answer from ${host()}`;
  }

  async function poll() {
    if (polling || document.hidden || !$('jbPage').getClientRects().length || !validHost(host())) return;
    polling = true;
    const current = generation, address = host();
    try {
      const result = await api.status(address, tick++ % FULL_EVERY === 0);
      if (current !== generation) return;
      const found = { ftp: Boolean(result.ftpPort), helper: result.helper };
      if ('loader' in result) Object.assign(found, { loader: result.loader, keys: result.keys });
      for (const [service, up] of Object.entries(found)) {
        if (service in state && state[service] !== up) feed(`${NAMES[service]} ${up ? 'came online' : 'stopped'}`, up ? 'on' : 'down');
        else if (!(service in state) && up) feed(`${NAMES[service]} is online`, 'on');
        state[service] = up;
        paint(service, up, service === 'ftp' && result.ftpPort ? `Port ${result.ftpPort}` : '');
      }
      summary();
      if ('loader' in result) document.dispatchEvent(new Event('jb-refresh'));
      if (!searched && !busy && !Object.values(state).some(Boolean)) search();
    } catch (error) { if (current === generation) status(reason(error)); }
    finally { polling = false; }
  }

  // The JB address is shared with the helper address the rest of the app uses.
  function shareHost() {
    const input = $('oracleHost');
    if (!validHost(host()) || input.value === host()) return;
    input.value = host(); input.dispatchEvent(new Event('input'));
  }
  function useHost(value) {
    $('jbHost').value = value;
    localStorage.setItem('infJbHost', host());
    generation++; tick = 0; state = {}; saves = []; users = {}; games = {}; fillUsers(); render();
    document.dispatchEvent(new Event('jb-host-changed'));
    for (const service of Object.keys(NAMES)) paint(service, null);
    summary(); shareHost(); poll();
  }

  function showFound(consoles) {
    $('jbFound').hidden = consoles.length < 2;
    $('jbFound').replaceChildren(...consoles.map(item => {
      const button = element('button', `${item.host}${item.helper ? ' · helper' : item.loader ? ' · loader' : ' · FTP only'}`);
      button.type = 'button';
      button.addEventListener('click', () => { useHost(item.host); $('jbFound').hidden = true; });
      return button;
    }));
  }
  async function search() {
    searched = true;
    $('jbScan').disabled = true; $('jbScan').textContent = 'Searching…';
    status('Searching your network for a jailbroken PS5…');
    try {
      const consoles = await api.scan();
      showFound(consoles);
      if (!consoles.length) status('No jailbroken PS5 found. Start your ELF loader, check both are on the same network, or type the IP.');
      else {
        // Keep the current console if it is still there.
        const chosen = consoles.find(item => item.host === host()) || consoles[0];
        useHost(chosen.host);
        feed(`Found PS5 at ${chosen.host}`);
        status(consoles.length > 1 ? `Found ${consoles.length} devices. Linked ${chosen.host}; pick another below if needed.` : `Found your PS5 at ${chosen.host}.`);
      }
    } catch (error) { status(reason(error)); }
    $('jbScan').disabled = busy; $('jbScan').textContent = 'Find my PS5';
  }

  async function run(working, action) {
    if (busy) return;
    busy = true; status(working);
    const lock = locked => { for (const button of $('jbPage').querySelectorAll('button:not([data-tab])')) button.disabled = locked; };
    lock(true);
    try { status(await action() || 'Canceled.'); }
    catch (error) { status(reason(error)); }
    finally { busy = false; lock(false); document.dispatchEvent(new Event('jb-idle')); tick = 0; poll(); }
  }

  const sizeText = size => size < 1048576 ? `${(size / 1024).toFixed(0)} KB` : size < 1073741824
    ? `${(size / 1048576).toFixed(1)} MB` : `${(size / 1073741824).toFixed(2)} GB`;
  const gameName = save => games[save.title]?.name || 'Unknown game';
  const describe = save => `${gameName(save)} · ${save.name} (${users[save.user]})`;
  const backup = save => run(`Backing up ${describe(save)}…`, async () => {
    const folder = await api.backup(host(), save);
    feed(`Backed up ${describe(save)}`);
    return `Backed up to ${folder}`;
  });
  const replace = save => run(`Replacing ${describe(save)}…`, async () => {
    const copy = await api.replace(host(), save);
    if (copy) feed(`Replaced ${describe(save)}`);
    return copy && `Replaced. The original is in ${copy}`;
  });

  function fillUsers() {
    $('jbUser').replaceChildren(new Option('All users', ''), ...Object.entries(users).map(([id, name]) => new Option(name, id)));
  }

  function gameCard(list, open) {
    const first = list[0], card = element('details', undefined, 'jb-game');
    card.open = open;
    const heading = element('summary'), icon = games[first.title]?.icon;
    if (icon) { const image = element('img'); image.src = icon; image.alt = ''; heading.append(image); }
    else heading.append(element('span', first.platform.toUpperCase(), 'jb-noicon'));
    const label = element('span', gameName(first));
    label.append(element('small', `${first.title} · ${first.platform.toUpperCase()} · ${list.length} save${list.length > 1 ? 's' : ''}`));
    heading.append(label);
    card.append(heading, ...list.map(save => {
      const row = element('div', undefined, 'jb-row-item'), name = element('span', save.name);
      name.append(element('small', sizeText(save.size)));
      row.append(name);
      for (const [text, action] of [['Back up', backup], ['Replace…', replace]]) {
        const button = element('button', text);
        button.type = 'button'; button.disabled = busy;
        button.addEventListener('click', () => action(save));
        row.append(button);
      }
      return row;
    }));
    return card;
  }

  function render() {
    const wanted = $('jbFilter').value.trim().toLowerCase(), platform = $('jbPlatform').value, user = $('jbUser').value;
    const grouped = new Map();
    for (const save of saves) {
      if ((platform && save.platform !== platform) || (user && save.user !== user)
          || !`${gameName(save)} ${save.title} ${save.name}`.toLowerCase().includes(wanted)) continue;
      if (!grouped.has(save.user)) grouped.set(save.user, new Map());
      const titles = grouped.get(save.user);
      if (!titles.has(save.title)) titles.set(save.title, []);
      titles.get(save.title).push(save);
    }
    const nodes = [];
    for (const [id, titles] of grouped) {
      const heading = element('h4', users[id], 'jb-user');
      heading.append(element('small', `${titles.size} game${titles.size > 1 ? 's' : ''}`));
      const sorted = [...titles.values()].sort((a, b) => gameName(a[0]).localeCompare(gameName(b[0])));
      nodes.push(heading, ...sorted.map(list => gameCard(list, Boolean(wanted))));
    }
    $('jbRows').replaceChildren(...(nodes.length ? nodes : [element('div',
      saves.length ? 'No save matches your search.' : 'Send InfamousFTP to your PS5, then click Load saves.', 'jb-empty')]));
  }

  $('jbHost').value = localStorage.getItem('infJbHost') || $('oracleHost').value;
  $('jbHost').addEventListener('change', () => useHost(host()));
  document.querySelector('.nav-item[data-page="jb"]').addEventListener('click', () => {
    if (!host()) $('jbHost').value = $('oracleHost').value;
    $('jbUseHelper').checked = !$('useRemoteOracle').checked;
    tick = 0; summary();
    // The page becomes visible after this handler.
    setTimeout(() => { if (!host() && !searched) search(); else poll(); }, 0);
  });
  $('jbUseHelper').addEventListener('change', () => {
    shareHost();
    $('useRemoteOracle').checked = !$('jbUseHelper').checked;
    $('useRemoteOracle').dispatchEvent(new Event('change'));
  });
  $('jbScan').addEventListener('click', search);
  $('jbFilter').addEventListener('input', render);
  $('jbPlatform').addEventListener('change', render);
  $('jbUser').addEventListener('change', render);
  $('jbList').addEventListener('click', () => run('Reading saves and game names…', async () => {
    saves = []; render();
    const result = await api.saves(host());
    ({ saves, users, games } = result);
    fillUsers(); render();
    return `${saves.length} saves found.`;
  }));
  $('jbBackups').addEventListener('click', () => run('Opening backups…', async () => {
    await api.openBackups();
    return 'Opened your backups folder. To restore one, use Replace and pick the file from it.';
  }));
  for (const tab of document.querySelectorAll('#jbPage [data-tab]')) tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('#jbPage [data-tab]')) other.setAttribute('aria-selected', String(other === tab));
    for (const panel of document.querySelectorAll('#jbPage [data-panel]')) panel.hidden = panel.dataset.panel !== tab.dataset.tab;
    document.dispatchEvent(new CustomEvent('jb-tab', { detail: tab.dataset.tab }));
  });
  window.infJb = { api, host, run, feed, element, sizeText, isBusy: () => busy, valid: () => validHost(host()) };
  render();
  setInterval(poll, POLL_MS);
})();
