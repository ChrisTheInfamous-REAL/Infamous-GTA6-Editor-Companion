// InfamousJB tab: console search, live status, payload sender, Garlic SaveMgr & FTP save manager.
(() => {
  const $ = id => document.getElementById(id);
  const api = window.jbTools;
  if (!api || !$('jbPage')) return;
  const NAMES = { loader: 'ELF loader', savemgr: 'Garlic SaveMgr', ftp: 'FTP server', helper: 'Infamous Helper', keys: 'Transfer keys' };
  const POLL_MS = 3000, FULL_EVERY = 4; // Loader and key ports are touched less often.
  let saves = [], users = {}, games = {}, saveSource = '', busy = false, state = {}, tick = 0, generation = 0, polling = false, searched = false;
  let mountedSave = null;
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
    if (!tile) return;
    const next = up === null ? 'off' : up ? 'on' : 'down';
    tile.dataset.state = next;
    tile.querySelector('strong').textContent = up === null ? 'Waiting' : up ? 'Online' : 'Offline';
    if (detail) tile.querySelector('small').textContent = detail;
  }

  function updateSaveSourceBadge() {
    const pill = $('jbSaveSource');
    if (!pill) return;
    if (saveSource === 'savemgr' || state.savemgr) {
      pill.textContent = 'Garlic SaveMgr · Port 8082';
      pill.className = 'jb-mode-pill is-savemgr';
    } else if (saveSource === 'ftp' || state.ftp) {
      pill.textContent = 'FTP Fallback';
      pill.className = 'jb-mode-pill is-ftp';
    } else {
      pill.textContent = 'Idle';
      pill.className = 'jb-mode-pill';
    }
    const addBar = $('jbAddBar');
    if (addBar) {
      const canAdd = Boolean(state.savemgr || saveSource === 'savemgr');
      for (const btn of addBar.querySelectorAll('button')) btn.disabled = busy || !canAdd;
    }
  }

  function summary() {
    const online = Object.values(state).some(Boolean);
    $('jbSigil').dataset.state = online ? 'on' : 'off';
    $('jbLink').textContent = !host() ? 'No console linked yet.' : online ? `Linked to ${host()}` : `No answer from ${host()}`;
    updateSaveSourceBadge();
  }

  async function poll() {
    if (polling || document.hidden || !$('jbPage').getClientRects().length || !validHost(host())) return;
    polling = true;
    const current = generation, address = host();
    try {
      const result = await api.status(address, tick++ % FULL_EVERY === 0);
      if (current !== generation) return;
      const found = { savemgr: Boolean(result.savemgr), ftp: Boolean(result.ftpPort), helper: result.helper };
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
    generation++; tick = 0; state = {}; saves = []; users = {}; games = {}; saveSource = ''; fillUsers(); render();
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
    finally { busy = false; lock(false); updateSaveSourceBadge(); document.dispatchEvent(new Event('jb-idle')); tick = 0; poll(); }
  }

  const sizeText = size => !size ? '' : size < 1048576 ? `${(size / 1024).toFixed(0)} KB` : size < 1073741824
    ? `${(size / 1048576).toFixed(1)} MB` : `${(size / 1073741824).toFixed(2)} GB`;
  const gameName = save => save.titleName || games[save.title]?.name || 'Unknown game';
  const describe = save => `${gameName(save)} · ${save.name} (${users[save.user] || save.user})`;

  function activeUid() {
    const selected = $('jbUser').value;
    if (selected) return selected;
    const keys = Object.keys(users);
    if (keys.length === 1) return keys[0];
    if (keys.length > 1) throw new Error('Pick a specific PS5 user in the user dropdown above before adding a save.');
    throw new Error('Click Load saves first so we know which PS5 user profile to install into.');
  }

  async function reloadSaves() {
    const result = await api.saves(host());
    ({ saves, users, games } = result);
    saveSource = result.source || 'ftp';
    fillUsers();
    render();
    updateSaveSourceBadge();
    return `${saves.length} saves loaded via ${saveSource === 'savemgr' ? 'Garlic SaveMgr' : 'FTP'}.`;
  }

  const backup = save => run(`Downloading ${describe(save)}…`, async () => {
    const folder = await api.backup(host(), save);
    if (!folder) return null;
    feed(`Downloaded ${describe(save)} (encrypted)`);
    return `Downloaded to ${folder}`;
  });
  // All of one game's saves, even ones the search box is hiding.
  const backupAll = first => {
    const list = saves.filter(save => save.user === first.user && save.title === first.title && save.platform === first.platform);
    const what = `${list.length} save${list.length > 1 ? 's' : ''} for ${gameName(first)} (${users[first.user] || first.user})`;
    return run(`Downloading ${what}…`, async () => {
      const folder = await api.backupAll(host(), list);
      if (!folder) return null;
      feed(`Downloaded ${what} (encrypted)`);
      return `Downloaded ${what} to ${folder}`;
    });
  };
  const backupDec = save => run(`Exporting decrypted ZIP for ${describe(save)}…`, async () => {
    const file = await api.backupDec(host(), save);
    if (!file) return null;
    feed(`Exported decrypted ZIP for ${describe(save)}`);
    return `Decrypted ZIP saved to ${file}`;
  });
  const pullToVault = save => run(`Pulling ${describe(save)} to Local Save Vault…`, async () => {
    const res = await api.pullToVault(host(), save);
    feed(`Pulled ${describe(save)} into Save Vault`, 'on');
    return `Imported into Local Save Vault (${res?.record?.name || save.name}). Open Save vault or GTA VI Studio to edit it.`;
  });
  const dumpUsb = save => run(`Dumping ${describe(save)} to PS5 USB…`, async () => {
    await api.dumpUsb(host(), save.idx);
    feed(`Dumped ${describe(save)} to USB`);
    return `Dumped ${save.name} to connected PS5 USB drive.`;
  });
  const importUsb = save => run(`Importing USB save ${describe(save)} to PS5…`, async () => {
    const uid = activeUid();
    const res = await api.importUsbSave(host(), save.idx, uid);
    if (!res) return null;
    feed(`Imported USB save ${save.name} to ${users[uid] || uid}`, 'on');
    await reloadSaves();
    return `Imported ${save.name} to ${users[uid] || uid}.`;
  });
  const deleteSave = save => run(`Deleting ${describe(save)}…`, async () => {
    const ok = await api.deleteSave(host(), save);
    if (!ok) return null;
    feed(`Deleted ${describe(save)}`, 'down');
    await reloadSaves();
    return `Deleted ${save.name} from disk and savedata.db.`;
  });
  const replace = save => run(`Replacing ${describe(save)}…`, async () => {
    const copy = await api.replace(host(), save);
    if (copy) feed(`Replaced ${describe(save)}`);
    return copy && `Replaced. The original is in ${copy}`;
  });

  const backupTitle = (titleId, uid, decrypted) => run(`Exporting all ${titleId} saves (${decrypted ? 'decrypted' : 'encrypted'})…`, async () => {
    const dest = await api.backupTitle(host(), titleId, uid, decrypted);
    if (!dest) return null;
    feed(`Downloaded all ${titleId} saves (${decrypted ? 'decrypted' : 'encrypted'})`);
    return `Whole-title backup saved to ${dest}`;
  });
  const dumpTitleUsb = (titleId, uid) => run(`Dumping all ${titleId} saves to PS5 USB…`, async () => {
    await api.dumpTitleUsb(host(), titleId, uid, false);
    feed(`Dumped all ${titleId} saves to USB`);
    return `Dumped all ${titleId} saves to connected PS5 USB drive.`;
  });
  const deleteTitle = (titleId, uid, isUsb) => run(`Deleting all ${titleId} saves…`, async () => {
    const ok = await api.deleteTitle(host(), titleId, uid, isUsb);
    if (!ok) return null;
    feed(`Deleted all saves for ${titleId}`, 'down');
    await reloadSaves();
    return `Deleted all saves for ${titleId}.`;
  });

  // ---- Mounted Save Inspector dialog ----
  function renderMountFiles(files) {
    const wrap = $('jbMountFiles');
    if (!wrap) return;
    if (!files?.length) {
      wrap.replaceChildren(element('div', 'No files found inside this save.', 'jb-empty'));
      return;
    }
    wrap.replaceChildren(...files.map(entry => {
      const name = typeof entry === 'string' ? entry : (entry.name || entry.path || '');
      const size = typeof entry === 'object' ? Number(entry.size || 0) : 0;
      const row = element('div', undefined, 'jb-row-item');
      const label = element('span', name);
      if (size) label.append(element('small', sizeText(size)));
      row.append(label);
      const dl = element('button', 'Download');
      dl.type = 'button';
      dl.addEventListener('click', async () => {
        $('jbMountStatus').textContent = `Downloading ${name}…`;
        try {
          const dest = await api.saveFileDownload(host(), name);
          $('jbMountStatus').textContent = dest ? `Saved to ${dest}` : 'Canceled.';
        } catch (err) { $('jbMountStatus').textContent = reason(err); }
      });
      const rep = element('button', 'Replace…');
      rep.type = 'button';
      rep.addEventListener('click', async () => {
        $('jbMountStatus').textContent = `Replacing ${name}…`;
        try {
          const res = await api.saveFileUpload(host(), name);
          if (res) {
            renderMountFiles(res.files);
            $('jbMountStatus').textContent = `Replaced ${name} inside the mounted save.`;
            feed(`Replaced ${name} in ${mountedSave?.name || 'mounted save'}`);
          } else $('jbMountStatus').textContent = 'Canceled.';
        } catch (err) { $('jbMountStatus').textContent = reason(err); }
      });
      const del = element('button', 'Delete', 'jb-danger');
      del.type = 'button';
      del.addEventListener('click', async () => {
        $('jbMountStatus').textContent = `Deleting ${name}…`;
        try {
          const res = await api.saveFileDelete(host(), name);
          if (res) {
            renderMountFiles(res.files);
            $('jbMountStatus').textContent = `Deleted ${name}.`;
          } else $('jbMountStatus').textContent = 'Canceled.';
        } catch (err) { $('jbMountStatus').textContent = reason(err); }
      });
      row.append(dl, rep, del);
      return row;
    }));
  }

  const mountAndBrowse = save => run(`Mounting ${describe(save)}…`, async () => {
    const res = await api.mountSave(host(), save.idx);
    mountedSave = save;
    const dlg = $('jbMountDialog');
    const info = res.info || {};
    $('jbMountTitle').textContent = `${info.main_title || gameName(save)} — ${save.name}`;
    const parts = [
      info.title_id || save.title,
      info.dir_name || save.dir || save.name,
      info.sub_title || '',
      info.account_id ? `Account ${info.account_id}` : '',
      `${(res.files || []).length} file${(res.files || []).length === 1 ? '' : 's'}`,
    ].filter(Boolean);
    $('jbMountMeta').textContent = parts.join(' · ');
    const img = $('jbMountIcon');
    if (res.icon) { img.src = res.icon; img.hidden = false; } else { img.hidden = true; }
    $('jbMountStatus').textContent = info.sfo_zeroed ? 'Note: param.sfo is zeroed on this save.' : 'Mounted read/write on PS5. Changes apply immediately.';
    renderMountFiles(res.files || []);
    if (!dlg.open) dlg.showModal();
    feed(`Mounted ${describe(save)}`, 'on');
    return `Mounted ${save.name} (${(res.files || []).length} files).`;
  });

  $('jbMountAddFile')?.addEventListener('click', async () => {
    $('jbMountStatus').textContent = 'Uploading file(s) to mounted save…';
    try {
      const res = await api.saveFileUpload(host(), '');
      if (res) {
        renderMountFiles(res.files);
        $('jbMountStatus').textContent = `Added ${res.count} file(s) to mounted save.`;
      } else $('jbMountStatus').textContent = 'Canceled.';
    } catch (err) { $('jbMountStatus').textContent = reason(err); }
  });
  $('jbMountDecZip')?.addEventListener('click', async () => {
    if (!mountedSave) return;
    $('jbMountStatus').textContent = 'Exporting decrypted ZIP…';
    try {
      const file = await api.backupDec(host(), mountedSave);
      $('jbMountStatus').textContent = file ? `Saved decrypted ZIP to ${file}` : 'Canceled.';
    } catch (err) { $('jbMountStatus').textContent = reason(err); }
  });
  $('jbMountPullVault')?.addEventListener('click', async () => {
    if (!mountedSave) return;
    $('jbMountStatus').textContent = 'Pulling decrypted save into Local Save Vault…';
    try {
      const res = await api.pullToVault(host(), mountedSave);
      $('jbMountStatus').textContent = `Imported into Local Save Vault (${res?.record?.name || mountedSave.name}).`;
    } catch (err) { $('jbMountStatus').textContent = reason(err); }
  });
  async function closeMountDialog() {
    const dlg = $('jbMountDialog');
    if (dlg?.open) dlg.close();
    if (mountedSave && validHost(host())) {
      mountedSave = null;
      await api.unmountSave(host()).catch(() => {});
    }
  }
  $('jbMountClose')?.addEventListener('click', closeMountDialog);
  $('jbMountDialog')?.addEventListener('cancel', () => { closeMountDialog(); });

  function fillUsers() {
    const prev = $('jbUser').value;
    $('jbUser').replaceChildren(new Option('All users', ''), ...Object.entries(users).map(([id, name]) => new Option(`${name} (${id})`, id)));
    if (prev && users[prev]) $('jbUser').value = prev;
  }

  function gameCard(list, open) {
    const first = list[0], card = element('details', undefined, 'jb-game');
    const isSaveMgr = first.source === 'savemgr';
    card.open = open;
    const heading = element('summary');
    const headRow = element('div', undefined, 'jb-game-head-row');
    const infoWrap = element('div', undefined, 'jb-game-head-info');
    const icon = games[first.title]?.icon;
    if (icon) { const image = element('img'); image.src = icon; image.alt = ''; infoWrap.append(image); }
    else infoWrap.append(element('span', first.platform.toUpperCase(), 'jb-noicon'));
    const label = element('span', gameName(first));
    label.append(element('small', `${first.title} · ${first.platform.toUpperCase()} · ${list.length} save${list.length > 1 ? 's' : ''}`));
    infoWrap.append(label);
    headRow.append(infoWrap);

    if (isSaveMgr && first.user && !first.backup) {
      const actions = element('div', undefined, 'jb-game-actions');
      const addTitleBtn = (text, fn, cls = '') => {
        const b = element('button', text, cls);
        b.type = 'button'; b.disabled = busy;
        b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
        actions.append(b);
      };
      if (!first.usb) {
        addTitleBtn('Download All (Enc)…', () => backupTitle(first.title, first.user, false));
        addTitleBtn('Download All (Dec)…', () => backupTitle(first.title, first.user, true));
        addTitleBtn('USB Dump', () => dumpTitleUsb(first.title, first.user));
      }
      addTitleBtn('Delete All', () => deleteTitle(first.title, first.user, first.usb), 'jb-danger');
      headRow.append(actions);
    } else if (!isSaveMgr) {
      const actions = element('div', undefined, 'jb-game-actions');
      const all = element('button', 'Download all…');
      all.type = 'button'; all.disabled = busy;
      all.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); backupAll(first); });
      actions.append(all);
      headRow.append(actions);
    }

    heading.append(headRow);
    card.append(heading, ...list.map(save => {
      const row = element('div', undefined, 'jb-row-item'), name = element('span', save.name);
      if (save.usb) name.append(element('em', 'USB', 'jb-tag is-usb'));
      if (save.backup) name.append(element('em', 'Backup', 'jb-tag is-bak'));
      const subParts = [save.dir && save.dir !== save.name ? save.dir : '', sizeText(save.size)].filter(Boolean);
      if (subParts.length) name.append(element('small', subParts.join(' · ')));
      row.append(name);

      const addBtn = (text, action, cls = '') => {
        const button = element('button', text, cls);
        button.type = 'button'; button.disabled = busy;
        button.addEventListener('click', () => action(save));
        row.append(button);
      };
      if (save.source === 'savemgr') {
        addBtn('Mount & Browse', mountAndBrowse, 'jb-primary');
        addBtn('Pull to Vault', pullToVault);
        if (save.usb) {
          addBtn('Import to PS5', importUsb);
        } else {
          addBtn('Download (Enc)…', backup);
          addBtn('Download (Dec)…', backupDec);
          addBtn('USB', dumpUsb);
        }
        addBtn('Delete', deleteSave, 'jb-danger');
      } else {
        addBtn('Download…', backup);
        addBtn('Replace…', replace);
      }
      return row;
    }));
    return card;
  }

  function render() {
    const wanted = $('jbFilter').value.trim().toLowerCase();
    const platform = $('jbPlatform').value;
    const user = $('jbUser').value;
    const scope = $('jbScope')?.value || '';
    const grouped = new Map();
    for (const save of saves) {
      if (platform && save.platform !== platform) continue;
      if (user && save.user !== user) continue;
      if (scope === 'system' && (save.usb || save.backup)) continue;
      if (scope === 'usb' && !save.usb) continue;
      if (scope === 'backup' && !save.backup) continue;
      if (!`${gameName(save)} ${save.title} ${save.name} ${save.dir || ''}`.toLowerCase().includes(wanted)) continue;
      const groupKey = save.usb ? '__usb__' : (save.user || '__other__');
      if (!grouped.has(groupKey)) grouped.set(groupKey, new Map());
      const titles = grouped.get(groupKey);
      if (!titles.has(save.title)) titles.set(save.title, []);
      titles.get(save.title).push(save);
    }
    const nodes = [];
    for (const [id, titles] of grouped) {
      const titleText = id === '__usb__' ? 'USB Drives' : (users[id] || `User ${id}`);
      const heading = element('h4', titleText, 'jb-user');
      heading.append(element('small', `${titles.size} game${titles.size > 1 ? 's' : ''}`));
      const sorted = [...titles.values()].sort((a, b) => gameName(a[0]).localeCompare(gameName(b[0])));
      nodes.push(heading, ...sorted.map(list => gameCard(list, Boolean(wanted))));
    }
    $('jbRows').replaceChildren(...(nodes.length ? nodes : [element('div',
      saves.length ? 'No save matches your search.' : 'Click Launch SaveMgr (recommended for full save add/mount/decrypt) or send InfamousFTP, then click Load saves.', 'jb-empty')]));
  }

  $('jbHost').value = localStorage.getItem('infJbHost') || $('oracleHost').value;
  $('jbHost').addEventListener('change', () => useHost(host()));
  document.querySelector('.nav-item[data-page="jb"]').addEventListener('click', () => {
    if (!host()) $('jbHost').value = $('oracleHost').value;
    $('jbUseHelper').checked = !$('useRemoteOracle').checked;
    tick = 0; summary();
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
  $('jbScope')?.addEventListener('change', render);

  $('jbSaveMgrLaunch')?.addEventListener('click', () => run('Downloading / launching Garlic SaveMgr on PS5…', async () => {
    const res = await api.saveMgrStart(host());
    if (res?.running) {
      state.savemgr = true;
      paint('savemgr', true, 'Port 8082');
      feed('Garlic SaveMgr is online (port 8082)', 'on');
      return await reloadSaves();
    }
    return 'Sent garlic-savemgr.elf, but port 8082 did not answer yet. Check your PS5 ELF loader.';
  }));

  $('jbAddDecFolder')?.addEventListener('click', () => run('Adding decrypted save folder to PS5…', async () => {
    const uid = activeUid();
    const res = await api.addSaveDecrypted(host(), uid, 'folder');
    if (!res) return null;
    feed(`Installed decrypted save for ${users[uid] || uid}`, 'on');
    await reloadSaves();
    return `Installed ${res.imported?.length || 1} save(s) into savedata.db for ${users[uid] || uid}.`;
  }));

  $('jbAddDecZip')?.addEventListener('click', () => run('Adding decrypted save ZIP to PS5…', async () => {
    const uid = activeUid();
    const res = await api.addSaveDecrypted(host(), uid, 'zip');
    if (!res) return null;
    feed(`Installed ${res.imported?.length || 0}/${res.total || 0} save(s) from ZIP`, 'on');
    await reloadSaves();
    return `Installed ${res.imported?.length || 0} of ${res.total || 0} save(s) into savedata.db for ${users[uid] || uid}.`;
  }));

  $('jbAddEncPs5')?.addEventListener('click', () => run('Adding encrypted PS5 save…', async () => {
    const uid = activeUid();
    const res = await api.addSaveEncrypted(host(), uid, false);
    if (!res) return null;
    feed(`Installed encrypted PS5 save ${res.title_id || ''}/${res.dir_name || ''}`, 'on');
    await reloadSaves();
    return `Installed ${res.title_id || 'PS5 save'} / ${res.dir_name || ''} for ${users[uid] || uid}.`;
  }));

  $('jbAddEncPs4')?.addEventListener('click', () => run('Adding encrypted PS4 save…', async () => {
    const uid = activeUid();
    const res = await api.addSaveEncrypted(host(), uid, true);
    if (!res) return null;
    feed(`Installed encrypted PS4 save ${res.title_id || ''}/${res.dir_name || ''}`, 'on');
    await reloadSaves();
    return `Installed ${res.title_id || 'PS4 save'} / ${res.dir_name || ''} for ${users[uid] || uid}.`;
  }));

  $('jbList').addEventListener('click', () => run('Reading saves and game names…', async () => {
    saves = []; render();
    return await reloadSaves();
  }));
  $('jbBackups').addEventListener('click', () => run('Opening backups…', async () => {
    await api.openBackups();
    return 'Opened your backups folder.';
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
