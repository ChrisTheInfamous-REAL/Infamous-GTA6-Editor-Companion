/* InfamousGTA6 Editor — Local 2,381-look WebAssembly NPC Swapper client (GPL-3.0).
 * Lazily loads the compressed Marea-NPC-Local WASM engine & raw kit definitions on first use,
 * inspects the active decoded JSAV v3 slot, applies Lucia/Jason swaps or restores locally,
 * and writes validated JSAV v3 bytes back into Studio's active save slot.
 */
(() => {
  'use strict';

  const BASE = 'mareanpc/';
  const CATEGORY_ORDER = [
    'Story Characters',
    'Police & Service',
    'Special & MP',
    'Ambient Crowd',
    'Gangs & Crews',
    'Unique NPCs',
  ];

  const state = {
    loading: false,
    ready: false,
    error: '',
    catalog: [],
    byId: new Map(),
    byTarget: { 0: [], 1: [] },
    verifiedCount: 0,
    totalCount: 0,
    inspectBySlot: {},
    inspectingSlot: '',
    applying: false,
    statusMsg: '',
    statusTone: '',
  };

  let loadPromise = null;
  let editorInst = null;

  async function gunzipText(url) {
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser runtime does not support DecompressionStream("gzip").');
    }
    const ds = new DecompressionStream('gzip');
    const decompressed = res.body.pipeThrough(ds);
    return await new Response(decompressed).text();
  }

  async function fetchArrayBuffer(url) {
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    return await res.arrayBuffer();
  }

  async function ensureLoaded(onUpdate) {
    if (state.ready && editorInst) return editorInst;
    if (loadPromise) {
      const inst = await loadPromise;
      if (onUpdate) onUpdate();
      return inst;
    }
    state.loading = true;
    state.error = '';
    if (onUpdate) onUpdate();

    loadPromise = (async () => {
      try {
        const [mod, wasm, catalogText, recipesText, kitsText] = await Promise.all([
          import('./' + BASE + 'peds.mjs'),
          fetchArrayBuffer(BASE + 'ped-engine.wasm'),
          gunzipText(BASE + 'catalog.json.gz'),
          gunzipText(BASE + 'recipes.json.gz'),
          gunzipText(BASE + 'kits.ndjson.gz'),
        ]);
        const ed = mod.createPedEditor({ wasm, catalogText, recipesText, kitsText });
        const catalog = Array.isArray(ed.catalog) ? ed.catalog : JSON.parse(catalogText);
        const byId = new Map();
        const byTarget = { 0: [], 1: [] };
        let verified = 0;
        for (const item of catalog) {
          byId.set(item.id, item);
          if (item.target === 0) byTarget[0].push(item);
          else if (item.target === 1) byTarget[1].push(item);
          if (item.verified) verified++;
        }
        editorInst = ed;
        state.catalog = catalog;
        state.byId = byId;
        state.byTarget = byTarget;
        state.verifiedCount = verified;
        state.totalCount = catalog.length;
        state.ready = true;
        state.loading = false;
        state.error = '';
        return ed;
      } catch (err) {
        state.loading = false;
        state.ready = false;
        state.error = String(err?.message || err || 'Could not initialize local NPC engine.');
        loadPromise = null;
        throw err;
      } finally {
        if (onUpdate) onUpdate();
      }
    })();

    return await loadPromise;
  }

  async function fetchSlotBytes(slotFile) {
    const url = '/api/mareanpc/slot?file=' + encodeURIComponent(slotFile);
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      let msg = `Could not read active save slot (HTTP ${res.status})`;
      try {
        const j = await res.json();
        if (j?.error) msg = j.error;
      } catch {}
      throw new Error(msg);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  function normalizeInspect(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = { raw, lucia: null, jason: null };
    for (const who of ['lucia', 'jason']) {
      const entry = raw[who];
      if (!entry || typeof entry !== 'object') continue;
      const whoNm = who === 'lucia' ? 'Lucia' : 'Jason';
      const matchedId = entry.id != null ? Number(entry.id) : null;
      const item = matchedId != null ? state.byId.get(matchedId) || null : null;
      const status = String(entry.status || '');
      let label = `${whoNm} (Default)`;
      if (status === 'matched' && (item || entry.name)) {
        label = item ? item.name : String(entry.name);
      } else if (status === 'no_npc_head') {
        label = `${whoNm} (Default)`;
      } else if (status === 'partial') {
        label = 'Custom / Partial NPC Look';
      } else if (status === 'unrecognized') {
        label = 'Custom / Unlisted Look';
      }
      out[who] = {
        ...entry,
        status,
        matchedId: item ? item.id : matchedId,
        matchedItem: item,
        isVanilla: status === 'no_npc_head',
        label,
      };
    }
    return out;
  }

  async function inspectSlot(slotFile, onUpdate, { force = false } = {}) {
    if (!slotFile) return null;
    if (!force && state.inspectBySlot[slotFile]) return state.inspectBySlot[slotFile];
    if (state.inspectingSlot === slotFile && !force) return null;
    state.inspectingSlot = slotFile;
    try {
      const ed = await ensureLoaded(onUpdate);
      const bytes = await fetchSlotBytes(slotFile);
      const raw = ed.inspect(bytes);
      const norm = normalizeInspect(raw);
      state.inspectBySlot[slotFile] = norm;
      return norm;
    } catch (err) {
      state.inspectBySlot[slotFile] = { error: String(err?.message || err) };
      return state.inspectBySlot[slotFile];
    } finally {
      if (state.inspectingSlot === slotFile) state.inspectingSlot = '';
      if (onUpdate) onUpdate();
    }
  }

  async function applySlot(slotFile, choices, summary) {
    if (!slotFile) throw new Error('No active save slot is open.');
    state.applying = true;
    state.statusMsg = '';
    state.statusTone = '';
    try {
      const ed = await ensureLoaded();
      const input = await fetchSlotBytes(slotFile);
      const output = ed.apply(input, choices);
      if (!(output instanceof Uint8Array) || output.length < 16) {
        throw new Error('Local NPC engine returned invalid save bytes.');
      }
      const q = new URLSearchParams({ file: slotFile });
      if (summary) q.set('summary', summary);
      const res = await fetch('/api/mareanpc/apply?' + q.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: output,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.detail || json.error || `Save write failed (HTTP ${res.status})`);
      }
      const rawInspect = ed.inspect(output);
      const norm = normalizeInspect(rawInspect);
      state.inspectBySlot[slotFile] = norm;
      state.statusMsg = summary || 'Applied NPC look to active save slot.';
      state.statusTone = 'ok';
      return { ok: true, bytes: output.length, inspect: norm, label: json.label };
    } catch (err) {
      state.statusMsg = String(err?.message || err || 'Failed to apply NPC look.');
      state.statusTone = 'err';
      throw err;
    } finally {
      state.applying = false;
    }
  }

  function invalidateSlot(slotFile) {
    if (slotFile) delete state.inspectBySlot[slotFile];
    else state.inspectBySlot = {};
  }

  window.MareaNpc = {
    state,
    CATEGORY_ORDER,
    ensureLoaded,
    inspectSlot,
    applySlot,
    invalidateSlot,
  };
})();
