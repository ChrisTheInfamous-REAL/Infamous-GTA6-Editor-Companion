// Local editor API for Node, Electron and browser hosts. No I/O.
const characters = ['lucia', 'jason'];
const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });
const maxBytes = 8 * 1024 * 1024;

function checksum(s) {
  let n = 2166136261;
  for (let i=0; i<s.length; ++i) n = Math.imul(n ^ s.charCodeAt(i), 16777619) >>> 0;
  return n;
}

function bindEngine(binary) {
  const module = binary instanceof WebAssembly.Module ? binary : new WebAssembly.Module(binary);
  if (WebAssembly.Module.imports(module).length) throw new Error('The local engine should have no imports.');
  const { memory, ped_alloc, ped_free, ped_run } = new WebAssembly.Instance(module, {}).exports;
  const put = data => {
    if (!data.length) return 0;
    const ptr = ped_alloc(data.length);
    if (!ptr) throw new Error('Input exceeds engine capacity.');
    new Uint8Array(memory.buffer, ptr, data.length).set(data);
    return ptr;
  };
  return (input, patch) => {
    if (!(input instanceof Uint8Array) || input.length<16 || input.length>maxBytes)
      throw new Error('Expected decoded JSAV v3 bytes (16 bytes to 8 MiB).');
    const req = patch ? utf8.encode(JSON.stringify(patch)) : new Uint8Array();
    const save = put(input);
    let params = 0, out = 0, size = 0;
    try {
      params = put(req);
      out = ped_run(save, input.length, params, req.length);
      if (!out) throw new Error('No response from the local engine.');
      const header = new DataView(memory.buffer, out, 5);
      size = header.getUint32(0, true);
      const data = new Uint8Array(memory.buffer, out+5, size);
      if (header.getUint8(4)!==0) throw new Error(decode.decode(data));
      return patch ? data.slice() : JSON.parse(decode.decode(data));
    } finally {
      if (out) ped_free(out, size+5);
      if (params) ped_free(params, req.length);
      ped_free(save, input.length);
    }
  };
}

export function createPedEditor({ wasm, catalogText, recipesText, kitsText }) {
  const run = bindEngine(wasm);
  const catalog = JSON.parse(catalogText);
  const plans = JSON.parse(recipesText);
  // A row can contain repeated JSON keys. Keep the exact original spelling.
  const rows = kitsText.replace(/\r?\n$/, '').split(/\r?\n/);
  const signatures = new Map(), heads = new Set();
  if (!Array.isArray(catalog) || !Array.isArray(plans) || !plans.length || plans.length !== catalog.length)
    throw new Error('Catalog and recipe counts differ.');
  for (let i=0; i<plans.length; ++i) {
    const plan=plans[i], item=catalog[i];
    if (item.id!==i+1 || plan.id!==item.id || item.target!==plan.target ||
        ![0,1].includes(item.target) || plan.def_rows.length!==27 ||
        plan.def_rows.some(n=>!Number.isInteger(n) || !rows[n])) throw new Error('Invalid appearance data at ID '+(i+1));
    const key=[item.target, plan.head_kit, plan.outfit_signature].join(':');
    if (signatures.has(key)) throw new Error('Duplicate appearance signature at ID '+item.id);
    signatures.set(key,plan);
    heads.add([item.target,plan.head_kit].join(':'));
    if (item.aliases) Object.freeze(item.aliases);
    Object.freeze(item);
  }
  Object.freeze(catalog);

  function recipe(id) {
    if (!Number.isInteger(id) || id<1 || id>plans.length) throw new RangeError('Unknown appearance ID.');
    const p = plans[id-1];
    const defs_json = '[' + p.def_rows.map(n=>rows[n]).join(',') + ']';
    if (checksum(defs_json)!==p.defs_checksum) throw new Error('Appearance definitions damaged at ID '+id);
    const clone = layer=>layer.map(([kit,state])=>[kit,state]);
    return {target:p.target, hair_color:p.hair_color, base_kits:clone(p.base_kits),
      active_kits:clone(p.active_kits), story_kits:clone(p.story_kits), defs_json};
  }

  function identify(d,c) {
    let status='unrecognized', match=null;
    if (!d.available) status='unavailable';
    else if (c===0 && d.special==='mandy') match=catalog[0];
    else if (d.special==='mandy_partial') status='partial';
    else if (d.head===null) status='no_npc_head';
    else if (heads.has(c+':'+d.head)) {
      const row=signatures.get([c,d.head,d.outfit].join(':'));
      if (row && (row.layer_signature==null || d.layers===row.layer_signature)
          && (row.cache_signature==null || d.cache===row.cache_signature)) match=catalog[row.id-1];
      else status='partial';
    }
    return { status: match ? 'matched' : status, id: match?.id ?? null,
      name: match?.name ?? null, head_kit: d.head };
  }

  function inspect(bytes) {
    const [lucia,jason]=run(bytes).map(identify);
    return {lucia,jason};
  }

  function apply(bytes, changes) {
    if (!changes || typeof changes!=='object' || Array.isArray(changes) ||
        Object.keys(changes).some(key=>!characters.includes(key)))
      throw new TypeError('Expected an object with lucia and/or jason.');
    const restore=[false,false], recipes=[null,null];
    const selected = characters.map(k=>Object.hasOwn(changes,k) ? changes[k] : undefined);
    for (const [c,value] of selected.entries()) {
      if (value==null) continue;
      if (value==='restore') restore[c]=true;
      else {
        const rec=recipe(value);
        if (rec.target!==c) throw new RangeError('ID '+value+' belongs to '+characters[rec.target]+'.');
        recipes[c]=rec;
      }
    }
    if (selected.every(x=>x==null)) throw new TypeError('Select an appearance or request a restore.');
    const output=run(bytes,{restore,recipes});
    const state=inspect(output);
    for (const [c,id] of selected.entries()) {
      if (id==null) continue;
      const found=state[characters[c]];
      if (id==='restore' ? found.id!==null || found.status==='partial' : id!==found.id)
        throw new Error('Could not verify the new appearance for '+characters[c]+'. No output returned.');
    }
    return output;
  }
  return Object.freeze({catalog, recipe, inspect, apply});
}
