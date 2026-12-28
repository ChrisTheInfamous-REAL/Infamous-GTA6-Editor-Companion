// Parts list and car compare for the Garage editor, with safety rules. The ideas and the part names come from
// CMP Garage v0.7.2 by Skiller, used with permission (partsdb/NOTICE.txt). app.js hands in a host for one car;
// every change goes back through host.edit(add, drop) and is written when the save is saved.
(() => {
  'use strict';
  const MAX_PARTS = 250, SHOWN = 100;
  const COSMETIC_FEEC = new Set(['feecc174', 'feece3da', 'feec40d2', 'feec60e1', 'feec353e']);
  const norm = w => String(w || '').trim().toLowerCase().replace(/^0x/, '');
  const hex = w => '0x' + w.toUpperCase();
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // ---- rules (no page needed) ----
  function rules(db) {
    const reserved = new Set(db.reserved), models = new Set(db.models);
    const info = w => { const [name, label, slot] = db.mods[w] || []; return {w, name: name || '', label: label || name || 'Unknown part', slot: slot || ''}; };
    const slotName = w => {
      if (db.review[w]) return db.review[w].map(k => db.slots[k] || k).join(' / ');
      const k = info(w).slot;
      if (!k) return 'Unknown slot';
      const label = db.slots[k] || k, key = db.slotKeys[k];
      return key && key.replaceAll('_', ' ') !== label.toLowerCase() ? `${label} (${key})` : label;
    };
    // handling words share a slot across all four, front and rear: each of those counts as its own slot
    const slotKey = w => {
      const p = info(w);
      return p.name.startsWith('cmn_statmod_') ? p.name.replace(/_(increase|decrease|raise|lower)_\d+$/, '') : p.slot || 'part:' + w;
    };
    const reviewLocks = words => new Set(words.flatMap(w => db.review[w] || []));
    const isReserved = w => reserved.has(w) || w === '00000000' || w === 'ffffffff' || (w.startsWith('feec') && !COSMETIC_FEEC.has(w));
    // why a part can't be touched, or ''
    const lock = (w, locks) => db.review[w] || locks.has(info(w).slot) ? 'Slot uncertain' : isReserved(w) ? 'Tracker or reserved' : '';
    const foreign = (w, model) => {
      const name = info(w).name.toLowerCase(), prefix = name.split('_')[0];
      return name.includes('_') && models.has(prefix) && !String(model || '').toLowerCase().startsWith(prefix);
    };
    // adding (old = null) or changing the part `old` to `w` on a car holding `words`
    function check(words, w, old, model, monster) {
      const locks = reviewLocks(words), why = lock(w, locks) || (old && lock(old, locks));
      if (why) return {problem: why + '. This one stays as it is.'};
      if (words.includes(w)) return {problem: 'This part is already on the car.'};
      if (foreign(w, model) && !monster) return {problem: 'Made for another model. Turn on Monster Mods to use it.'};
      const taken = info(w).slot ? words.filter(x => x !== old && slotKey(x) === slotKey(w)) : [];
      const warn = [];
      let replace = old;
      if (taken.length) {
        if (old || taken.length > 1) return {problem: 'That slot is already used. Change the part in that slot instead.'};
        replace = taken[0];
        warn.push(`Replaces ${info(replace).label} in the same slot.`);
      }
      if (!replace && words.length >= MAX_PARTS) return {problem: 'This car already has 250 parts.'};
      if (foreign(w, model)) warn.push('Made for another model: the car may not load.');
      if (!db.mods[w]) warn.push('Unknown ID.');
      else if (!info(w).slot) warn.push('Slot unknown, check for clashes.');
      return {add: [w], drop: replace ? [replace] : [], warn: warn.join(' ')};
    }
    // slot by slot: what this car has, what the source car has, and what may be copied
    function compare(words, source, model, monster) {
      const locks = reviewLocks([...words, ...source]), groups = new Map();
      for (const [side, list] of [['left', words], ['right', source]]) {
        for (const w of new Set(list)) {
          const k = slotKey(w);
          if (!groups.has(k)) groups.set(k, {key: k, title: slotName(w), left: [], right: []});
          groups.get(k)[side].push(w);
        }
      }
      return [...groups.values()].map(g => {
        const all = [...g.left, ...g.right], same = g.left.length === g.right.length && g.left.every(w => g.right.includes(w));
        const known = all.every(w => info(w).slot);
        const action = same ? 'Same' : !g.right.length ? 'Keep' : all.some(w => lock(w, locks)) ? 'Locked'
          : g.left.length > 1 || g.right.length > 1 ? 'Several parts' : !known ? 'Unknown slot'
            : !monster && foreign(g.right[0], model) ? 'Other model' : g.left.length ? 'Replace' : 'Add';
        return {...g, action, allow: action === 'Replace' || action === 'Add', cross: g.right.some(w => foreign(w, model))};
      }).sort((a, b) => Number(b.allow) - Number(a.allow) || a.title.localeCompare(b.title));
    }
    return {info, slotName, slotKey, reviewLocks, lock, foreign, check, compare, isReserved};
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {rules};
  if (typeof document === 'undefined') return;

  // ---- the dialog ----
  let loading = null, DB = null, R = null, host = null, dlg = null, ui = null;
  async function load() {
    loading ||= (async () => {
      const res = await fetch('partsdb/parts.json.gz');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = new Uint8Array(await res.arrayBuffer());
      // a server may already have unpacked it
      const text = buf[0] === 0x1f && buf[1] === 0x8b
        ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
        : new TextDecoder().decode(buf);
      DB = JSON.parse(text);
      R = rules(DB);
    })().catch(e => { loading = null; throw e; });
    return loading;
  }
  const words = () => [...new Set(host.words().map(norm))];
  const partCell = w => `<span class="pl-part"><b>${esc(R.info(w).label)}</b><small>${hex(w)}</small></span>`;

  function listView() {
    const all = words(), locks = R.reviewLocks(all), q = ui.q.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = all.filter(w => { const hay = `${w} 0x${w} ${R.info(w).label} ${R.info(w).name} ${R.slotName(w)}`.toLowerCase(); return q.every(t => hay.includes(t)); });
    return `<div class="pl-bar"><input type="search" class="in" data-pl-in="q" placeholder="Filter by name, slot or ID" aria-label="Filter installed parts" value="${esc(ui.q)}">
        <button type="button" class="btn small primary" data-pl="add">Add part</button></div>
      <p class="pl-note">${all.length} of ${MAX_PARTS} parts</p>
      <ul class="pl-list">${rows.map(w => {
        const why = R.lock(w, locks);
        return `<li>${partCell(w)}<span class="pl-slot">${esc(R.slotName(w))}</span><span class="pl-acts">${why ? `<em>${why}</em>`
          : `<button type="button" class="btn small quiet" data-pl="change" data-w="${w}">Change</button><button type="button" class="btn small quiet" data-pl="remove" data-w="${w}">Remove</button>`}</span></li>`;
      }).join('') || '<li class="pl-empty">No matching parts.</li>'}</ul>`;
  }

  function pickResults() {
    const all = words(), old = ui.old, q = ui.pq.trim().toLowerCase(), tokens = q.split(/\s+/).filter(Boolean);
    const model = String(host.model || '').toLowerCase();
    ui.index ||= Object.keys(DB.mods).filter(w => !R.isReserved(w) && !DB.review[w]).map(w => {
      const p = R.info(w);
      return [w, `${w} 0x${w} ${p.label} ${p.name} ${R.slotName(w)}`.toLowerCase(), p.name.toLowerCase()];
    }).sort((a, b) => a[2].localeCompare(b[2]));
    let own = [], rest = [], count = 0;
    if (/^0x[0-9a-f]{8}$/.test(q)) { own = [q.slice(2)]; count = 1; }
    else {
      for (const [w, hay, name] of ui.index) {
        if (!tokens.every(t => hay.includes(t))) continue;
        if (old && ui.sameSlot && R.slotKey(w).replace(/_(front|rear)$/, '') !== R.slotKey(old).replace(/_(front|rear)$/, '')) continue;
        if (!ui.monster && R.foreign(w, model)) continue;
        count++;
        const bucket = model && name.startsWith(model + '_') ? own : rest;
        if (bucket.length < SHOWN) bucket.push(w);
      }
    }
    const rows = own.concat(rest).slice(0, SHOWN);
    return `<p class="pl-note">${rows.length} of ${count.toLocaleString()} results${count > SHOWN ? '. Type more to narrow the list.' : ''}</p>
      <ul class="pl-list">${rows.map(w => {
        const c = R.check(all, w, old, model, ui.monster);
        return `<li>${partCell(w)}<span class="pl-slot">${esc(R.slotName(w))}${c.problem || c.warn ? `<small>${esc(c.problem || c.warn)}</small>` : ''}</span>
          <span class="pl-acts"><button type="button" class="btn small ${c.problem ? 'quiet' : 'primary'}" data-pl="use" data-w="${w}" ${c.problem ? 'disabled' : ''}>Use</button></span></li>`;
      }).join('') || '<li class="pl-empty">No matches.</li>'}</ul>`;
  }
  const pickView = () => `<div class="pl-bar"><button type="button" class="btn small quiet" data-pl="back">Back</button>
      <input type="search" class="in" data-pl-in="pq" placeholder="Search names or slots, or type 0x12345678" aria-label="Find a part" value="${esc(ui.pq)}">
      ${ui.old ? `<label class="pl-check"><input type="checkbox" data-pl-in="sameSlot"${ui.sameSlot ? ' checked' : ''}> Same slot only</label>` : ''}</div>
    <p class="pl-note">${ui.old ? 'Changing ' + esc(R.info(ui.old).label) : 'Adding a part'}. A listed part may not work in game.</p>
    <div id="pl-results">${pickResults()}</div>`;

  function sourceWords() {
    if (ui.donor === 'xml') return ui.xml?.parts || [];
    return host.donors().find(d => d.id === ui.donor)?.words || [];
  }
  function compareRows() {
    return R.compare(words(), [...new Set(sourceWords().map(norm))], host.model, ui.monster);
  }
  function compareView() {
    const donors = host.donors(), have = ui.donor && sourceWords().length;
    const rows = have ? compareRows() : [];
    for (const k of [...ui.picked]) if (!rows.some(r => r.key === k && r.allow)) ui.picked.delete(k);
    const shown = rows.filter(r => ui.showSame || r.action !== 'Same' && r.action !== 'Keep');
    const size = words().length + rows.filter(r => ui.picked.has(r.key) && r.action === 'Add').length;
    return `<div class="pl-bar"><select class="in" data-pl-in="donor" aria-label="Copy parts from">
          <option value="">Copy parts from…</option>
          ${ui.xml ? `<option value="xml"${ui.donor === 'xml' ? ' selected' : ''}>XML: ${esc(ui.xml.name)}</option>` : ''}
          ${donors.map(d => `<option value="${esc(d.id)}"${ui.donor === d.id ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}</select>
        <label class="btn small quiet pl-file">Open XML<input type="file" accept=".xml" data-pl-in="file"></label>
        <label class="pl-check"><input type="checkbox" data-pl-in="showSame"${ui.showSame ? ' checked' : ''}> Show unchanged</label></div>
      ${!have ? '<p class="pl-note">Choose another car from this save, or a Leonida vehicle XML.</p>' : `
      <ul class="pl-list pl-compare">${shown.map(r => `<li class="${r.allow ? '' : 'is-off'}">
          <label class="pl-act">${r.allow ? `<input type="checkbox" data-pl-in="row" data-k="${esc(r.key)}"${ui.picked.has(r.key) ? ' checked' : ''}>` : ''}<span>${r.action}${r.cross && r.allow ? '<small>Other model</small>' : ''}</span></label>
          <span class="pl-slot">${esc(r.title)}</span>
          <span class="pl-side">${r.left.map(partCell).join('') || '—'}</span>
          <span class="pl-side">${r.right.map(partCell).join('') || '—'}</span></li>`).join('') || '<li class="pl-empty">No differences.</li>'}</ul>
      <div class="pl-foot"><span>${ui.picked.size} selected · ${size}/${MAX_PARTS} parts</span>
        <button type="button" class="btn primary" data-pl="apply" ${ui.picked.size && size <= MAX_PARTS ? '' : 'disabled'}>Copy selected</button></div>`}`;
  }

  function render() {
    const body = dlg.querySelector('.pl-body'), top = body.querySelector('.pl-list')?.scrollTop || 0;
    dlg.querySelector('h3').textContent = host.title();
    dlg.querySelectorAll('[role=tab]').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === ui.tab)));
    body.innerHTML = ui.pick ? pickView() : ui.tab === 'compare' ? compareView() : listView();
    const list = body.querySelector('.pl-list');
    if (list && !ui.pick) list.scrollTop = top;
    dlg.querySelector('.pl-status').textContent = ui.msg || host.note() || '';
    dlg.querySelector('[data-pl=undo]').disabled = !host.canUndo();
  }
  function apply(add, drop, msg) {
    host.edit(add.map(hex), drop.map(hex));
    ui.msg = msg + ' Save edits to keep it.';
  }

  function onClick(e) {
    e.stopPropagation();
    const tab = e.target.closest('[role=tab]');
    if (tab) { Object.assign(ui, {tab: tab.dataset.tab, pick: false, msg: ''}); render(); return; }
    const b = e.target.closest('[data-pl]');
    if (!b || b.disabled) return;
    const a = b.dataset.pl, w = b.dataset.w;
    if (a === 'close') { dlg.close(); return; }
    if (a === 'undo') { host.undo(); ui.msg = 'Last change undone.'; }
    else if (a === 'back') ui.pick = false;
    else if (a === 'add' || a === 'change') Object.assign(ui, {pick: true, old: a === 'change' ? w : null, pq: '', sameSlot: a === 'change' && !!R.info(w).slot, msg: ''});
    else if (a === 'remove') apply([], [w], `Removed ${R.info(w).label}.`);
    else if (a === 'use') {
      const c = R.check(words(), w, ui.old, host.model, ui.monster);
      if (c.problem) return;
      apply(c.add, c.drop, `${c.drop.length ? 'Changed to' : 'Added'} ${R.info(w).label}.`);
      ui.pick = false;
    } else if (a === 'apply') {
      const rows = compareRows().filter(r => r.allow && ui.picked.has(r.key));
      if (!rows.length) return;
      apply(rows.map(r => r.right[0]), rows.flatMap(r => r.left), `Copied ${rows.length} part${rows.length === 1 ? '' : 's'}.`);
      ui.picked.clear();
    }
    render();
  }
  async function onChange(e) {
    e.stopPropagation();
    const el = e.target, k = el.dataset.plIn;
    if (!k || k === 'q' || k === 'pq') return;
    if (k === 'monster' || k === 'sameSlot' || k === 'showSame') ui[k] = el.checked;
    else if (k === 'donor') { ui.donor = el.value; ui.picked.clear(); ui.msg = ''; }
    else if (k === 'row') el.checked ? ui.picked.add(el.dataset.k) : ui.picked.delete(el.dataset.k);
    else if (k === 'file') {
      const f = el.files[0];
      if (!f) return;
      const r = f.size < 2e6 ? host.parseXml(await f.text()) : {err: 'Choose an XML under 2 MB.'};
      if (r.parsed) Object.assign(ui, {xml: {name: r.parsed.name, parts: r.parsed.parts}, donor: 'xml', msg: ''});
      else ui.msg = r.err || 'That file could not be read.';
      ui.picked.clear();
    }
    render();
  }
  function onInput(e) {
    e.stopPropagation();
    const el = e.target, k = el.dataset.plIn;
    if (k === 'pq') { ui.pq = el.value; dlg.querySelector('#pl-results').innerHTML = pickResults(); }
    else if (k === 'q') {
      ui.q = el.value;
      render();
      const box = dlg.querySelector('[data-pl-in=q]');
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }
  }

  async function open(h) {
    host = h;
    ui = {tab: 'list', q: '', pq: '', pick: false, old: null, sameSlot: true, monster: false, donor: '', xml: null, picked: new Set(), showSame: false, msg: ''};
    dlg?.remove();
    dlg = document.createElement('dialog');
    dlg.className = 'pl-dlg';
    dlg.setAttribute('aria-label', 'Parts and compare');
    dlg.innerHTML = `<header class="pl-head"><h3></h3><button type="button" class="btn small quiet" data-pl="close">Close</button></header>
      <div class="pl-tabs"><span role="tablist"><button type="button" role="tab" data-tab="list">Installed parts</button><button type="button" role="tab" data-tab="compare">Compare cars</button></span>
        <label class="pl-check pl-monster" title="Allow parts made for other models. The car may not load."><input type="checkbox" data-pl-in="monster"> Monster Mods</label>
        <button type="button" class="btn small quiet" data-pl="undo">Undo last</button></div>
      <div class="pl-body"><p class="pl-note">Loading the parts catalog…</p></div>
      <footer><p class="pl-status" role="status"></p><small>Part names and safety rules from CMP Garage by Skiller.</small></footer>`;
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('change', onChange);
    dlg.addEventListener('input', onInput);
    dlg.addEventListener('keydown', e => e.stopPropagation());
    dlg.addEventListener('close', () => { dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
    try { await load(); } catch (e) {
      dlg.querySelector('.pl-body').innerHTML = `<p class="pl-note">The parts catalog didn’t load (${esc(e.message)}). Close and try again.</p>`;
      return;
    }
    render();
  }
  window.InfPartsLab = {open, rules};
})();
