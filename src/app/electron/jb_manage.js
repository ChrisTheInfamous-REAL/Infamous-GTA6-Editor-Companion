// InfamousJB file manager and payload manager.
(() => {
  const $ = id => document.getElementById(id);
  const jb = window.infJb;
  if (!jb) return;
  const { api, host, run, feed, element, sizeText } = jb;
  let tab = 'saves', folder = '/data', entries = [], naming = null, library = [], processes = null, loading = 0, updates = {}, checked = false;
  const selected = new Set();
  const join = name => `${folder === '/' ? '' : folder}/${name}`;
  const button = (text, action, className) => {
    const node = element('button', text, className);
    node.type = 'button'; node.addEventListener('click', action);
    return node;
  };
  const empty = text => element('div', text, 'jb-empty');

  // ---- Files ----
  const chosen = () => entries.filter(entry => selected.has(entry.name)).map(entry => ({ path: join(entry.name), directory: entry.directory }));
  function selectionState() {
    $('jbDownload').disabled = !selected.size;
    $('jbDelete').disabled = !selected.size;
    $('jbRename').disabled = selected.size !== 1;
    $('jbAll').checked = entries.length > 0 && selected.size === entries.length;
    $('jbCount').textContent = selected.size ? `${selected.size} selected` : `Items: ${entries.length}`;
  }
  function renderFiles(message) {
    const wanted = $('jbFileFilter').value.trim().toLowerCase();
    const rows = entries.filter(entry => entry.name.toLowerCase().includes(wanted)).map(entry => {
      const row = element('div', undefined, 'jb-row-item'), box = element('input');
      box.type = 'checkbox'; box.checked = selected.has(entry.name); box.setAttribute('aria-label', `Select ${entry.name}`);
      box.addEventListener('change', () => { if (box.checked) selected.add(entry.name); else selected.delete(entry.name); selectionState(); });
      const label = `${entry.directory ? '📁' : '📄'}  ${entry.name}`;
      row.append(box, entry.directory ? button(label, () => open(join(entry.name)), 'jb-open') : element('span', label),
        element('small', entry.directory ? '—' : sizeText(entry.size)));
      if (!entry.directory) row.append(button('Edit', () => edit(join(entry.name))));
      if (!entry.directory) row.append(button('Replace…', () => replace(join(entry.name))));
      return row;
    });
    $('jbFiles').replaceChildren(...(rows.length ? rows : [empty(message || 'This folder is empty.')]));
    selectionState();
  }
  async function open(path) {
    if (!jb.valid()) return renderFiles('Find your PS5 first.');
    const request = ++loading, address = host();
    entries = []; selected.clear(); closeName(); $('jbPath').value = path;
    renderFiles('Reading folder…');
    try {
      const result = await api.files(address, path);
      if (request !== loading) return;
      folder = result.path; entries = result.entries; $('jbPath').value = folder;
      renderFiles();
    } catch (error) {
      if (request === loading) renderFiles(String(error.message || error).replace(/^Error invoking remote method .*?: (?:Error: )?/, ''));
    }
  }
  function replace(target) {
    change('Replacing…', async () => {
      const result = await api.replaceFile(host(), target);
      if (!result) return null;
      feed(`Replaced ${target}`);
      return result.backup ? `Replaced. The original is in ${result.backup}` : 'Replaced. The original was too large to copy.';
    });
  }
  // ---- Editor ----
  let editing = null;
  const message = error => String(error?.message || error).replace(/^Error invoking remote method .*?: (?:Error: )?/, '');
  const typed = () => editing && $('jbEditorText').value !== editing.shown;
  const dirty = () => editing && (editing.changed || typed());
  const note = text => { $('jbEditorNote').textContent = text; };
  const hint = () => editing.mode === 'hex'
    ? 'Shown as hex bytes. Change the hex pairs; the letters on the right are only a preview.'
    : 'Ctrl+S saves. The previous version is copied to your backups.';
  function pageButtons() {
    if (!editing) return;
    $('jbFirst').disabled = $('jbPrev').disabled = editing.start === 0;
    $('jbNext').disabled = $('jbLast').disabled = editing.end >= editing.size;
  }
  function show(page) {
    const text = $('jbEditorText');
    text.value = page.content;
    Object.assign(editing, { start: page.start, end: page.end, size: page.size, shown: text.value });
    const whole = page.start === 0 && page.end === page.size;
    $('jbPages').hidden = whole;
    $('jbWhere').textContent = `${sizeText(page.start)} – ${sizeText(page.end)} of ${sizeText(page.size)}`;
    pageButtons();
    text.setSelectionRange(0, 0); text.scrollTop = 0; text.scrollLeft = 0;
  }
  // Keeps what was typed on this page before leaving it or saving.
  async function keep() {
    if (!typed()) return;
    const content = $('jbEditorText').value;
    const result = await api.editWrite(editing.id, { start: editing.start, end: editing.end, content });
    Object.assign(editing, { changed: result.changed, end: result.end, shown: content });
  }
  // One editor action at a time, with its errors shown inside the editor.
  function act(working, action) {
    if (!editing || jb.isBusy()) return;
    note(working);
    $('jbEditorText').readOnly = true;
    run(working, async () => {
      try { return await action(); }
      catch (error) { note(message(error)); throw error; }
      finally { $('jbEditorText').readOnly = false; }
    });
  }
  function edit(target) {
    const address = host();
    run('Opening file… large files take a while.', async () => {
      const file = await api.openFile(address, target);
      editing = { id: file.id, mode: file.mode, target, changed: false };
      $('jbEditorName').textContent = target;
      $('jbFind').value = '';
      $('jbEditor').showModal();
      show(file); note(hint()); $('jbEditorText').focus();
      return `Editing ${target}`;
    });
  }
  function turn(where) {
    act('Loading page…', async () => {
      await keep();
      const next = { next: { at: editing.end }, prev: { before: editing.start }, first: { at: 0 } }[where];
      // The last page is the one that ends where the file ends.
      show(await api.editPage(editing.id, next || { before: editing.size }));
      note(editing.changed ? 'You have changes that are not on the PS5 yet.' : hint());
      return 'Page loaded.';
    });
  }
  function find() {
    const query = $('jbFind').value;
    if (!query) return;
    act('Searching…', async () => {
      await keep();
      const from = editing.match?.query === query && editing.match.start === editing.start ? editing.match.offset + 1 : editing.start;
      const found = await api.editFind(editing.id, query, from);
      if (!found) { note('Not found. Search matches capitals exactly.'); return 'Not found.'; }
      show(found);
      editing.match = { query, start: found.start, offset: found.offset };
      const text = $('jbEditorText');
      if (found.select) {
        // Scroll to the line holding the match before selecting it.
        const line = text.value.slice(0, found.select.start).split('\n').length - 1;
        text.focus(); text.setSelectionRange(found.select.start, found.select.end);
        text.scrollTop = Math.max(0, line * parseFloat(getComputedStyle(text).lineHeight) - text.clientHeight / 2);
      }
      note('Found. Click Find next for the one after.');
      return 'Found.';
    });
  }
  function save() {
    if (!editing || !dirty()) return;
    act(`Saving ${editing.target}…`, async () => {
      await keep();
      if (!editing.changed) { note('Nothing has changed.'); return 'Nothing has changed.'; }
      note('Saving to the PS5… large files take a while.');
      const result = await api.editSave(editing.id);
      editing.changed = false;
      show(await api.editPage(editing.id, { at: editing.start }));
      note(`Saved to the PS5. The previous version is in ${result.backup}`);
      feed(`Edited ${editing.target}`);
      return `Saved ${editing.target}.`;
    });
  }
  async function closeEditor() {
    if (jb.isBusy()) return;
    if (dirty() && !await window.saveTransfer.confirm('Close without saving your changes?')) return;
    const { id } = editing;
    editing = null; $('jbEditor').close(); $('jbEditorText').value = '';
    await api.editClose(id).catch(() => {});
    if (tab === 'files') open(folder);
  }
  $('jbEditorSave').addEventListener('click', save);
  $('jbEditorClose').addEventListener('click', closeEditor);
  $('jbFindForm').addEventListener('submit', event => { event.preventDefault(); find(); });
  for (const [id, where] of [['jbFirst', 'first'], ['jbPrev', 'prev'], ['jbNext', 'next'], ['jbLast', 'last']]) {
    $(id).addEventListener('click', () => turn(where));
  }
  $('jbEditor').addEventListener('cancel', event => event.preventDefault());
  $('jbEditor').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeEditor(); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save(); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); $('jbFind').select(); }
    event.stopPropagation();
  });
  // Changes run one at a time, then the folder is read again.
  async function change(working, action) {
    const target = folder;
    await run(working, action);
    open(target);
  }
  function closeName() { naming = null; $('jbNameForm').hidden = true; }
  function askName(initial, label, submit) {
    naming = submit; $('jbNameForm').hidden = false;
    $('jbName').value = initial; $('jbName').placeholder = label; $('jbNameOk').textContent = label; $('jbName').focus();
  }
  for (const path of ['/data', '/mnt/usb0', '/mnt/usb1', '/mnt/ext0', '/user/home', '/']) {
    $('jbDrives').append(button(path, () => open(path)));
  }
  $('jbPathForm').addEventListener('submit', event => { event.preventDefault(); open($('jbPath').value.trim() || '/'); });
  $('jbUp').addEventListener('click', () => open(folder.slice(0, folder.lastIndexOf('/')) || '/'));
  $('jbRefresh').addEventListener('click', () => open(folder));
  $('jbFileFilter').addEventListener('input', () => renderFiles());
  $('jbAll').addEventListener('change', () => {
    selected.clear(); if ($('jbAll').checked) for (const entry of entries) selected.add(entry.name);
    renderFiles();
  });
  $('jbNameCancel').addEventListener('click', closeName);
  $('jbNameForm').addEventListener('submit', event => {
    event.preventDefault();
    const name = $('jbName').value.trim(), submit = naming;
    if (name && submit) { closeName(); submit(name); }
  });
  $('jbNewFolder').addEventListener('click', () => askName('', 'Create folder', name => change('Creating folder…', async () => {
    await api.mkdir(host(), folder, name); return `Created ${name}.`;
  })));
  $('jbRename').addEventListener('click', () => {
    const [item] = chosen();
    if (item) askName(item.path.split('/').pop(), 'Rename', name => change('Renaming…', async () => {
      await api.rename(host(), item.path, name); return `Renamed to ${name}.`;
    }));
  });
  $('jbDelete').addEventListener('click', () => {
    const items = chosen();
    change('Deleting…', async () => {
      if (!await api.remove(host(), items)) return null;
      feed(`Deleted ${items.length} item(s)`); return `Deleted ${items.length} item(s).`;
    });
  });
  $('jbDownload').addEventListener('click', () => {
    const items = chosen();
    run('Downloading…', async () => {
      const saved = await api.download(host(), items);
      return saved && `Saved to ${saved}`;
    });
  });
  for (const [id, isFolder] of [['jbUpload', false], ['jbUploadFolder', true]]) {
    $(id).addEventListener('click', () => {
      const target = folder;
      change('Uploading…', async () => {
        const count = await api.upload(host(), target, isFolder);
        return count && `Uploaded to ${target}.`;
      });
    });
  }

  // ---- Payloads ----
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const running = name => processes?.find(item => same(item.name, name));
  function launch(item) {
    run(`Sending ${item.name}…`, async () => {
      const answered = await api.launch(host(), item.id);
      feed(`Sent ${item.name}`);
      return answered ? `${item.name} was sent.` : 'InfamousFTP was sent, but its port is not answering. Restart the PS5, run the jailbreak and try again.';
    }).then(refresh);
  }
  function stop(process) {
    run(`Stopping ${process.name}…`, async () => {
      if (!await api.stop(host(), process.pid, process.name)) return null;
      feed(`Stopped ${process.name}`, 'down'); return `Stopped ${process.name}.`;
    }).then(refresh);
  }
  async function checkUpdates() {
    updates = await api.updates(); checked = true; renderPayloads();
    const old = library.filter(item => updates[item.id]?.state === 'outdated');
    const failed = Object.values(updates).some(result => result.state === 'error');
    if (old.length) return `Newer versions exist for: ${old.map(item => item.name).join(', ')}.`;
    return failed ? 'Some payloads could not be checked.' : 'No newer versions found.';
  }
  function getLatest(item) {
    run(`Downloading the latest ${item.name}…`, async () => {
      if (!await api.update(item.id)) return null;
      library = await api.library(); await checkUpdates();
      feed(`Updated ${item.name}`);
      return `Updated ${item.name}. Stop the old copy, or restart the PS5, before launching it.`;
    });
  }
  const GROUPS = ['Included with the app', 'Core', 'Mounting', 'Networking', 'Game Mods', 'Utilities', 'Debug', 'Other'];
  let organising = false, absent = [];
  async function arrange(edit) { library = await api.layout(edit); renderPayloads(); }
  function payloadRow(item, peers) {
    const row = element('div', undefined, 'jb-row-item'), name = element('span', item.name), live = running(item.name);
    const star = button(item.pinned ? '★' : '☆', () => arrange({ type: 'pin', id: item.id, value: !item.pinned }), 'jb-star');
    star.title = item.pinned ? 'Remove from Favourites' : 'Add to Favourites';
    star.setAttribute('aria-label', `${star.title}: ${item.name}`);
    if (live) name.append(element('em', '● Running', 'jb-badge'));
    const update = updates[item.id], detail = element('small', sizeText(item.size));
    if (update) detail.append(' · ', element('b', update.note, `jb-update ${update.state}`));
    name.append(detail);
    row.append(star, name);
    if (organising) {
      const up = button('▲', () => arrange({ type: 'move', id: item.id, value: -1 }));
      const down = button('▼', () => arrange({ type: 'move', id: item.id, value: 1 }));
      up.setAttribute('aria-label', `Move ${item.name} up`); down.setAttribute('aria-label', `Move ${item.name} down`);
      up.disabled = peers[0] === item; down.disabled = peers[peers.length - 1] === item;
      const select = element('select');
      select.setAttribute('aria-label', `Group for ${item.name}`);
      for (const group of GROUPS) select.append(new Option(group, group, false, group === item.homeGroup));
      select.addEventListener('change', () => arrange({ type: 'group', id: item.id, value: select.value }));
      row.append(up, down, select);
      if (!item.bundled) row.append(button('Remove', async () => { library = await api.libraryRemove(item.name); await findMissing(); renderPayloads(); }));
      return row;
    }
    const toggle = element('label'), box = element('input');
    box.type = 'checkbox'; box.checked = item.startup;
    box.addEventListener('change', async () => { item.startup = box.checked; await api.libraryStartup(item.id, box.checked); });
    toggle.append(box, 'Startup');
    if (update?.download) row.append(button('Get latest', () => getLatest(item)));
    row.append(toggle, live ? button('Stop', () => stop(live)) : button('Launch', () => launch(item), 'jb-primary'));
    return row;
  }
  async function findMissing() {
    absent = await api.missing();
    $('jbGetMissing').hidden = !absent.length;
    $('jbGetMissing').textContent = `Get missing payloads (${absent.length})`;
  }
  function renderPayloads() {
    const query = $('jbPaySearch').value.trim().toLowerCase();
    const groups = new Map();
    for (const item of library) {
      if (query && !item.name.toLowerCase().includes(query)) continue;
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
    }
    $('jbLibrary').replaceChildren(...[...groups].map(([group, items]) => {
      const box = element('details', undefined, 'jb-group'), head = element('summary', `${group} (${items.length})`);
      // A search, or organising, shows every group; otherwise each stays as it was left.
      box.open = !!query || organising || !items[0].closed;
      head.addEventListener('click', event => {
        event.preventDefault();
        if (!query && !organising) arrange({ type: 'close', group, value: box.open });
      });
      box.append(head, ...items.map(item => payloadRow(item, items)));
      return box;
    }));
    if (query && !groups.size) $('jbLibrary').append(empty('No payload has that name.'));
    $('jbRunning').replaceChildren(...(processes?.length ? processes.map(process => {
      const row = element('div', undefined, 'jb-row-item'), name = element('span', process.name);
      name.append(element('small', `Process ${process.pid}`));
      row.append(name, button('Stop', () => stop(process)));
      return row;
    }) : [empty(processes ? 'No payloads found.' : 'Launch InfamousFTP to see what is running. Restart an older copy of it first.')]));
    if (jb.isBusy()) for (const node of $('jbLibrary').querySelectorAll('button')) node.disabled = true;
  }
  let refreshing = false;
  async function refresh() {
    if (refreshing || tab !== 'payloads') return;
    refreshing = true;
    try {
      library = await api.library(); await findMissing();
      const address = host();
      const found = jb.valid() ? await api.processes(address).catch(() => null) : null;
      if (address === host()) processes = found;
    } finally { refreshing = false; renderPayloads(); }
  }
  $('jbAdd').addEventListener('click', () => run('Adding payload…', async () => {
    library = await api.libraryAdd(); await findMissing(); renderPayloads(); return checkUpdates();
  }));
  $('jbCheckUpdates').addEventListener('click', () => run('Checking for payload updates…', checkUpdates));
  $('jbPaySearch').addEventListener('input', renderPayloads);
  $('jbOrganise').addEventListener('click', () => {
    organising = !organising;
    $('jbOrganise').textContent = organising ? 'Done organising' : 'Organise';
    $('jbOrganise').setAttribute('aria-pressed', String(organising));
    $('jbOrganiseHint').hidden = !organising;
    renderPayloads();
  });
  $('jbGetMissing').addEventListener('click', () => run('Downloading missing payloads…', async () => {
    const result = await api.addMissing();
    if (!result) return null;
    library = await api.library(); await findMissing(); await checkUpdates();
    if (result.added.length) feed(`Added ${result.added.length} payload(s)`);
    return result.failed.length ? `Added ${result.added.length}. Not added: ${result.failed.join('; ')}` : `Added ${result.added.length} payload(s).`;
  }));
  $('jbStartup').addEventListener('click', () => run('Running your startup set…', async () => {
    const count = await api.startup(host());
    if (count) feed(`Sent startup set (${count})`);
    return count ? `Sent ${count} payload(s).` : 'Tick “Startup” on the payloads you want first.';
  }).then(refresh));

  document.addEventListener('jb-idle', () => { selectionState(); pageButtons(); });
  document.addEventListener('jb-tab', event => {
    tab = event.detail;
    if (tab === 'files') open(folder);
    if (tab === 'payloads') {
      renderPayloads();
      refresh().then(() => { if (!checked) { checked = true; checkUpdates().catch(() => { checked = false; }); } });
    }
  });
  document.addEventListener('jb-refresh', () => { if (!jb.isBusy()) refresh(); });
  document.addEventListener('jb-host-changed', () => {
    loading++; folder = '/data'; entries = []; processes = null; selected.clear(); closeName();
    if (tab === 'files') open(folder); else renderFiles('Open this tab to browse your PS5.');
    if (tab === 'payloads') renderPayloads();
  });
})();
