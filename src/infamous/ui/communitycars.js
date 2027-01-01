// Community cars in Garage > Modded/Community Vehicles: post from a garage or Leonida XML, add to the open save.
(function (window, document) {
  'use strict';
  const bridge = () => window.infamousStudio?.community;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const hex = w => '0x' + String(w).replace(/^0x/i, '').toLowerCase();
  let ctx = null;
  const view = {loaded: false, loading: false, online: true, list: [], me: null, error: '', note: '', q: '', form: null, shots: [], images: {}, report: ''};

  const reason = e => String(e?.message || e || 'Request failed.').replace(/^Error invoking remote method .*?: (?:Error: )?/, '');
  const call = (action, options) => bridge()({...options, action});
  const redraw = () => ctx?.render();

  // What is shared: the model, its parts, a plate and a neon colour. Nothing else from the save.
  function recipe({model, parts, plate, neon}) {
    return {
      format: 'infamous-modded-car', version: 1, model: String(model || '').toLowerCase(),
      parts: [...new Set((parts || []).map(hex))].filter(w => /^0x[0-9a-f]{8}$/.test(w)).slice(0, 250),
      plate: String(plate || '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 8),
      neon: /^#[0-9a-f]{6}$/i.test(neon || '') ? neon : '',
    };
  }
  function read(code) {
    try {
      const car = JSON.parse(code);
      if (car.format !== 'infamous-modded-car' || !/^[0-9a-f]{8}$/.test(car.model) || !Array.isArray(car.parts)) return null;
      const clean = recipe(car);
      return clean.parts.length ? clean : null;
    } catch { return null; }
  }

  // Cars posted or approved elsewhere (the Infernal Circle page, other members) appear by themselves.
  // A quiet load only redraws when something changed, so it doesn't interrupt what you are doing.
  async function load(quiet) {
    if (view.loading) return;
    view.loading = true;
    const before = JSON.stringify([view.online, view.me, view.list, view.error]);
    if (!quiet) { view.error = ''; redraw(); }
    try {
      view.online = (await call('status')).online;
      if (view.online) {
        view.me = (await call('me')).user;
        const all = (await call('uploads', {kind: 'modded', q: view.q})).uploads;
        const mine = (await call('uploads', {kind: 'modded', q: view.q, scope: 'mine'})).uploads.filter(u => u.status !== 'approved');
        view.list = [...mine, ...all].filter(u => u.kind === 'modded');
        view.error = '';
      }
    } catch (e) { view.error = reason(e); view.list = []; view.me = null; }
    view.loading = false; view.loaded = true; view.at = Date.now();
    if (!quiet || before !== JSON.stringify([view.online, view.me, view.list, view.error])) redraw();
  }
  function refresh() {
    const box = document.querySelector?.('.cc');
    if (!box || !ctx || view.form || view.report || busy || document.hidden || box.contains(document.activeElement)) return;
    load(true);
  }

  function formHtml() {
    const f = view.form;
    const cars = ctx.cars.map(c => `<option value="${esc(c.key)}"${c.key === f.key ? ' selected' : ''}>${esc(c.name)} · ${c.parts.length} parts</option>`).join('');
    const models = ctx.models.map(m => `<option value="${esc(m.model)}"${m.model === f.model ? ' selected' : ''}>${esc(m.label || m.name)}</option>`).join('');
    const source = f.source === 'garage'
      ? `<label>Car from a garage or parking spot<select class="select" data-cc-field="key"><option value="">Choose a car</option>${cars}</select></label>`
      : `<label>Leonida vehicle XML<textarea class="in" rows="5" data-cc-field="xml" spellcheck="false" placeholder="Paste &lt;Vehicle&gt;…&lt;/Vehicle&gt; XML">${esc(f.xml)}</textarea></label>
         <div class="cc-row"><button type="button" class="btn small quiet" data-cc="check">Read XML</button><span class="note">${f.parsed ? esc(`${f.parsed.parts.length} parts read`) : ''}</span></div>
         ${f.parsed ? `<label>Car model<select class="select" data-cc-field="model"><option value="">Choose the car</option>${models}</select></label>` : ''}`;
    return `<div class="cc-form">
      <div class="cc-row"><button type="button" class="btn small ${f.source === 'garage' ? 'primary' : 'quiet'}" data-cc="source" data-id="garage">From my garage</button><button type="button" class="btn small ${f.source === 'xml' ? 'primary' : 'quiet'}" data-cc="source" data-id="xml">Paste XML</button></div>
      ${source}
      <label>Name<input class="in" maxlength="80" data-cc-field="title" value="${esc(f.title)}"></label>
      <label>Description (optional)<textarea class="in" rows="2" maxlength="1000" data-cc-field="description">${esc(f.description)}</textarea></label>
      <div class="cc-row"><button type="button" class="btn small quiet" data-cc="shots">Add screenshots</button><span class="note">${view.shots.length ? view.shots.map(esc).join(', ') : 'Up to 5, 8 MB each'}</span></div>
      <div class="cc-row"><button type="button" class="btn small primary" data-cc="submit">Post car</button><button type="button" class="btn small quiet" data-cc="cancel">Cancel</button></div>
    </div>`;
  }

  function cardHtml(u) {
    const car = read(u.code), staged = ctx.staged.has('community-' + u.id);
    const model = car && ctx.models.find(m => m.model === car.model);
    const button = (act, text, cls = 'quiet', off = false) => `<button type="button" class="btn small ${cls}" data-cc="${act}" data-id="${u.id}"${off ? ' disabled' : ''}>${text}</button>`;
    return `<div class="cc-card">
      <div class="cc-row"><strong>${esc(u.title)}</strong>${u.verified ? '<span class="cc-tag is-ok">✓ Working on PS5</span>' : u.broken ? '<span class="cc-tag is-bad">Crashing / doesn\u2019t work</span>' : ''}${u.status !== 'approved' ? `<span class="cc-tag ${u.status === 'pending' ? 'is-wait' : 'is-bad'}">${u.status === 'pending' ? 'Waiting for approval' : 'Not approved'}</span>` : ''}</div>
      <span class="note">${esc(model?.label || model?.name || car?.model || 'Unknown car')} · ${car ? car.parts.length : 0} parts · by ${esc(u.author || 'Member')}</span>
      ${u.description ? `<p class="cc-desc">${esc(u.description)}</p>` : ''}${u.note ? `<p class="note">Staff note: ${esc(u.note)}</p>` : ''}
      ${(view.images[u.id] || []).map(src => `<img src="${esc(src)}" alt="Screenshot of ${esc(u.title)}" title="Click to close" data-cc="hide" data-id="${u.id}">`).join('')}
      <div class="cc-row">${button('add', staged ? 'Added ✓ · Add Another' : '+ Add to Garage / Spot', 'primary', !car || !model || !ctx.canSpot)}${button('replace', 'Replace Chosen Car', 'quiet', !car || !model || !ctx.canReplace)}
      ${staged ? `<button type="button" class="btn small quiet" data-act="ga-fly-undo" data-fly="community-${u.id}">Undo</button>` : ''}
      ${view.images[u.id] ? button('hide', 'Close screenshots') : u.shots ? button('images', `Screenshots (${u.shots})`) : ''}${button('like', `${u.liked ? '♥' : '♡'} ${u.likes}`)}${u.mine ? button('remove', 'Delete') : button('report', 'Report')}</div>
      ${view.report === String(u.id) ? `<div class="cc-row"><input class="in" maxlength="300" data-cc-field="reason" placeholder="What is wrong with it?">${button('send', 'Send')}</div>` : ''}
    </div>`;
  }

  function html(next) {
    if (!bridge()) return '';
    ctx = next;
    if (!view.loading && (!view.loaded || Date.now() - view.at > 10000)) queueMicrotask(() => load(view.loaded));
    let body;
    if (!view.online) body = '<p class="note">The community server isn\u2019t set up in this build.</p>';
    else if (!view.me) body = `<p class="note">${esc(view.loading ? 'Loading community cars…' : view.error || 'Sign in with Discord under Settings in the main window.')}</p>`;
    else if (!view.me.username) body = '<p class="note">Pick your username on the Infernal Circle page first, then refresh.</p>';
    else {
      body = (view.form ? formHtml() : '<div class="cc-row"><button type="button" class="btn small primary" data-cc="new">Post my car</button><input class="in" data-cc-field="q" placeholder="Search community cars" value="' + esc(view.q) + '"><button type="button" class="btn small quiet" data-cc="refresh">Search</button></div>')
        + (view.error ? `<p class="note">${esc(view.error)}</p>` : '')
        + `<div class="cc-grid">${view.list.map(cardHtml).join('') || '<p class="note">No community cars yet. Be the first to post one.</p>'}</div>`;
    }
    return `<div class="cc" data-no-i18n><div class="cc-head"><strong>Community Modded Vehicles</strong><span class="note">Posted by members. Choose the spot or car to use below.</span>${view.me ? '' : '<button type="button" class="btn small quiet" data-cc="refresh">Refresh</button>'}</div>
      ${ctx.pickers || ''}
      ${view.note ? `<p class="cc-note" role="status">${esc(view.note)}</p>` : ''}${body}</div>`;
  }

  async function submit() {
    const f = view.form;
    let car;
    if (f.source === 'garage') {
      const c = ctx.cars.find(x => x.key === f.key);
      if (!c) throw Error('Choose a car from your garage.');
      car = recipe(c);
    } else {
      if (!f.parsed) readXml();
      if (!f.parsed) throw Error(view.note || 'Paste your vehicle XML first.');
      if (!f.model) throw Error('Choose which car this XML is for.');
      car = recipe({model: f.model, parts: f.parsed.parts, plate: f.parsed.plate, neon: f.parsed.neonHex});
    }
    if (!car.parts.length) throw Error('That car has no parts to share.');
    if (f.title.trim().length < 3) throw Error('Give it a name of at least 3 characters.');
    view.note = 'Posting…'; redraw();
    const {status} = await call('upload', {meta: {kind: 'modded', title: f.title, description: f.description, code: JSON.stringify(car)}});
    view.form = null; view.shots = [];
    view.note = status === 'approved' ? 'Your car is posted.' : 'Sent to staff for approval.';
    await load();
  }

  function readXml() {
    const f = view.form, res = ctx.parseXml(f.xml);
    f.parsed = res.parsed || null;
    view.note = res.err || '';
    if (!f.parsed) return;
    const code = f.parsed.modelRaw.replace(/^0x/i, '').toLowerCase();
    f.model = ctx.models.find(m => m.model === code)?.model || '';
    const asked = f.parsed;
    ctx.resolveModel(asked).then(model => {
      if (view.form === f && f.parsed === asked && model) { f.model = model; redraw(); }
    }).catch(() => {});
  }

  let busy = false;
  async function click(event) {
    const b = event.target.closest?.('[data-cc]');
    if (!b || !ctx || busy) return;
    const act = b.dataset.cc, id = b.dataset.id, item = view.list.find(u => String(u.id) === id);
    busy = true;
    try {
      if (act === 'new') { view.form = {source: 'garage', key: '', xml: '', parsed: null, model: '', title: '', description: ''}; view.shots = []; view.note = ''; await call('clearShots'); }
      else if (act === 'cancel') { view.form = null; view.shots = []; view.note = ''; }
      else if (act === 'source') view.form.source = id;
      else if (act === 'check') readXml();
      else if (act === 'shots') view.shots = (await call('pickShots')).names;
      else if (act === 'submit') await submit();
      else if (act === 'refresh') { view.note = ''; await load(); }
      else if (act === 'report') view.report = id;
      else if (act === 'hide') delete view.images[id];
      else if (act === 'send') { await call('report', {id, reason: view.reason || ''}); view.report = ''; view.note = 'Report sent to staff.'; }
      else if (item && (act === 'add' || act === 'replace')) { const car = read(item.code); if (car) await ctx.stage(car, act === 'add' ? 'spot' : 'replace', {id: 'community-' + item.id, name: item.title}); }
      else if (item && act === 'like') { await call('like', {id, on: !item.liked}); await load(); }
      else if (item && act === 'remove') { if (window.confirm('Delete your posted car?')) { await call('remove', {id}); await load(); } }
      else if (item && act === 'images') view.images[id] = await Promise.all(Array.from({length: item.shots}, async (_, n) => (await call('shot', {id, n})).url));
    } catch (e) { view.note = reason(e); }
    busy = false;
    redraw();
  }

  function edit(event) {
    const el = event.target.closest?.('[data-cc-field]');
    if (!el) return;
    const k = el.dataset.ccField;
    if (k === 'q' || k === 'reason') { view[k] = el.value; return; }
    if (!view.form) return;
    view.form[k] = el.value;
    if (k === 'xml') view.form.parsed = null;
  }

  document.addEventListener('click', click);
  document.addEventListener('input', edit);
  document.addEventListener('change', edit);
  window.addEventListener?.('focus', refresh);
  window.setInterval?.(refresh, 30000);
  window.InfCommunityCars = {html, recipe, read};
})(window, document);
