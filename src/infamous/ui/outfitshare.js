// InfamousGTA6 Editor - Copyright (C) 2026 NotHGM - GNU GPL v3 with the additional terms in NOTICE; see LICENSE.
'use strict';
// Outfit share codes and outfit files (the Outfit editor's and Saved outfits' Share, 1.52.0): one outfit as a short
// code to paste in a chat (SG1-L-... for Lucia, SG1-J-... for Jason), or one or more as a small .infamous.json file.
// The same format as engine/outfitshare.py, whose docstring and docs/outfit-share.md describe it: base64url of a small
// binary (the name label, the flag, the StateNames once each, the garments with an index into them) and a CRC-32 over
// the version, the character and all of it, so a typo is caught. Codes and files are someone else's input: read
// strictly (size limits, only known fields, 8-hex-digit hashes, no zeros, each garment once, at most 60), and display
// names are plain text the page always escapes. Whether the game writes those garments, states and names for this
// character is the Outfit editor's check (engine/outfiteditor.py), which every imported outfit goes through.
// encode(who, kits, label, flag) -> code; decode(text) -> {character, label, flag, kits}; buildFile([outfit]) -> text;
// parseFile(text) -> [outfit]. Errors throw an Error whose .code is one of outfitshare.py's (share_checksum, ...).
// Runs in the page (window.SGOutfitShare) and in Node (tests/test_outfit_share.py).
(() => {
  const VERSION = 1, PREFIX = 'SG1', FILE_FORMAT = 'infamous-outfits', FILE_VERSION = 1, LEGACY = ['infamous-outfit', 'save-garage-outfit'], OLD_FILE_FORMAT = 'save-garage-outfits';
  const WHO = {L: 'lucia', J: 'jason'}, LETTER = {lucia: 'L', jason: 'J'};
  const MAX_KITS = 60, MAX_CODE = 1000, MAX_FILE = 256 * 1024, MAX_OUTFITS = 50, MAX_NAME = 100;
  const HEX8 = /^[0-9a-fA-F]{8}$/, CTRL = /[\u0000-\u001f\u007f<>]/, CTRL_ALL = new RegExp(CTRL.source, 'g');
  const OUTFIT_KEYS = new Set(['character', 'label', 'flag', 'kits', 'name', 'pieces']);
  const fail = (code, detail) => { const e = new Error(code); e.code = code; if (detail) e.detail = detail; return e; };
  const hex = v => (v >>> 0).toString(16).padStart(8, '0');

  let TABLE = null;
  function crc32(bytes) {
    if (!TABLE) {
      TABLE = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0), m = Math.min(3, bytes.length - i);
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (m > 1 ? B64[(n >> 6) & 63] : '') + (m > 2 ? B64[n & 63] : '');
    }
    return s;
  }
  function unb64(s) {
    if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
    const out = [];
    for (let i = 0; i < s.length; i += 4) {
      const q = s.slice(i, i + 4), v = [...q].map(ch => B64.indexOf(ch));
      const n = (v[0] << 18) | (v[1] << 12) | ((v[2] ?? 0) << 6) | (v[3] ?? 0);
      out.push((n >> 16) & 255);
      if (q.length > 2) out.push((n >> 8) & 255);
      if (q.length > 3) out.push(n & 255);
    }
    const bytes = Uint8Array.from(out);
    return b64(bytes) === s ? bytes : null;            // only the one way of writing it (unused bits can't hide a typo)
  }
  const ascii = s => Uint8Array.from([...s].map(ch => ch.charCodeAt(0)));
  const num = v => typeof v === 'number' ? v >>> 0 : parseInt(v, 16) >>> 0;

  function checkOutfit(kits, label, flag, code) {
    if (!Number.isInteger(flag) || flag < 0 || flag > 999) throw fail(code, 'flag');
    if (kits.some(([g, s]) => !g || !s)) throw fail(code, 'zero hash');
    if (new Set(kits.map(k => k[0])).size !== kits.length) throw fail(code, 'a garment twice');
    if (kits.length && !label) throw fail(code, 'no name');
    if (!kits.length && flag) throw fail(code, 'flag without garments');
  }

  // ---- the code
  function encode(who, kits, label, flag = 0) {
    if (!LETTER[who]) throw fail('share_bad_code', 'character');
    const ks = (kits || []).map(([g, s]) => [num(g), num(s)]), lab = label ? num(label) : 0;
    if (ks.length > MAX_KITS) throw fail('share_bad_code', 'kits');
    checkOutfit(ks, lab, flag, 'share_bad_code');
    const states = [];
    for (const [, s] of ks) if (!states.includes(s)) states.push(s);
    const body = new Uint8Array(8 + 4 * states.length + 5 * ks.length), dv = new DataView(body.buffer);
    let at = 0;
    dv.setUint32(at, lab); dv.setUint16(at + 4, flag); dv.setUint8(at + 6, states.length); at += 7;
    for (const s of states) { dv.setUint32(at, s); at += 4; }
    dv.setUint8(at++, ks.length);
    for (const [g, s] of ks) { dv.setUint32(at, g); dv.setUint8(at + 4, states.indexOf(s)); at += 5; }
    const letter = LETTER[who], head = ascii(PREFIX + letter), all = new Uint8Array(head.length + body.length);
    all.set(head); all.set(body, head.length);
    const out = new Uint8Array(body.length + 4);
    out.set(body); new DataView(out.buffer).setUint32(body.length, crc32(all));
    return `${PREFIX.replace('SG', 'INF')}-${letter}-${b64(out)}`;   // old SG codes read the same
  }
  // a code pasted from a chat (engine/outfitshare.py candidates, 1.54.0): found in the text from SG<n>-<letter>- on (not
  // inside a link or a word), its characters and the spaces and line breaks inside it, up to anything else; words on the
  // next line are tried without and with each next piece, and the checksum tells which is the code
  const SPACE = '[ \\t\\r\\n\\f\\v\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
  const INVISIBLE = /[­​-‍⁠﻿]/g, DASHES = /[‐-―−﹘﹣－]/g;
  const HEAD = new RegExp(`(^|[^A-Za-z0-9_/-])(SG${SPACE}*(\\d{1,3})${SPACE}*-${SPACE}*([A-Za-z])${SPACE}*-)`, 'i');
  const PIECE = new RegExp(`^${SPACE}*([A-Za-z0-9_-]+)`);
  function candidates(text) {
    if (typeof text !== 'string') throw fail('share_empty');
    if (text.length > MAX_CODE * 4) throw fail('share_too_long');
    const t = text.replace(INVISIBLE, '').replace(DASHES, '-').replace(/(^|[^A-Za-z0-9_/-])INF(?=(?:\s*V)?\s*\d[\s\d]*-)/gi, '$1SG'), m = HEAD.exec(t);
    if (!m) {
      const x = t.replace(new RegExp(`${SPACE}+`, 'g'), '').replace(/^[`'"<>*_|~]+|[`'"<>*_|~]+$/g, '');
      if (!x) throw fail('share_empty');
      if (x.length > MAX_CODE) throw fail('share_too_long');
      return [x];
    }
    const head = `SG${m[3]}-${m[4]}-`, pieces = [];
    let at = m.index + m[0].length, n = 0;
    for (;;) {
      const p = PIECE.exec(t.slice(at));
      if (!p) break;
      pieces.push(p[1]); at += p[0].length; n += p[1].length;
      if (n > MAX_CODE) break;
    }
    const out = [];
    for (let k = 1; k <= pieces.length; k++) {
      const c = head + pieces.slice(0, k).join('');
      for (const x of [c, c.replace(/_+$/, '')]) if (x.length <= MAX_CODE && !out.includes(x)) out.push(x);
    }
    if (!out.length) { if (pieces.length) throw fail('share_too_long'); out.push(head); }
    return out;
  }
  const clean = text => candidates(text)[0];
  function decode(text) {
    let err = null;
    for (const t of candidates(text)) {
      try { return decodeOne(t); } catch (e) { if (e.code !== 'share_checksum') throw e; err = e; }
    }
    throw err;
  }
  function decodeOne(t) {
    const m = /^SG(\d{1,3})-([A-Za-z])-(.*)$/i.exec(t);
    if (!m) throw fail('share_not_code');
    if (Number(m[1]) !== VERSION) throw fail('share_version', m[1]);
    const letter = m[2].toUpperCase();
    if (!WHO[letter]) throw fail('share_bad_code', 'character');
    const raw = unb64(m[3]);
    if (!raw || raw.length < 4) throw fail('share_checksum');
    const body = raw.subarray(0, raw.length - 4), head = ascii(PREFIX + letter), all = new Uint8Array(head.length + body.length);
    all.set(head); all.set(body, head.length);
    if (crc32(all) !== new DataView(raw.buffer, raw.byteOffset).getUint32(raw.length - 4)) throw fail('share_checksum');
    const dv = new DataView(body.buffer, body.byteOffset, body.length), kits = [];
    let label, flag;
    try {
      label = dv.getUint32(0); flag = dv.getUint16(4);
      const ns = dv.getUint8(6); let at = 7;
      if (ns > MAX_KITS) throw fail('share_bad_code', 'states');
      const states = [];
      for (let i = 0; i < ns; i++, at += 4) states.push(dv.getUint32(at));
      const nk = dv.getUint8(at++);
      if (nk > MAX_KITS) throw fail('share_bad_code', 'kits');
      for (let i = 0; i < nk; i++, at += 5) {
        const g = dv.getUint32(at), si = dv.getUint8(at + 4);
        if (si >= ns) throw fail('share_bad_code', 'state index');
        kits.push([g, states[si]]);
      }
      if (at !== body.length) throw fail('share_bad_code', 'trailing bytes');
    } catch (e) { throw e.code ? e : fail('share_bad_code', 'short'); }
    checkOutfit(kits, label, flag, 'share_bad_code');
    return {character: WHO[letter], label: hex(label), flag, kits: kits.map(([g, s]) => [hex(g), hex(s)])};
  }

  // ---- the file
  const hex8 = (v, what) => { if (typeof v !== 'string' || !HEX8.test(v)) throw fail('share_bad_file', what); return parseInt(v, 16) >>> 0; };
  const name = (v, what) => { if (v == null) return null; if (typeof v !== 'string' || [...v].length > MAX_NAME || CTRL.test(v)) throw fail('share_bad_file', what); return v; };
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  function outfit(o, i) {
    const where = `outfit ${i + 1}`;
    if (!isObj(o) || Object.keys(o).some(k => !OUTFIT_KEYS.has(k)) || !['character', 'label', 'kits'].every(k => k in o)) throw fail('share_bad_file', where + ': fields');
    if (!LETTER[o.character] || !Object.hasOwn(LETTER, o.character)) throw fail('share_bad_file', where + ': character');
    const label = hex8(o.label, where + ': label'), flag = o.flag ?? 0;
    if (!Number.isInteger(flag) || flag < 0 || flag > 999) throw fail('share_bad_file', where + ': flag');
    if (!Array.isArray(o.kits) || o.kits.length > MAX_KITS) throw fail('share_bad_file', where + ': kits');
    const ks = o.kits.map(k => { if (!Array.isArray(k) || k.length !== 2) throw fail('share_bad_file', where + ': kits');
      return [hex8(k[0], where + ': garment'), hex8(k[1], where + ': state')]; });
    checkOutfit(ks, label, flag, 'share_bad_file');
    const x = {character: o.character, label: hex(label), flag, kits: ks.map(([g, s]) => [hex(g), hex(s)])};
    const n = name(o.name, where + ': name');
    if (n) x.name = n;
    if (o.pieces != null) {
      if (!isObj(o.pieces) || Object.keys(o.pieces).length > MAX_KITS) throw fail('share_bad_file', where + ': pieces');
      const have = new Set(ks.map(k => k[0])), ps = {};
      for (const [g, v] of Object.entries(o.pieces)) {
        if (!have.has(hex8(g, where + ': pieces'))) throw fail('share_bad_file', where + ': pieces');
        ps[g.toLowerCase()] = name(v, where + ': pieces');
      }
      x.pieces = ps;
    }
    return x;
  }
  const DEFAULT_STATE = '44e21c90';
  function xmlHash32(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    let sl = s.toLowerCase();
    if (sl.startsWith('$0x')) sl = sl.slice(3);
    else if (sl.startsWith('0x')) sl = sl.slice(2);
    else if (sl.startsWith('$')) sl = sl.slice(1);
    if (HEX8.test(sl)) return parseInt(sl, 16) >>> 0;
    if (/^-?\d+$/.test(s)) {
      const n = Number(s);
      if (Number.isInteger(n) && n >= -0x80000000 && n <= 0xffffffff) return n >>> 0;
    }
    return null;
  }
  function xmlWho(v, defaultWho) {
    const s = String(v || '').trim().toLowerCase();
    if (!s) return LETTER[defaultWho] ? defaultWho : 'lucia';
    if (['lucia', 'l', 'female', 'f', 'woman', 'cs_lucia', 'player_one', 'ig_lucia', 'mp_f_freemode_01'].includes(s) || s.includes('lucia')) return 'lucia';
    if (['jason', 'j', 'male', 'm', 'man', 'cs_jason', 'player_zero', 'ig_jason', 'mp_m_freemode_01'].includes(s) || s.includes('jason')) return 'jason';
    return LETTER[defaultWho] ? defaultWho : 'lucia';
  }
  function parseXml(text, defaultWho) {
    if (/<!(?:DOCTYPE|ENTITY)\b/i.test(text)) throw fail('share_bad_file', 'XML entities not allowed');
    if (typeof DOMParser === 'undefined') throw fail('share_bad_file', 'XML parser unavailable');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror') || !doc.documentElement) throw fail('share_bad_file', 'bad XML');
    const tagOf = el => String(el.localName || el.tagName || '').toLowerCase();
    const getVal = (el, names) => {
      const want = new Set(names.map(x => x.toLowerCase()));
      for (const a of [...(el.attributes || [])]) if (want.has(a.name.toLowerCase()) && a.value.trim()) return a.value.trim();
      for (const ch of [...(el.children || [])]) {
        if (want.has(tagOf(ch))) {
          for (const ak of ['value', 'hash', 'id', 'name']) { const av = ch.getAttribute(ak); if (av && av.trim()) return av.trim(); }
          const txt = (ch.textContent || '').trim();
          if (txt) return txt;
        }
      }
      return null;
    };
    const root = doc.documentElement, rtag = tagOf(root);
    const outfitTags = new Set(['outfit', 'wardrobeoutfit', 'pedoutfit', 'coutfit', 'outfitslot']);
    let nodes = [];
    if (outfitTags.has(rtag)) nodes = [root];
    else {
      nodes = [...root.children].filter(ch => outfitTags.has(tagOf(ch)));
      if (!nodes.length) nodes = [...root.querySelectorAll('*')].filter(el => outfitTags.has(tagOf(el)));
      if (!nodes.length) nodes = [root];
    }
    if (nodes.length > MAX_OUTFITS) throw fail('share_too_big');
    const kitTags = new Set(['kit', 'item', 'piece', 'garment', 'component', 'outfitkit', 'part']);
    const contTags = new Set(['kits', 'items', 'pieces', 'garments', 'components', 'outfitkits', 'parts']);
    const defState = parseInt(DEFAULT_STATE, 16) >>> 0, defLabel = parseInt(GENERIC, 16) >>> 0;
    return nodes.map((node, i) => {
      const where = `outfit ${i + 1}`;
      const who = xmlWho(getVal(node, ['character', 'who', 'ped', 'pedmodel', 'model', 'gender']), defaultWho);
      const rawLab = getVal(node, ['label', 'wardrobename', 'labelhash', 'namehash']);
      const label = (rawLab ? xmlHash32(rawLab) : null) ?? defLabel;
      const rawFlag = getVal(node, ['flag', 'flags', 'outfitflag']);
      let flag = rawFlag && /^\d+$/.test(rawFlag) ? Number(rawFlag) : 0;
      if (!Number.isInteger(flag) || flag < 0 || flag > 999) flag = 0;
      const rawName = (getVal(node, ['name', 'title', 'labelname', 'displayname']) || '').replace(CTRL_ALL, ' ').trim().slice(0, MAX_NAME);
      let kNodes = [];
      for (const ch of [...node.children]) {
        const tg = tagOf(ch);
        if (kitTags.has(tg)) kNodes.push(ch);
        else if (contTags.has(tg)) for (const sub of [...ch.children]) kNodes.push(sub);
      }
      if (!kNodes.length) kNodes = [...node.querySelectorAll('*')].filter(el => kitTags.has(tagOf(el)));
      const seen = new Set(), ks = [], pieces = {};
      for (const kn of kNodes) {
        let rawG = getVal(kn, ['garment', 'garmenthash', 'id', 'hash', 'itemhash', 'kithash', 'item', 'value']);
        if (!rawG && (kn.textContent || '').trim()) rawG = kn.textContent.trim();
        const g = xmlHash32(rawG);
        if (!g || seen.has(g)) continue;
        const rawS = getVal(kn, ['state', 'statename', 'wearstate', 'statehash', 'wearstatehash']);
        const st = (rawS ? xmlHash32(rawS) : null) || defState;
        seen.add(g); ks.push([g, st]);
        const pnm = getVal(kn, ['name', 'label', 'displayname']);
        if (pnm && xmlHash32(pnm) == null) {
          const cleanNm = pnm.replace(CTRL_ALL, ' ').trim().slice(0, MAX_NAME);
          if (cleanNm) pieces[hex(g)] = cleanNm;
        }
        if (ks.length >= MAX_KITS) break;
      }
      if (!ks.length) throw fail('share_bad_file', where + ': no garments in XML');
      checkOutfit(ks, label, flag, 'share_bad_file');
      const x = {character: who, label: hex(label), flag, kits: ks.map(([g, s]) => [hex(g), hex(s)])};
      if (rawName) x.name = rawName;
      if (Object.keys(pieces).length) x.pieces = pieces;
      return x;
    });
  }
  function parseFile(text, defaultWho) {
    if (typeof text !== 'string') throw fail('share_bad_file');
    if (new TextEncoder().encode(text).length > MAX_FILE) throw fail('share_too_big');
    const cleanText = text.replace(/^\uFEFF/, '');
    if (cleanText.trimStart().startsWith('<')) return parseXml(cleanText, defaultWho);
    let obj;
    try { obj = JSON.parse(cleanText); } catch { throw fail('share_bad_file', 'not JSON or XML'); }
    if (!isObj(obj)) throw fail('share_bad_file');
    if (LEGACY.includes(obj.format)) {                       // the Outfit editor's earlier export (1.51.0): one outfit
      const extra = Object.keys(obj).some(k => !['format', 'version', 'character', 'slot', 'label', 'labelName', 'flag', 'kits'].includes(k));
      if (obj.version !== 1 || extra) throw fail(obj.version !== 1 ? 'share_version' : 'share_bad_file', 'export');
      const o = {};
      for (const k of ['character', 'label', 'flag', 'kits']) if (k in obj) o[k] = obj[k];
      if (typeof obj.labelName === 'string') o.name = obj.labelName;
      return [outfit(o, 0)];
    }
    if (obj.format !== FILE_FORMAT && obj.format !== OLD_FILE_FORMAT) throw fail('share_bad_file', 'format');
    if (obj.version !== FILE_VERSION) throw fail('share_version', String(obj.version));
    if (Object.keys(obj).some(k => !['format', 'version', 'outfits'].includes(k))) throw fail('share_bad_file', 'fields');
    if (!Array.isArray(obj.outfits) || !obj.outfits.length) throw fail('share_bad_file', 'outfits');
    if (obj.outfits.length > MAX_OUTFITS) throw fail('share_too_big');
    return obj.outfits.map(outfit);
  }
  function buildFile(outfits) {
    const out = outfits.map(o => {
      const x = {character: o.character, label: o.label, flag: o.flag || 0, kits: o.kits.map(k => [k[0], k[1]])};
      if (o.name) x.name = String(o.name).replace(CTRL_ALL, ' ').slice(0, MAX_NAME);
      if (o.pieces && Object.keys(o.pieces).length) x.pieces = Object.fromEntries(Object.entries(o.pieces).filter(([, v]) => v).map(([g, v]) => [g, String(v).replace(CTRL_ALL, ' ').slice(0, MAX_NAME)]));
      return x;
    });
    const text = JSON.stringify({format: FILE_FORMAT, version: FILE_VERSION, outfits: out}, null, 2);
    parseFile(text);                                   // never a file this wouldn't read back
    return text;
  }
  // a file name from an outfit's name: letters, digits and dashes only
  const fileName = base => `${String(base || 'outfit').normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'outfit'}.infamous.json`;
  // an imported outfit made to fit the slot it goes into (engine/outfitshare.py fit, 1.54.0): the flag stays when it is 0
  // or the slot's own, else 0; the name stays when this save lists it for the character, else the game's "Outfit"
  const GENERIC = 'cbe62f7c';
  function fit(o, labels, slotFlag = 0) {
    const x = {...o}, notes = [];
    if (x.kits?.length && x.flag && x.flag !== slotFlag) { notes.push({what: 'flag', from: x.flag, to: 0}); x.flag = 0; }
    const known = new Set([...(labels || []).map(h => String(h).toLowerCase()), GENERIC]);
    if (x.kits?.length && x.label && !known.has(x.label.toLowerCase())) { notes.push({what: 'label', from: x.label, to: GENERIC}); x.label = GENERIC; }
    return [x, notes];
  }
  const api = {encode, decode, clean, candidates, fit, parseFile, buildFile, fileName, crc32, MAX_KITS, MAX_CODE, MAX_FILE, MAX_OUTFITS, FILE_EXT: '.infamous.json'};
  if (typeof window !== 'undefined') window.SGOutfitShare = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
