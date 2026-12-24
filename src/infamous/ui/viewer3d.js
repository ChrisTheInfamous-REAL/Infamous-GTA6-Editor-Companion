// InfamousGTA6 Editor - Copyright (C) 2026 NotHGM - GNU GPL v3 with the additional terms in NOTICE; see LICENSE.
// The 3D viewer behind View in 3D, the Wardrobe's 3D outfit editor and the garage. app.js imports it only when a 3D
// view first opens. It uses three.js 0.170.0 (ui/vendor/three, MIT, unmodified) through the page's import map, and
// meshoptimizer's reference decoder (ui/vendor/meshoptimizer, MIT, unmodified: plain JavaScript, no WASM and no worker,
// so the page's Content-Security-Policy stays as it is) for the InfamousGTA6 Editor assets' EXT_meshopt_compression.
//
// SOURCES. A model is {url, size} (or an ArrayBuffer). Only two kinds of address are ever fetched: this server's
// /api/models3d/file (GTA VI Explorer's files, which the engine fetches and checks, engine/models3d.py) and files of
// the InfamousGTA6 Editor assets base the player set (the page's Content-Security-Policy allows that one origin and no other).
// Every file is checked before it is parsed (checkGlb, the same check as models3d.check_glb, plus meshopt, which this
// viewer decodes itself): a glTF 2.0 binary with all its buffers and images inside it. The loader's URL modifier
// refuses any other address on top, so a model can't make the page load anything from anywhere else. Pictures inside a
// model are read as <img> from blob: URLs (img-src), never fetched, so the demo's connect-src 'self' is enough.
//
// LOOK. Physically based materials as the files have them (normal maps, specular), image-based lighting from three.js's
// RoomEnvironment (made here, nothing downloaded), ACES tone mapping, sRGB output, a soft shadow on a floor, and
// either studio lights (key, fill, rim) or the room light alone. Phones get a lower pixel ratio.
//
// API (one Viewer per 3D view):
//   show(src)                       one model on its own (a garment, a vehicle), framed
//   loadBase(src, {meshLayers})     a character's skinned body: garments then attach to its skeleton
//   setSlot(slot, src, {tint, layer, hides, defer})  add or replace a piece (skinned pieces are bound to the base's
//                                   bones by name; bones the base lacks are grafted under their parent)
//   removeSlot(slot)                take a slot's piece off
//   cull()                          hide the triangles other worn pieces cover (the game's layer masks)
//   setTint(slot, rgb | null)       a garment's colour, multiplied into its material (the preset's RGB)
//   setPose(pose | null)            a body shape: {bones: {name: {t, r, s}}} over the base skeleton's rest pose
//   highlight(slot | null)          make one piece stand out
//   setHidden(slot, hidden)         hide a piece from view only (its layer masks stop applying too)
//   preset(name)                    a camera preset on a character: front, back, left, right, face, torso, legs, feet,
//                                   hands or reset
//   hideBase(test)                  hide the base's meshes whose material name test(name) is true (a piece it wears)
//   loadVehicle(src, {paint})       a vehicle; paint: material-name parts that are its paint
//   setConfig(src)                  another configuration of the vehicle (its paint stays)
//   setPart(name, src | null)       add, replace or remove a part model
//   setPaint(rgb | null)            the paint colour, where the materials allow
//   setLights('studio' | 'room'), setSpin(on), rotate(dx, dy), zoom(f), reset(), resize(), dispose()
// new Viewer(host, {view, quality, spin}): view is the direction the camera looks from; quality 'hd', 'web' or 'simple'
//
// QUALITY (1.54.0, issue #172; ui/quality3d.js keeps the player's pick): 'hd' High, 'web' Normal, 'simple' Simple (the
// phone profile: no smoothing, a pixel ratio of 1, pictures at most SIMPLE_TEX pixels a side, smaller shadows and no
// game room behind the model). A graphics driver that draws in software gets Simple unless the player picked a quality.
// CONTEXT LOSS: when the browser takes a view's WebGL context away (the graphics memory ran out), the view stops
// drawing, the default (a page that can't get it back) is prevented, and the view's host gets an 'sg-3d-lost' event
// (bubbling): the page switches to Simple and shows the view again, so nothing ever reloads the page over it.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {MeshoptDecoder} from './vendor/meshoptimizer/meshopt_decoder_reference.js';

export const MAX_BYTES = 64 << 20;
const OK_REQUIRED = new Set(['EXT_texture_webp', 'KHR_mesh_quantization', 'KHR_texture_transform',
  'KHR_materials_emissive_strength', 'KHR_materials_specular', 'KHR_materials_ior', 'KHR_materials_unlit',
  'KHR_materials_clearcoat', 'KHR_materials_sheen', 'KHR_materials_transmission', 'KHR_materials_volume',
  'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_dispersion',
  'KHR_materials_diffuse_transmission', 'KHR_materials_variants']);
const NEEDS_DECODER = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression',
  'KHR_texture_basisu', 'EXT_texture_avif'];
// the bundled meshopt decoder (meshoptimizer's plain-JavaScript reference decoder, npm meshoptimizer 1.3.0, unmodified:
// no WASM, so the page's CSP needs no 'wasm-unsafe-eval', and no worker) reads these, for the InfamousGTA6 Editor assets only
const DECODED = new Set(['EXT_meshopt_compression']);

export class ModelError extends Error {
  constructor(code, detail) { super(detail || code); this.code = code; }
}

// a glTF binary InfamousGTA6 Editor may show: throws ModelError('bad') if not. meshopt: true lets EXT_meshopt_compression
// through, for the InfamousGTA6 Editor assets only (the web3d export is meshopt-compressed; the decoder is bundled, above)
export function checkGlb(buf, {meshopt = false} = {}) {
  const bad = why => { throw new ModelError('bad', why); };
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 28) bad('too short');
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== 0x46546c67 || v.getUint32(4, true) !== 2 || v.getUint32(8, true) !== buf.byteLength) bad('not glTF 2.0');
  const len = v.getUint32(12, true);
  if (v.getUint32(16, true) !== 0x4e4f534a || 20 + len > buf.byteLength) bad('no JSON chunk');
  let j;
  try { j = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(new Uint8Array(buf, 20, len))); } catch { bad('JSON chunk'); }
  if (!j || typeof j !== 'object' || !String(j.asset?.version || '').startsWith('2.')) bad('asset version');
  const used = new Set([...(j.extensionsUsed || []), ...(j.extensionsRequired || [])]);
  const decoded = x => meshopt && DECODED.has(x);
  if (NEEDS_DECODER.some(x => used.has(x) && !decoded(x))) bad('needs a decoder');
  if ((j.extensionsRequired || []).some(x => !OK_REQUIRED.has(x) && !decoded(x))) bad('required extension');
  for (const k of ['buffers', 'images']) for (const x of j[k] || []) if (!x || typeof x !== 'object' || 'uri' in x) bad(`${k} with a URI`);
  for (const x of j.images || []) if (!('bufferView' in x)) bad('image outside the file');
  return true;
}

// the files read lately, newest last, up to CACHE_BYTES: putting a garment back on (or opening the same outfit again)
// doesn't fetch it again. The bytes only: every use parses its own copy of the model
const CACHE_BYTES = 48 << 20, cache = new Map();
let cached = 0;
function remember(key, buf) {
  if (buf.byteLength > CACHE_BYTES / 4) return;
  if (cache.has(key)) { cached -= cache.get(key).byteLength; cache.delete(key); }
  cache.set(key, buf); cached += buf.byteLength;
  for (const [k, b] of cache) { if (cached <= CACHE_BYTES) break; cache.delete(k); cached -= b.byteLength; }
}
export function forget() { cache.clear(); cached = 0; }

// the bytes of a model, with progress (got, total); credentials only for this server's own address
export async function fetchModel(src, opts = {}) {
  if (src instanceof ArrayBuffer) return src;
  const key = new URL(src.url, location.href).href, hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); opts.onProgress?.(hit.byteLength, hit.byteLength); return hit; }
  const buf = await download(src, opts);
  remember(key, buf);
  return buf;
}
async function download(src, {onProgress, signal} = {}) {
  const url = new URL(src.url, location.href);
  const same = url.origin === location.origin;
  let r;
  try {
    r = await fetch(url.href, {credentials: same ? 'same-origin' : 'omit', referrerPolicy: 'no-referrer', mode: same ? 'same-origin' : 'cors', signal});
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ModelError('offline', String(e?.message || e));
  }
  if (!r.ok) {
    let code = '';
    try { code = (await r.json()).error || ''; } catch { /* a file host's own error page */ }
    throw new ModelError(code === 'models3d_off' ? 'off' : r.status === 404 || code === 'models3d_unknown' ? 'none'
      : code === 'models3d_bad' ? 'bad' : code === 'models3d_too_large' ? 'large' : 'offline', `HTTP ${r.status}`);
  }
  const total = Number(r.headers.get('Content-Length')) || src.size || 0;
  if (total > MAX_BYTES) throw new ModelError('large');
  if (!r.body || !onProgress) return r.arrayBuffer();
  const reader = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    got += value.byteLength;
    if (got > MAX_BYTES) { reader.cancel(); throw new ModelError('large'); }
    parts.push(value);
    onProgress(got, total);
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out.buffer;
}

export const disposeTree = root => root?.traverse(o => {
  if (o.geometry) o.geometry.dispose();
  for (const m of [].concat(o.material || [])) {
    for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
    m.dispose();
  }
});
const meshesOf = root => { const out = []; root?.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
const matName = m => String(m?.name || '');
// each mesh its own materials, so a tint or a paint never reaches another piece that shared one
function ownMaterials(root) {
  for (const o of meshesOf(root)) {
    if (o.userData.sgOwn) continue;
    o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
    for (const m of [].concat(o.material)) if (m.color) m.userData.sgBase = m.color.clone();
    o.userData.sgOwn = true;
  }
}
function colourOf(rgb) {
  if (rgb == null || rgb === '') return null;
  const c = new THREE.Color();
  if (Array.isArray(rgb)) c.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
  else if (/^#[0-9a-f]{6}$/i.test(String(rgb))) c.set(String(rgb));
  else throw new ModelError('bad', 'colour');
  return c;
}
function tintTree(root, rgb, test = () => true) {
  const c = colourOf(rgb);
  ownMaterials(root);
  for (const o of meshesOf(root)) for (const m of [].concat(o.material)) {
    if (!m.color || !test(matName(m))) continue;
    m.color.copy(c || m.userData.sgBase || new THREE.Color(1, 1, 1));
    if (!m.map && /hair/i.test(matName(m))) {
      if ('roughness' in m) m.roughness = Math.max(m.roughness ?? 0.72, 0.72);
      if ('metalness' in m) m.metalness = 0;
    }
    m.needsUpdate = true;
  }
}

// a phone, a small screen or a connection the browser says is slow or metered: the light settings
export function lowEnd() {
  const c = typeof navigator !== 'undefined' ? navigator.connection : null;
  return !!(c && (c.saveData || /(?:^|-)(?:2g|3g)$/.test(String(c.effectiveType || ''))))
    || (typeof matchMedia === 'function' && matchMedia('(max-width: 720px), (pointer: coarse)').matches);
}

// the graphics driver's name, where the browser tells it (for Simple on a driver that draws in software)
function gpuName(gl) {
  try {
    const x = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch { return ''; }
}
// a picture made smaller for Simple: at most max pixels a side (the shape kept), drawn into a canvas once loaded
export function shrinkTexture(tex, max) {
  const im = tex?.image, w = im?.naturalWidth || im?.width || 0, h = im?.naturalHeight || im?.height || 0;
  if (!w || !h || Math.max(w, h) <= max || typeof document === 'undefined') return false;
  const k = max / Math.max(w, h), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  try { c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); } catch { return false; }
  tex.image = c;
  tex.needsUpdate = true;
  return true;
}

// ---- BACKDROPS (1.53.0): the game's own rooms around the subject, from the InfamousGTA6 Editor assets (manifest.json
// "backdrops", tools' web3d export of two interiors, meshopt-compressed like the other files): the Y hotel safehouse's
// walk-in wardrobe, where the game's outfit menu stands the player, behind a character or a garment, and a mod shop's
// workshop around a car. Each file is cut into chunks (floor, ceiling, twelve slices around the spot in two rings), and
// the slices between the camera and the subject are hidden as it turns (a cut-away), so the whole room never blocks
// the view. The backdrop is fetched only after the model is on show, and anything wrong with it (no entry, offline, a
// bad file) leaves the plain background, silently. "Simple background" (a button over the view, remembered in
// localStorage) keeps the plain one: on by default with Data Saver, and on a phone or small screen whose first frames
// with the room are slow. Nothing in it moves, so reduced motion changes nothing here.
let backdropsOf = () => null;
// app.js: before a heavy load (the game room), guard(kind) answers a function to call once it is over (the page keeps
// its unsaved edits and marks the load, ui/quality3d.js begin())
let guardOf = () => () => {};
export function setGuard(f) { guardOf = typeof f === 'function' ? f : () => () => {}; }
const SIMPLE_TEX = 512;                   // Simple: no picture larger than this a side
const Q3 = () => (typeof window !== 'undefined' && window.SGQuality3D) || null;
// app.js: a function giving {wardrobe: src, garage: src} (manifest.json's backdrops), read each time a view is framed
export function setBackdrops(get) { backdropsOf = typeof get === 'function' ? get : () => get || null; }
const BD_PREF = 'sg.backdrop';            // '1' simple (picked), '0' the room (picked), 'auto' simple after slow frames
function bdPref() { try { return localStorage.getItem(BD_PREF) || ''; } catch { return ''; } }
function bdSetPref(v) { try { localStorage.setItem(BD_PREF, v); } catch { /* private mode: this page only */ } }
const saveData = () => !!(typeof navigator !== 'undefined' && navigator.connection?.saveData);
export function simpleBackground() { const p = bdPref(); return p === '1' || p === 'auto' || (!p && saveData()); }
// per room: the clear colour around it, image-based light, the studio lights' colour and strength, the room's lamps
// (point lights from the file's own, hd only) and how much the room's materials are toned down, so the subject (lit by
// the key and a rim light) stays the brightest thing in view
const BD_LOOK = {
  wardrobe: {bg: 0x0c0806, env: 0.38, key: [0xffe6cc, 2.3], fill: [0xffd9b0, 0.5], rim: [0xffcf9a, 1.9], lamps: 3, lamp: 2.2, tone: 0.78},
  garage: {bg: 0x0a0b0d, env: 0.62, key: [0xffffff, 1.25], fill: [0xe4ecff, 0.35], rim: [0xd2deff, 0.8], lamps: 2, lamp: 6, tone: 0.82},
};
// where a lone garment's body would stand: the floor under the skeleton's root, in the files' body space
const BODY_FLOOR = -1.03;

// a body mesh's or a garment's layer mask: 64 hex digits, bit n-1 for region n, highest digit first
function maskBits(mask) {
  const out = new Uint8Array(256);
  if (typeof mask !== 'string' || !/^[0-9a-f]{1,64}$/i.test(mask)) return out;
  for (let n = 1; n < 256; n++) {
    const bit = n - 1, i = bit >> 2;
    if (i < mask.length && (parseInt(mask[mask.length - 1 - i], 16) >> (bit & 3)) & 1) out[n] = 1;
  }
  return out;
}
const sameRest = (a, b) => a.position.distanceTo(b.position) < 1e-3 && a.scale.distanceTo(b.scale) < 1e-3
  && Math.abs(a.quaternion.dot(b.quaternion)) > 0.99999;
const HIGHLIGHT = new THREE.Color(0.22, 0.42, 1);

export class Viewer {
  // host: the element the canvas goes in. onChange(): after anything is drawn differently (for the page's status)
  // view: the direction the camera looks from, [x, y, z] (vehicles face -z, so they are looked at from the front)
  // quality: 'hd' (full pixel ratio, sharper shadows) or 'web' (phones). spin: turn slowly on its own (a turntable)
  // backdrop: 'wardrobe', 'garage' or null, the game room drawn around the subject (BACKDROPS below); a viewer with a
  // floor gets the wardrobe unless it says otherwise
  constructor(host, {onChange, view = [0.55, 0.28, 1], quality, spin = false, lights = 'studio', floor = true, backdrop} = {}) {
    this.host = host;
    this.view = new THREE.Vector3(...view).normalize();
    this.onChange = onChange || (() => {});
    this.quality = quality === 'simple' || quality === 'web' ? quality : quality !== 'hd' && lowEnd() ? 'web' : 'hd';
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({antialias: this.quality !== 'simple', alpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance'});
    } catch (e) { throw new ModelError('webgl', String(e?.message || e)); }
    if (!renderer.getContext()) throw new ModelError('webgl');
    // a driver that draws in software: Simple, unless the player picked a quality themselves
    this.gpu = gpuName(renderer.getContext());
    this.software = !!Q3()?.softwareGpu(this.gpu);
    if (this.software && this.quality === 'web' && !Q3()?.picked()) this.quality = 'simple';
    // the context taken away (graphics memory ran out): stop drawing and tell the page (CONTEXT LOSS above)
    this.lost = false;
    this.onLost = e => {
      e.preventDefault();
      if (this.disposing || this.lost) return;
      this.lost = true;
      cancelAnimationFrame(this.raf); this.raf = 0;
      if (this.bd) { this.bd.job++; cancelAnimationFrame(this.bd.timer); }
      try { host.dispatchEvent(new CustomEvent('sg-3d-lost', {bubbles: true, detail: {quality: this.quality}})); } catch { /* no DOM events */ }
    };
    renderer.domElement.addEventListener('webglcontextlost', this.onLost);
    renderer.setPixelRatio(this.quality === 'simple' ? 1 : Math.min(window.devicePixelRatio || 1, this.quality === 'hd' && !lowEnd() ? 2 : 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = floor;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.tabIndex = -1;
    host.append(renderer.domElement);
    this.renderer = renderer;
    this.anisotropy = this.quality === 'simple' ? 1 : Math.min(renderer.capabilities.getMaxAnisotropy?.() || 1, this.quality === 'hdplus' ? 16 : this.quality === 'hd' ? 8 : 4);
    this.scene = new THREE.Scene();
    // image-based light: three.js's room, made here (no picture downloaded), prefiltered once per viewer
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.envMap = pmrem.fromScene(room, 0.04).texture;
    room.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
    pmrem.dispose();
    this.scene.environment = this.envMap;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
    // three-point studio lights; the key casts the floor's shadow
    this.lights = new THREE.Group();
    this.key = new THREE.DirectionalLight(0xfff4e8, 2.2);
    this.key.position.set(2.2, 4.2, 3.2);
    this.key.castShadow = floor;
    const sm = {hd: 2048, web: 1024, simple: 512}[this.quality];
    this.key.shadow.mapSize.set(sm, sm);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 4;
    this.fill = new THREE.DirectionalLight(0xdfe8ff, 0.7); this.fill.position.set(-3.5, 1.6, 2);
    this.rim = new THREE.DirectionalLight(0xc8d6ff, 1.4); this.rim.position.set(-1.5, 3, -4);
    this.lights.add(this.key, this.key.target, this.fill, this.rim);
    this.scene.add(this.lights);
    this.ground = null;                   // a shadow-catching floor under a character or a piece
    if (floor) {
      this.ground = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShadowMaterial({opacity: 0.32}));
      this.ground.rotation.x = -Math.PI / 2;
      this.ground.receiveShadow = true;
      this.ground.visible = false;
      this.scene.add(this.ground);
    }
    this.setLights(lights, false);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 1.6;
    this.controls.addEventListener('change', () => this.render());
    // a model's file holds every resource; anything else it might name is refused here as well
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(u => (/^(blob|data):/.test(u) ? u : 'data:,'));
    this.loader = new GLTFLoader(manager);
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    // pictures as <img> (img-src blob:) rather than fetch() + createImageBitmap, which needs connect-src blob:
    this.loader.register(parser => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return {name: 'sg_img'}; });
    this.slots = new Map();               // slot -> {root, tint, bound, layer, hides}
    this.base = null;                     // {root, bones: Map name -> Bone, rest: Map name -> [p, q, s], layers}
    this.vehicle = null;                  // {root, paint: [name parts], colour}
    this.parts = new Map();               // vehicle part name -> root
    this.lit = null;                      // the highlighted slot
    this.home = null;                     // the framed view, for reset()
    this.raf = 0;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    if (spin) this.setSpin(true);
    this.bdInit(backdrop === undefined ? (floor ? 'wardrobe' : null) : backdrop);
  }

  // ---- loading. meshopt: the file is one of the InfamousGTA6 Editor assets (fetched from the assets address, never from GTA VI
  // Explorer), so a meshopt-compressed one is decoded
  async parse(buf, {meshopt = false} = {}) {
    checkGlb(buf, {meshopt});
    const gltf = await new Promise((res, rej) => this.loader.parse(buf, '', res, e => rej(new ModelError('bad', String(e?.message || e)))));
    return this.prepare(gltf.scene);
  }
  async open(src, opts) { return this.parse(await fetchModel(src, opts), {meshopt: !!src?.meshopt}); }
  // shadows, sharper textures at an angle, and the room's light on every material. Strand hair (line segments, one
  // pixel wide in WebGL) becomes strands of a real width, with the file's own colours
  prepare(obj) {
    const lines = [];
    obj.traverse(o => { if ((o.isLineSegments || o.isLine) && !o.isLineSegments2) lines.push(o); });
    for (const o of lines) {
      const g = o.geometry, pos = g.getAttribute('position'), col = g.getAttribute('color');
      if (!pos) continue;
      const idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count;
      const seg = o.isLineSegments ? n - (n % 2) : Math.max(0, (n - 1) * 2);
      const at = k => (idx ? idx[k] : k), order = i => (o.isLineSegments ? at(i) : at((i >> 1) + (i & 1)));
      const P = new Float32Array(seg * 3), C = new Float32Array(seg * 3);
      for (let i = 0; i < seg; i++) {
        const v = order(i);
        P[i * 3] = pos.getX(v); P[i * 3 + 1] = pos.getY(v); P[i * 3 + 2] = pos.getZ(v);
        if (col) { C[i * 3] = col.getX(v); C[i * 3 + 1] = col.getY(v); C[i * 3 + 2] = col.getZ(v); }
      }
      let len = 0;
      for (let i = 0; i + 1 < seg; i += 2) len += Math.hypot(P[i * 3 + 3] - P[i * 3], P[i * 3 + 4] - P[i * 3 + 1], P[i * 3 + 5] - P[i * 3 + 2]);
      len /= Math.max(1, seg / 2);                 // brows and lashes have short segments: thinner strands
      const lg = new LineSegmentsGeometry();
      lg.setPositions(P);
      if (col) lg.setColors(C);
      const mat = new LineMaterial({color: col ? 0xffffff : 0x2a1a10, vertexColors: !!col, worldUnits: true,
        linewidth: /lash/i.test(o.name) ? 0.00025 : /brow/i.test(o.name) ? 0.0004
          : Math.max(0.00025, Math.min(this.quality === 'hd' ? 0.0011 : 0.0016, len * 0.12)), alphaToCoverage: false});
      mat.resolution.set(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight));
      const ribbon = new LineSegments2(lg, mat);
      ribbon.name = o.name;
      ribbon.position.copy(o.position); ribbon.quaternion.copy(o.quaternion); ribbon.scale.copy(o.scale);
      o.parent.add(ribbon);
      o.parent.remove(o);
      g.dispose(); [].concat(o.material || []).forEach(m => m.dispose());
    }
    const small = new Set();
    obj.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        for (const m of [].concat(o.material || [])) {
          if (this.quality === 'simple') for (const v of Object.values(m)) if (v?.isTexture && !small.has(v)) { small.add(v); shrinkTexture(v, SIMPLE_TEX); }
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'specularIntensityMap', 'specularColorMap']) if (m[k]) m[k].anisotropy = this.anisotropy;
          if ('envMapIntensity' in m) m.envMapIntensity = 1;
        }
      }
    });
    return obj;
  }

  clear() {
    for (const c of [...this.root.children]) { this.root.remove(c); disposeTree(c); }
    this.slots.clear(); this.parts.clear();
    this.base = null; this.vehicle = null; this.lit = null;
  }

  async show(src, opts) {
    const obj = await this.open(src, opts);
    this.clear();
    this.root.add(obj);
    this.frame();
    return obj;
  }

  // ---- characters
  // meshLayers: {mesh name prefix (the drawable's GUID): layer hash}, which of the other pieces' masks cover each mesh.
  // src may be a single model source or an array of sources (multi-part character base: head, eyes, body_hand, body_feet).
  async loadBase(src, {meshLayers = {}, defer = false, ...opts} = {}) {
    let obj;
    if (Array.isArray(src)) {
      const parts = await Promise.all(src.map(s => this.open(s, opts)));
      if (opts.signal?.aborted) { for (const p of parts) disposeTree(p); throw new DOMException('aborted', 'AbortError'); }
      obj = new THREE.Group();
      obj.name = 'char-base';
      parts.forEach((p, idx) => {
        const s = src[idx];
        const isSkin = !!(s?.skin || (typeof s?.url === 'string' && /body_(?:hand|feet)/i.test(s.url)));
        if (isSkin) {
          ownMaterials(p);
          for (const o of meshesOf(p)) for (const m of [].concat(o.material)) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = 2;
            m.polygonOffsetUnits = 2;
            m.needsUpdate = true;
          }
        }
        obj.add(p);
      });
    } else {
      obj = await this.open(src, opts);
      if (opts.signal?.aborted) { disposeTree(obj); throw new DOMException('aborted', 'AbortError'); }
    }
    this.clear();
    const bones = new Map(), rest = new Map();
    obj.traverse(o => {
      if (!o.isBone || bones.has(o.name)) return;
      bones.set(o.name, o);
      rest.set(o.name, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
    });
    for (const o of meshesOf(obj)) {
      const k = Object.keys(meshLayers).find(g => o.name.startsWith(g));
      if (k) o.userData.sgLayer = meshLayers[k];
    }
    if (defer) obj.visible = false;
    this.root.add(obj);
    this.base = {root: obj, bones, rest, pose: null};
    if (!defer) this.frame();
    this.startIdle();
    return obj;
  }
  useBase(obj) {
    this.clear();
    const bones = new Map(), rest = new Map();
    obj.traverse(o => {
      if (!o.isBone || bones.has(o.name)) return;
      bones.set(o.name, o);
      rest.set(o.name, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
    });
    this.root.add(obj);
    this.base = {root: obj, bones, rest, pose: null};
    this.frame();
    return obj;
  }
  // Subtle natural breathing & idle sway for Lucia/Jason in the 3D Wardrobe
  startIdle() {
    this.stopIdle();
    if (!this.base || this.quality === 'simple') return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t0 = performance.now();
    const step = (now) => {
      if (!this.renderer || this.disposing || !this.base?.root || this.lost) { this._idleRaf = 0; return; }
      const sec = (now - t0) * 0.001;
      const breath = Math.sin(sec * 1.65);
      const sway = Math.sin(sec * 0.65);
      this.base.root.position.y = breath * 0.0045;
      this.base.root.rotation.y = sway * 0.018;
      this.render();
      this._idleRaf = requestAnimationFrame(step);
    };
    this._idleRaf = requestAnimationFrame(step);
  }
  stopIdle() {
    if (this._idleRaf) { cancelAnimationFrame(this._idleRaf); this._idleRaf = 0; }
    if (this.base?.root) { this.base.root.position.y = 0; this.base.root.rotation.y = 0; }
  }
  hideBase(test) {
    if (!this.base) return 0;
    let n = 0;
    for (const o of meshesOf(this.base.root)) {
      const hide = [].concat(o.material).some(m => test(matName(m)));
      o.userData.sgHidden = hide;
      o.visible = !hide;
      n += hide ? 1 : 0;
    }
    this.render();
    return n;
  }
  // a skinned piece's meshes take the base's bones of the same names. A bone the base lacks, or one whose rest pose
  // differs (a garment's own rig bones), is copied under the matching parent, so it follows the body. false: no base,
  // or nothing skinned
  bindToBase(obj) {
    if (!this.base) return false;
    const skinned = meshesOf(obj).filter(o => o.isSkinnedMesh);
    if (!skinned.length) return false;
    const B = this.base.bones, root = B.get('SKEL_ROOT') || this.base.root, mine = new Map(), grafted = [];
    // b: a joint, or a node above one (a parent the file keeps as a plain node because no vertex uses it)
    const pick = b => {
      if (mine.has(b)) return mine.get(b);
      const shared = B.get(b.name);
      if (b.name === 'SKEL_ROOT' && shared) { mine.set(b, shared); return shared; }
      const up = b.parent && !b.parent.isScene && b.parent !== obj && b.parent.parent ? b.parent : null;
      const par = up ? pick(up) : null;
      if (shared && (!par || (sameRest(shared, b) && par === shared.parent))) { mine.set(b, shared); return shared; }
      const nb = new THREE.Bone();
      nb.name = b.name;
      nb.position.copy(b.position); nb.quaternion.copy(b.quaternion); nb.scale.copy(b.scale);
      nb.userData.sgRest = [nb.position.clone(), nb.quaternion.clone(), nb.scale.clone()];
      (par || root).add(nb);
      grafted.push(nb);
      mine.set(b, nb);
      return nb;
    };
    for (const o of skinned) {
      const bones = o.skeleton.bones.map(pick);
      o.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses.map(m => m.clone())), o.bindMatrix);
    }
    obj.userData.sgGrafted = grafted;
    if (this.base.pose) this.poseGrafted(grafted, this.base.pose.bones || {});
    return true;
  }
  // a piece's own copies of body bones (same name, another rest pose) take the body shape's change of that bone
  poseGrafted(list, pose) {
    const rest = this.base.rest, q = new THREE.Quaternion();
    for (const b of list) {
      const [p0, q0, s0] = b.userData.sgRest || [];
      if (!p0) continue;
      b.position.copy(p0); b.quaternion.copy(q0); b.scale.copy(s0);
      const x = pose[b.name], r = rest.get(b.name);
      if (!x || !r) continue;
      if (Array.isArray(x.t) && x.t.length === 3) b.position.add(new THREE.Vector3().fromArray(x.t).sub(r[0]));
      if (Array.isArray(x.r) && x.r.length === 4) b.quaternion.premultiply(q.fromArray(x.r).normalize().multiply(r[1].clone().invert()));
      if (Array.isArray(x.s) && x.s.length === 3) b.scale.multiply(new THREE.Vector3().fromArray(x.s).divide(r[2]));
    }
  }
  async setSlot(slot, src, {tint = null, layer = '', hides = [], fabric = false, defer = false, ...opts} = {}) {
    const obj = await this.open(src, opts);
    if (opts.signal?.aborted) { disposeTree(obj); throw new DOMException('aborted', 'AbortError'); }
    return this.putSlot(slot, obj, {tint, layer, hides, fabric, defer});
  }
  // a parsed piece into a slot (setSlot, or the page's own loading of several at once)
  putSlot(slot, obj, {tint = null, layer = '', hides = [], fabric = false, defer = false} = {}) {
    this.removeSlot(slot, false);
    const bound = this.bindToBase(obj);
    (bound ? this.base.root : this.root).add(obj);
    for (const o of meshesOf(obj)) {
      o.userData.sgLayer = typeof layer === 'string' ? layer : '';
      if (fabric) {
        ownMaterials(o);
        for (const m of [].concat(o.material)) {
          if (!m.metalnessMap && typeof m.metalness === 'number' && m.metalness > 0.3) {
            m.metalness = 0.05;
            if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.72);
            m.needsUpdate = true;
          }
        }
      }
    }
    this.slots.set(slot, {root: obj, tint: null, bound, layer, hides: Array.isArray(hides) ? hides : []});
    if (tint != null) this.setTint(slot, tint, false);
    if (this.lit === slot) this.highlight(slot, false);
    if (defer) return obj;
    if (this.base) this.cull();
    if (!this.base && this.slots.size === 1) this.frame(); else this.render();
    return obj;
  }
  removeSlot(slot, draw = true) {
    const s = this.slots.get(slot);
    if (!s) return false;
    s.root.parent?.remove(s.root);
    for (const b of s.root.userData.sgGrafted || []) b.parent?.remove(b);
    disposeTree(s.root);
    this.slots.delete(slot);
    if (draw) { if (this.base) this.cull(); this.render(); }
    return true;
  }
  // the game's layer rule: a triangle of a mesh on layer L is hidden when its three vertices' regions (COLOR_1's first
  // byte) are all in the masks other worn pieces give for L. An inner garment the outer ones cover mostly goes whole,
  // so it can't poke through
  cull(draw = true) {
    const owners = [{root: this.base?.root, base: true}, ...[...this.slots.entries()].filter(([, s]) => !s.hidden).map(([k, s]) => ({...s, key: k}))];
    for (const own of owners) {
      if (!own.root) continue;
      for (const o of meshesOf(own.root)) {
        const g = o.geometry, layer = o.userData.sgLayer;
        if (!g.index) continue;
        if (!o.userData.sgIndex) o.userData.sgIndex = g.index.array.slice();
        const all = o.userData.sgIndex, reg = g.getAttribute('color_1');
        const masks = layer && reg ? owners.filter(x => x !== own).flatMap(x => (x.hides || []).filter(h => Array.isArray(h) && h[0] === layer).map(h => h[1])) : [];
        o.visible = o.userData.sgHidden !== true;
        if (!masks.length) { if (g.index.count !== all.length) g.setIndex(new THREE.BufferAttribute(all, 1)); continue; }
        const hide = new Uint8Array(256);
        for (const m of masks) { const b = maskBits(m); for (let n = 1; n < 256; n++) hide[n] |= b[n]; }
        const r = i => Math.round(reg.getX(i) * 255), keep = new (all.constructor)(all.length);
        let k = 0;
        for (let t = 0; t < all.length; t += 3) {
          const a = all[t], b = all[t + 1], c = all[t + 2];
          if (hide[r(a)] && hide[r(b)] && hide[r(c)]) continue;
          keep[k++] = a; keep[k++] = b; keep[k++] = c;
        }
        g.setIndex(new THREE.BufferAttribute(keep.slice(0, k), 1));
        if (!own.base && k < all.length * 0.5) o.visible = false;
      }
    }
    if (draw) this.render();
  }
  setTint(slot, rgb, draw = true) {
    const s = this.slots.get(slot);
    if (!s) return false;
    tintTree(s.root, rgb);
    s.tint = rgb ?? null;
    if (draw) this.render();
    return true;
  }
  // a body shape: per bone glTF TRS (absolute) over the rest pose; null goes back to the base's own shape
  setPose(pose, draw = true) {
    if (!this.base) return false;
    const {bones, rest} = this.base, list = pose && typeof pose.bones === 'object' ? pose.bones : {};
    for (const [name, b] of bones) { const r = rest.get(name); b.position.copy(r[0]); b.quaternion.copy(r[1]); b.scale.copy(r[2]); }
    const num = v => Array.isArray(v) && v.every(Number.isFinite);
    for (const [name, x] of Object.entries(list)) {
      const b = bones.get(name);
      if (!b || !x) continue;
      if (num(x.t) && x.t.length === 3) b.position.fromArray(x.t);
      if (num(x.r) && x.r.length === 4) b.quaternion.fromArray(x.r).normalize();
      if (num(x.s) && x.s.length === 3) b.scale.fromArray(x.s);
    }
    this.base.pose = pose || null;
    for (const sl of this.slots.values()) this.poseGrafted(sl.root.userData.sgGrafted || [], list);
    if (draw) this.render();
    return true;
  }
  // a piece hidden from view (a preview only: the outfit keeps it); the body under it shows again
  setHidden(slot, hidden, draw = true) {
    const s = this.slots.get(slot);
    if (!s || !!s.hidden === !!hidden) return false;
    s.hidden = !!hidden;
    s.root.visible = !hidden;
    if (this.base) this.cull(false);
    if (draw) this.render();
    return true;
  }
  // camera presets on a character: the whole body from four sides, or close on the face, torso, legs, feet or hands
  preset(name) {
    if (name === 'reset' || !this.base || !this.home) { this.reset(); return; }
    this.base.root.updateMatrixWorld(true);
    const at = n => { const b = this.base.bones.get(n); return b ? b.getWorldPosition(new THREE.Vector3()) : null; };
    const far = this.home.position.distanceTo(this.home.target), c = this.home.target.clone();
    const dirs = {front: [0, 0.08, 1], back: [0, 0.08, -1], left: [1, 0.08, 0], right: [-1, 0.08, 0]};
    let target = c, dir = dirs[name], dist = far;
    const close = {face: [['SKEL_Head'], 0.22, [0.15, 0.05, 1]], torso: [['SKEL_Spine3', 'SKEL_Spine2'], 0.5, [0.2, 0.05, 1]],
      legs: [['SKEL_L_Calf', 'SKEL_R_Calf'], 0.62, [0.2, 0.05, 1]], feet: [['SKEL_L_Foot', 'SKEL_R_Foot'], 0.34, [0.3, 0.35, 1]],
      hands: [['SKEL_R_Hand'], 0.3, [-0.55, 0.15, 1]]}[name];
    if (close) {
      const ps = close[0].map(at).filter(Boolean);
      if (ps.length) {
        target = ps.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(ps.length);
        if (name === 'legs' || name === 'feet') { const l = at('SKEL_L_Foot'), r = at('SKEL_R_Foot'); if (l && r) target.x = (l.x + r.x) / 2; }
        dist = far * close[1];
        dir = close[2];
      } else {
        // Static multi-part character base (no skeleton): aim by anatomical height ratio of the base bounding box
        const box = new THREE.Box3().setFromObject(this.base.root, true);
        if (box.isEmpty()) return;
        const h = box.max.y - box.min.y, w = box.max.x - box.min.x, cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
        const ratios = {face: [cx, 0.90, 0.24], torso: [cx, 0.67, 0.48], legs: [cx, 0.34, 0.58], feet: [cx, 0.08, 0.34], hands: [box.min.x + w * 0.14, 0.54, 0.32]}[name];
        if (!ratios) return;
        target = new THREE.Vector3(ratios[0], box.min.y + h * ratios[1], cz);
        dist = far * ratios[2];
        dir = close[2];
      }
    }
    if (!dir) return;
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(new THREE.Vector3(...dir).normalize(), Math.max(dist, this.controls.minDistance));
    this.controls.update();
  }
  // one piece glows faintly in the page's accent colour; null: none
  highlight(slot, draw = true) {
    for (const [k, s] of this.slots) {
      const on = k === slot;
      ownMaterials(s.root);
      for (const o of meshesOf(s.root)) for (const m of [].concat(o.material)) {
        if (!m.emissive) continue;
        if (!m.userData.sgEmissive) m.userData.sgEmissive = [m.emissive.clone(), m.emissiveIntensity];
        if (on) { m.emissive.copy(HIGHLIGHT); m.emissiveIntensity = 0.7; }
        else { m.emissive.copy(m.userData.sgEmissive[0]); m.emissiveIntensity = m.userData.sgEmissive[1]; }
      }
    }
    this.lit = this.slots.has(slot) ? slot : null;
    if (draw) this.render();
    return this.lit != null;
  }

  // ---- vehicles
  async loadVehicle(src, {paint = [], ...opts} = {}) {
    const obj = await this.open(src, opts);
    const keep = this.vehicle?.colour ?? null;
    this.clear();
    this.root.add(obj);
    this.vehicle = {root: obj, paint: paint.filter(p => typeof p === 'string' && p), colour: null};
    if (keep != null) this.setPaint(keep, false);
    this.frame();
    return obj;
  }
  async setConfig(src, opts) {
    if (!this.vehicle) throw new ModelError('none');
    const {paint, colour} = this.vehicle, parts = [...this.parts.keys()];
    const obj = await this.open(src, opts);
    this.root.remove(this.vehicle.root); disposeTree(this.vehicle.root);
    for (const k of parts) this.setPart(k, null);
    this.root.add(obj);
    this.vehicle = {root: obj, paint, colour: null};
    if (colour != null) this.setPaint(colour, false);
    this.render();
    return obj;
  }
  async setPart(name, src, opts) {
    const old = this.parts.get(name);
    if (old) { old.parent?.remove(old); disposeTree(old); this.parts.delete(name); }
    if (src == null) { this.render(); return null; }
    const obj = await this.open(src, opts);
    (this.vehicle?.root || this.root).add(obj);
    this.parts.set(name, obj);
    if (this.vehicle?.colour != null) tintTree(obj, this.vehicle.colour, n => this.vehicle.paint.some(p => n.includes(p)));
    this.render();
    return obj;
  }
  setPaint(rgb, draw = true) {
    if (!this.vehicle || !this.vehicle.paint.length) return false;
    const test = n => this.vehicle.paint.some(p => n.includes(p));
    tintTree(this.vehicle.root, rgb, test);
    for (const p of this.parts.values()) tintTree(p, rgb, test);
    this.vehicle.colour = rgb ?? null;
    if (draw) this.render();
    return true;
  }


  // ---- view
  // studio: key, fill and rim lights over the room's light; room: the room's light alone (softer, flatter)
  setLights(mode, draw = true) {
    this.lightMode = mode === 'room' ? 'room' : 'studio';
    const studio = this.lightMode === 'studio';
    this.fill.visible = this.rim.visible = studio;
    this.key.intensity = studio ? 2.2 : 0.9;
    this.scene.environmentIntensity = studio ? 0.7 : 1.15;
    if (this.bd?.on) this.bdLook(true, true);
    if (this.sixGar?.on) this.sixGarageLook(true, this.sixGar.cache.get(this.sixGar.activeId)?.env || null);
    if (draw) this.render();
  }
  // a slow turn, for a piece on its own; stops for good with dispose()
  setSpin(on) {
    this.controls.autoRotate = !!on;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!on) return;
    let last = performance.now();
    const tick = now => {
      if (!this.renderer || !this.controls.autoRotate) return;
      this.controls.update((now - last) / 1000);
      last = now;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  frame() {
    if (this.base?.root) this.base.root.visible = true;
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root, true);
    if (box.isEmpty()) { this.render(); return; }
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.length() / 2, 0.05);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    // a standing character (arms out, so not much taller than wide): fit full height (incl. hair/hat) with clean headroom
    // and space above the bottom camera chips; anything else uses its bounding sphere
    const isChar = !!this.base;
    const tall = isChar || size.y > Math.max(size.x, size.z) * 1.2;
    const t = Math.tan(fov / 2);
    const vPad = isChar ? 0.62 : 0.54;
    const dist = tall ? Math.max(size.y * vPad / t, size.x * 0.56 / (t * this.camera.aspect)) + size.z / 2
      : r / Math.sin(Math.min(fov, fov * this.camera.aspect) / 2) * 1.05;
    if (isChar) centre.y -= size.y * 0.04;
    this.controls.target.copy(centre);
    this.camera.near = Math.max(dist / 200, 0.005);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(centre).addScaledVector(this.view, dist);
    this.controls.minDistance = dist * 0.12;
    this.controls.maxDistance = dist * 4;
    this.controls.update();
    this.home = {target: centre.clone(), position: this.camera.position.clone()};
    // the floor under it, the key light's shadow fitted around it
    if (this.ground) {
      this.ground.position.set(centre.x, box.min.y - 0.002, centre.z);
      this.ground.scale.setScalar(Math.max(size.x, size.z) * 1.6 + 0.4);
      this.ground.visible = true;
      const k = this.key, sc = k.shadow.camera, ext = Math.max(size.x, size.y, size.z) * 0.75;
      k.target.position.copy(centre);
      k.position.copy(centre).add(new THREE.Vector3(2.2, 4.2, 3.2).normalize().multiplyScalar(ext * 4));
      sc.left = sc.bottom = -ext; sc.right = sc.top = ext;
      sc.near = ext * 0.5; sc.far = ext * 8;
      sc.updateProjectionMatrix();
    }
    this.bdSchedule();
    this.render();
  }
  reset() {
    if (!this.home) return;
    this.controls.target.copy(this.home.target);
    this.camera.position.copy(this.home.position);
    this.controls.update();
  }
  // turn around the target: dx left/right, dy up/down, in radians
  rotate(dx, dy = 0) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    s.theta -= dx;
    s.phi = THREE.MathUtils.clamp(s.phi - dy, 0.05, Math.PI - 0.05);
    off.setFromSpherical(s);
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
  }
  // f < 1 comes closer, f > 1 moves away, within the distances frame() set
  zoom(f) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const d = THREE.MathUtils.clamp(off.length() * f, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(off.setLength(d));
    this.controls.update();
  }
  resize() {
    if (!this.renderer) return;
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.root.traverse(o => { if (o.isLineSegments2) o.material.resolution.set(w, h); });
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.bd?.btn?.classList.toggle('is-compact', w < 760);
    this.render();
  }
  // ---- backdrop (BACKDROPS above). kind: 'wardrobe' or 'garage'
  bdInit(kind) {
    this.bd = {kind: BD_LOOK[kind] ? kind : null, root: null, chunks: [], lamps: [], on: false, state: 'idle', job: 0, btn: null,
      saved: null, colours: [this.key.color.clone(), this.fill.color.clone(), this.rim.color.clone()], timer: 0};
  }
  get bdSrc() {
    if (!this.bd?.kind) return null;
    let all = null;
    try { all = backdropsOf(); } catch { all = null; }
    const s = all?.[this.bd.kind];
    return s && typeof s.url === 'string' ? s : null;
  }
  // the toggle over the view, once there is a backdrop to show
  bdButton() {
    if (!this.bd?.kind || !this.host || !this.bdSrc) return;
    let b = this.bd.btn;
    if (!b) {
      b = this.bd.btn = document.createElement('button');
      b.type = 'button';
      b.className = 'bd3-toggle';
      b.title = 'Show a plain background instead of the game’s room';
      const box = document.createElement('span'); box.className = 'bd3-box'; box.setAttribute('aria-hidden', 'true');
      const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'bd3-icon'); svg.setAttribute('aria-hidden', 'true');
      path.setAttribute('d', 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5');    // a picture: the plain background
      svg.append(path);
      const txt = document.createElement('span'); txt.className = 'bd3-label'; txt.textContent = 'Simple background';
      b.append(box, svg, txt);
      b.addEventListener('click', () => this.setSimple(!simpleBackground(), true));
      this.host.append(b);
    }
    b.setAttribute('aria-pressed', String(simpleBackground()));
    b.classList.toggle('is-compact', this.host.clientWidth < 760);   // beside a view's own camera buttons: the icon only
    b.classList.toggle('is-loading', this.bd.state === 'loading');
    b.hidden = this.bd.state === 'failed' || this.quality === 'simple';   // no room to switch off (Simple has none): no button
  }
  // the plain background (true) or the room (false); byUser: remembered for every 3D view
  setSimple(simple, byUser = false) {
    if (!this.bd?.kind) return;
    if (byUser) bdSetPref(simple ? '1' : '0');
    if (simple) this.bdShow(false);
    else if (this.bd.root) this.bdShow(true);
    else if (this.bd.state !== 'loading') { this.bd.state = 'idle'; this.bdSync(); }
    this.bdButton();
    this.render();
  }
  // after frame(): place the room under the subject, loading it first (in an idle moment after the model is drawn)
  // (a microtask: a subclass's frame() finishes setting the camera first)
  bdSchedule() {
    if (!this.bd?.kind || this.bd.queued) return;
    this.bd.queued = true;
    queueMicrotask(() => { this.bd.queued = false; this.bdSync(); });
  }
  bdSync() {
    if (!this.bd?.kind || !this.renderer) return;
    this.bdButton();
    if (this.quality === 'simple' || this.lost || simpleBackground() || !this.bdSrc) { if (this.bd.on) { this.bdShow(false); this.render(); } return; }
    if (this.bd.root) {
      this.bdPlace();
      if (this.bd.on) { this.bd.saved.far = this.controls.maxDistance; this.bdLook(true); } else this.bdShow(true);
      this.render();
      return;
    }
    if (this.bd.state !== 'idle') return;
    this.bd.state = 'loading';
    const job = ++this.bd.job;
    const later = typeof requestIdleCallback === 'function' ? f => requestIdleCallback(f, {timeout: 1500}) : f => setTimeout(f, 300);
    later(() => this.bdLoad(job));
  }
  async bdLoad(job) {
    const src = this.bdSrc;
    let done = () => {};
    try {
      if (!src) throw new ModelError('none');
      if (job !== this.bd.job || !this.renderer) return;
      try { done = (await guardOf('backdrop', this.quality)) || done; } catch { /* the page's guard: never in the way */ }
      if (job !== this.bd.job || !this.renderer) return;
      const obj = await this.parse(await fetchModel(src), {meshopt: true});
      if (job !== this.bd.job || !this.renderer) { disposeTree(obj); return; }
      this.bdAdopt(obj);
      this.bd.state = 'ready';
      if (simpleBackground()) { this.bdButton(); return; }
      this.bdPlace();
      this.bdShow(true);
      this.render();
      this.bdButton();
      this.bdCheckSpeed();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(() => done()));
      else done();
    } catch {
      done();
      if (job === this.bd.job) { this.bd.state = 'failed'; this.bdButton(); }   // the plain background stays
    } finally {
      if (job !== this.bd.job || !this.renderer) done();
    }
  }
  // the file's chunks: floor and ceiling always drawn (the ceiling not from above it), the slices cut away towards the
  // camera; nothing in the room casts a shadow or takes the studio's shadow map (the floor shadow is the Viewer's own)
  bdAdopt(obj) {
    const L = BD_LOOK[this.bd.kind], root = new THREE.Group();
    root.name = 'backdrop';
    root.add(obj);
    obj.updateMatrixWorld(true);
    const chunks = [], tone = new THREE.Color(L.tone, L.tone, L.tone);
    let ceil = Infinity;
    obj.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false;
      rgbOnly(o.geometry);
      for (const m of [].concat(o.material)) {
        if (m.color) m.color.multiply(tone);
        if ('envMapIntensity' in m) m.envMapIntensity = 0.6;
        if (m.emissive && m.emissiveMap) m.emissiveIntensity = 1.4;
      }
      let n = ''; for (let p = o; p && !/^bd_/.test(n); p = p.parent) n = p.name || '';
      const box = new THREE.Box3().setFromObject(o, true), c = box.getCenter(new THREE.Vector3());
      const kind = /^bd_floor/.test(n) ? 'floor' : /^bd_ceil/.test(n) ? 'ceil' : 'slice';
      if (kind === 'ceil') ceil = Math.min(ceil, box.min.y);
      const dx = Math.max(box.min.x, 0, -box.max.x), dz = Math.max(box.min.z, 0, -box.max.z);
      chunks.push({o, kind, az: Math.atan2(c.x, c.z), r0: Math.hypot(dx, dz)});
    });
    this.bd.ceil = ceil;
    // the room's own lamps near the spot (hd: a few point lights, warm in the wardrobe)
    const lamps = (this.bdSrc?.lights || []).slice(0, this.quality === 'hd' ? L.lamps : 0);
    this.bd.lamps = lamps.map(l => {
      const p = new THREE.PointLight(new THREE.Color(l.colour || '#ffd2a0'), L.lamp, 6, 2);
      p.position.fromArray(l.p);
      root.add(p);
      return p;
    });
    root.visible = false;
    this.scene.add(root);
    this.bd.root = root; this.bd.chunks = chunks;
  }
  // the spot (the backdrop's origin) under the subject: on the floor it stands on, the room's open side towards the
  // camera's home side (+z for a character, -z for a car, which faces the camera from -z)
  bdPlace() {
    const r = this.bd.root;
    if (!r) return;
    this.root.updateMatrixWorld(true);
    const subject = this.base?.root || this.vehicle?.root || this.root, box = new THREE.Box3().setFromObject(subject, true);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    let y = box.min.y;
    if (!this.base && !this.vehicle && this.bd.kind === 'wardrobe') y = Math.min(y, BODY_FLOOR);   // a garment on its own
    r.position.set(c.x, y, c.z);
    r.rotation.set(0, this.view.z >= 0 ? 0 : Math.PI, 0);
    r.updateMatrixWorld(true);
  }
  bdShow(on) {
    const B = this.bd;
    if (!B.root) { B.on = false; return; }
    B.on = !!on;
    B.root.visible = B.on;
    this.bdLook(B.on);
    this.onBackdrop?.(B.on);
  }
  // the room's light over the viewer's: base: the light settings just changed (setLights), take them as the new base
  bdLook(on, base = false) {
    const B = this.bd, L = BD_LOOK[B.kind], c = this.controls;
    if (on) {
      if (!B.saved || base) B.saved = {bg: B.saved?.bg ?? this.scene.background, env: this.scene.environmentIntensity,
        key: this.key.intensity, fill: this.fill.intensity, rim: this.rim.intensity, fillOn: this.fill.visible, rimOn: this.rim.visible,
        polar: B.saved?.polar ?? c.maxPolarAngle, far: B.saved?.far ?? c.maxDistance};
      this.scene.background = new THREE.Color(L.bg);
      this.scene.environmentIntensity = L.env;
      this.key.color.setHex(L.key[0]); this.key.intensity = L.key[1];
      this.fill.color.setHex(L.fill[0]); this.fill.intensity = L.fill[1]; this.fill.visible = true;
      this.rim.color.setHex(L.rim[0]); this.rim.intensity = L.rim[1]; this.rim.visible = true;
      // the camera stays above the floor and inside the room's reach
      c.maxPolarAngle = Math.min(B.saved.polar, Math.PI / 2 - 0.04);
      if (this.home) c.maxDistance = Math.min(B.saved.far, Math.max(this.home.position.distanceTo(this.home.target) * 1.6, 4));
    } else if (B.saved) {
      const S = B.saved;
      this.scene.background = S.bg;
      this.scene.environmentIntensity = S.env;
      [this.key, this.fill, this.rim].forEach((l, i) => l.color.copy(B.colours[i]));
      this.key.intensity = S.key; this.fill.intensity = S.fill; this.rim.intensity = S.rim;
      this.fill.visible = S.fillOn; this.rim.visible = S.rimOn;
      c.maxPolarAngle = S.polar; c.maxDistance = S.far;
      B.saved = null;
    }
  }
  // the cut-away: slices within 62 degrees of the camera's side are hidden; the ceiling when the camera is above it
  bdCull() {
    const B = this.bd, r = B.root;
    if (!r?.visible) return;
    const p = r.worldToLocal(this.camera.position.clone()), az = Math.atan2(p.x, p.z), lim = THREE.MathUtils.degToRad(62);
    for (const ch of B.chunks) {
      if (ch.kind === 'floor') continue;
      if (ch.kind === 'ceil') { ch.o.visible = p.y < B.ceil - 0.05; continue; }
      let d = Math.abs(ch.az - az) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      ch.o.visible = !(d < lim && ch.r0 < Math.hypot(p.x, p.z) + 0.5);
    }
  }
  // a phone or small screen that draws the room slowly (eight frames, median over 45 ms) goes back to the plain
  // background, and stays so ('auto') until the toggle is used
  bdCheckSpeed() {
    if (bdPref() || !lowEnd() || typeof requestAnimationFrame !== 'function') return;
    const times = [];
    let last = 0;
    const step = now => {
      if (!this.renderer || !this.bd.on) return;
      if (last) times.push(now - last);
      last = now;
      this.render();
      if (times.length < 8) { this.bd.timer = requestAnimationFrame(step); return; }
      times.sort((a, b) => a - b);
      if (times[4] > 45) { bdSetPref('auto'); this.setSimple(true); }
    };
    this.bd.timer = requestAnimationFrame(step);
  }
  bdDispose() {
    const B = this.bd;
    if (!B) return;
    B.job++;
    cancelAnimationFrame(B.timer);
    B.btn?.remove(); B.btn = null;
    if (B.root) { this.scene.remove(B.root); disposeTree(B.root); B.lamps.forEach(l => l.dispose?.()); }
    B.root = null; B.chunks = []; B.lamps = []; B.on = false;
  }
  render() {
    if (!this.renderer || this.lost) return;
    if (this.bd?.on) this.bdCull();
    this.renderer.render(this.scene, this.camera);
    this.onChange();
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.stopIdle?.();
    if (this._focusAnim) { cancelAnimationFrame(this._focusAnim); this._focusAnim = 0; }
    this.bdDispose();
    this.ro?.disconnect();
    this.controls?.dispose();
    this.clear();
    this.envMap?.dispose();
    if (this.ground) { this.ground.geometry.dispose(); this.ground.material.dispose(); }
    this.key?.shadow?.map?.dispose();
    if (this.renderer) {
      this.disposing = true;                // forceContextLoss() fires webglcontextlost: not a lost context to report
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
      this.renderer.dispose();
      if (!this.lost) this.renderer.forceContextLoss();   // a lost one has nothing left to give back
      this.renderer.domElement.remove();
    }
    this.renderer = null;
  }
}

// ---- the showroom (1.51.0): the Garage's 3D editor, and View in 3D for a vehicle. A Viewer with a studio look: a
// neutral studio environment (three.js's RoomEnvironment, made here: no file, nothing fetched), ACES tone
// mapping, soft key light, a contact shadow under the car, on the high-detail setting a real shadow
// on a dark floor, clear-coated paint, see-through glass, chrome, matte tyres, decals (the stickers a livery
// part puts on the car), a slow turntable and, on police and emergency cars, flashing light bars.
//   loadAssembly({files, hidden, paint}, opts)  a car from several files (body, parts, decals) as one model
//   setQuality('hd' | 'web')    pixel ratio, shadows, texture filtering (the files are the caller's choice)
//   setSpin(on), setSirens(on)  the turntable; the light bars (steady when the system asks for reduced motion)
//   setSirenPattern(p)          'patrol' (red and blue), 'amber' or 'steady' (pull request #132 by NexusRisen); each
//                               flashing one changes at most about 3 times a second (WCAG 2.3.1), and none flashes
//                               with reduced motion on
//   setSirenAudio(m)            a siren tone made here (Web Audio, nothing fetched): 'off' (always the start),
//                               'wail' or 'yelp'; only on the user's pick, only while the bars are on and the page shows
//   setPaint(rgb)               the body paint, '#rrggbb' sRGB (materials named '#paint', the web3d export's convention)
//
// WHAT THE EXPORT'S FILES NEED (checked on the Police '19 Buffalo, 5 Dec 2026):
// * every material is double-sided in the files, and a car's panels are modelled as overlapping shells: drawn from both
//   sides, the inner faces show through with their normals turned away from the light (the near-black, blotchy paint
//   with blown-out patches). Opaque materials are drawn front-side only; only cut-out ones (grilles, mesh) stay two-sided.
// * COLOR_0 holds the part colours the export baked (black plastic, grey trim, white where the paint goes) in RGB and
//   another of the game's masks in alpha. three.js multiplies alpha into the material's, which cut holes in the
//   alpha-tested trims (the screen-door pattern): only RGB is kept.
// * the body's own primary paint shader is the one to repaint: other '#paint' materials (a secondary paint, such as the
//   black door panels of a patrol car) keep the colour the export gave them.
const REDUCED = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLASS = /glass|window|windscreen|screen_[fr]/i;
const SIX_VPART = /^six_vpart_/i;
const SIX_GLASS = /^six_glass/i;
const SIX_STOCK_RULES = [
  [/_(bumf|bumper_f)_([a-z]+_)?\d+[a-z]?(_hi)?$/, 'bumper_f'],
  [/_(bumr|bumper_r)_([a-z]+_)?\d+[a-z]?(_hi)?$/, 'bumper_r'],
  [/_bonnet_(mu_)?\d+[a-z]?(_hi)?$/, 'bonnet'],
  [/_exhausts?_([a-z]+_)?\d+[a-z]?(_hi)?$/, 'exhaust'],
  [/_(induction|intakes)_/, 'bonnet'],
];
const sixMetaCache = new Map();
async function fetchSixMeta(relPath, signal) {
  if (!relPath) return null;
  if (sixMetaCache.has(relPath)) return sixMetaCache.get(relPath);
  try {
    const r = await fetch(`/api/models3d/meta?f=${encodeURIComponent(relPath)}`, {
      credentials: 'same-origin', referrerPolicy: 'no-referrer', signal,
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (j && typeof j === 'object') { sixMetaCache.set(relPath, j); return j; }
  } catch { /* optional metadata: ignore offline/abort */ }
  return null;
}

// Hide factory stock triangles (bumper, hood, exhaust) on a six.mics.dev chassis when an aftermarket part replaces them.
function applySixStock(bodyObj, stockData, partNames) {
  if (!bodyObj || !stockData?.groups || !stockData?.prims || !partNames?.length) return;
  const want = new Set();
  for (const pn of partNames) for (const [rx, grp] of SIX_STOCK_RULES) if (rx.test(pn)) want.add(grp);
  if (!want.size) return;
  const hide = stockData.groups.map(g => want.has(g));
  if (!hide.some(Boolean)) return;
  const lab = new Map();
  for (const [k, vc, rle] of stockData.prims) {
    const a = new Uint8Array(vc);
    let v = 0;
    for (let i = 0; i < rle.length; i += 2) {
      if (rle[i] && hide[rle[i] - 1]) a.fill(1, v, v + rle[i + 1]);
      v += rle[i + 1];
    }
    lab.set(k, a);
  }
  bodyObj.traverse(n => {
    if (!n.isMesh || n.userData.sxPrim === undefined || !n.geometry?.index) return;
    const a = lab.get(n.userData.sxPrim);
    if (!a || n.geometry.attributes.position.count !== a.length) return;
    const src = n.geometry.index.array, keep = [];
    for (let t = 0; t < src.length; t += 3) {
      if (a[src[t]] + a[src[t + 1]] + a[src[t + 2]] < 2) keep.push(src[t], src[t + 1], src[t + 2]);
    }
    if (keep.length === src.length) return;
    const idxArr = new src.constructor(keep);
    n.geometry.setIndex(new THREE.BufferAttribute(idxArr, 1));
  });
}

const IN_WHEEL = /@wheel_/;       // the web3d export's name for a mesh that sits on a wheel bone
const SIREN = /siren|lightbar|light_bar|beacon|#siren|#light|emissive/i;
const LAMP = /#lamp|#siren/;
const shaderOf = n => (/shader\d+_([0-9a-f]{8})/.exec(n) || [])[1] || '';

// Rounded rubber tyre ring around the X axis for GTA VI Explorer chassis models (outer radius tk * rim radius).
function sixTyreGeometry(s, wx = 1, tk = 1.25) {
  const ro = s * tk, ri = s * 0.97, w = s * 1.05 * wx;
  const pts = [new THREE.Vector2(ri, -w / 2)];
  for (let i = 0; i <= 16; i++) {
    const a = -Math.PI / 2 + Math.PI * i / 16;
    pts.push(new THREE.Vector2(ro - (1 - Math.cos(a)) * 0.35 * (ro - ri), w / 2 * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(ri, w / 2));
  const g = new THREE.LatheGeometry(pts, 48);
  g.rotateZ(Math.PI / 2);
  return g;
}

function hasSixMaterials(root) {
  let found = false;
  root?.traverse(o => {
    if (found || !o.isMesh) return;
    for (const m of [].concat(o.material || [])) {
      const n = matName(m);
      if (SIX_VPART.test(n) || SIX_GLASS.test(n)) { found = true; break; }
    }
  });
  return found;
}

// a soft round shadow, and the floor's fade at its edge, each drawn once on a canvas
function radial(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, col] of stops) r.addColorStop(at, col);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const contactShadow = () => Object.assign(radial([[0, 'rgba(0,0,0,0.62)'], [0.55, 'rgba(0,0,0,0.3)'], [1, 'rgba(0,0,0,0)']]), {colorSpace: THREE.SRGBColorSpace});
const floorFade = () => radial([[0, '#fff'], [0.45, '#fff'], [1, '#000']]);
// COLOR_0 without its alpha (see above); geometry shared by two meshes is changed once
function rgbOnly(geo) {
  const a = geo?.attributes?.color;
  if (!a || a.itemSize !== 4) return;
  const out = new a.array.constructor(a.count * 3);
  for (let i = 0; i < a.count; i++) { out[i * 3] = a.array[i * 4]; out[i * 3 + 1] = a.array[i * 4 + 1]; out[i * 3 + 2] = a.array[i * 4 + 2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3, a.normalized));
}

// the pieces of an assembled car that don't touch its body at all (a switch piece whose mount bone the file lacks
// comes out at the skeleton's rest pose, floating beside the car: the self-check found one on the Lure Predator's
// configuration 19, where SixNG's whole-car file has it on the bow). Wheels and decals are left to their own checks.
export function unattached(car, margin = 0.15) {
  car.updateMatrixWorld(true);
  const body = new THREE.Box3(), out = [];
  for (const o of car.children) if (o.userData.sgRole === 'body') body.union(new THREE.Box3().setFromObject(o, true));
  if (body.isEmpty()) return out;
  body.expandByScalar(margin);
  for (const o of car.children) {
    if (['body', 'wheel', 'decal'].includes(o.userData.sgRole)) continue;
    const b = new THREE.Box3().setFromObject(o, true);
    if (!b.isEmpty() && !b.intersectsBox(body)) out.push(o);
  }
  return out;
}

// The bounds of what is drawn: setFromObject alone also counts hidden meshes.
function visibleBox(root) {
  const box = new THREE.Box3();
  root.traverseVisible(n => { if (n.isMesh) box.expandByObject(n, true); });
  return box;
}

// Wheel size words to the preview's wheel scale. Shrinking is gentler than growing: at the smallest (-30, all-four plus
// the axle's own) the tyre still reaches the hub in its arch instead of hanging below it.
const wheelScale = size => THREE.MathUtils.clamp(1 + size * (size < 0 ? 0.012 : 0.022), 0.64, 1.66);

// A skinned wheel mesh as a plain one in the car's own space, posed as it stands: skinned vertices follow their bones, not
// the mesh, so a wheel that is to move on its own has to be baked. `car` must be at the origin with its matrices updated.
function bakeSkinned(mesh) {
  const geo = mesh.geometry.clone(), from = mesh.geometry.attributes, v = new THREE.Vector3();
  const turn = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (const name of ['position', 'normal', 'tangent']) {
    const src = from[name];
    if (!src) continue;
    const size = src.itemSize, out = new Float32Array(src.count * size);
    for (let i = 0; i < src.count; i++) {
      v.set(src.getX(i), src.getY(i), src.getZ(i));
      if (name === 'position') mesh.applyBoneTransform(i, v).applyMatrix4(mesh.matrixWorld);
      else if (name === 'normal') v.applyNormalMatrix(turn);
      else v.transformDirection(mesh.matrixWorld);
      out.set([v.x, v.y, v.z], i * size);
      if (size === 4) out[i * size + 3] = src.getW(i);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  geo.deleteAttribute('skinIndex');
  geo.deleteAttribute('skinWeight');
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const flat = new THREE.Mesh(geo, mesh.material);
  flat.name = mesh.name;
  return flat;
}

// Wheels from another car keep their look but take the place and size of the wheel they stand in for on this car (the
// hidden ref wheel of that hub, else the car's own): a truck's twin tyres would otherwise stand far out of a supercar's
// arches. A donor's extra wheels (a truck's middle axles) for hubs this car hasn't got are hidden.
const wheelHub = name => /@wheel_([a-z]+?\d*)(?=geom|_|\/|$)/i.exec(name)?.[1].toLowerCase();
function fitForeignWheels(found, refNodes) {
  const union = (map, hub, box) => map.get(hub)?.union(box) || map.set(hub, box.clone());
  const refs = new Map(), own = new Map(), foreign = new Map();
  for (const node of refNodes) node.traverse(n => { const hub = n.isMesh && wheelHub(n.name); if (hub) union(refs, hub, new THREE.Box3().expandByObject(n, true)); });
  for (const f of found) { const hub = !f.mesh.userData.sgForeign && wheelHub(f.mesh.name); if (hub) union(own, hub, f.box); }
  if (!refs.size && !own.size) return found;                  // hubs not named: nothing to fit them by
  const extra = new Set();
  for (const f of found) {
    const hub = f.mesh.userData.sgForeign && wheelHub(f.mesh.name);
    if (!hub) continue;
    if (!refs.has(hub) && !own.has(hub)) { f.mesh.visible = false; extra.add(f); continue; }
    if (!foreign.has(hub)) foreign.set(hub, []);
    foreign.get(hub).push(f);
  }
  for (const [hub, list] of foreign) {
    const from = list.reduce((b, f) => b.union(f.box), new THREE.Box3()), to = refs.get(hub) || own.get(hub);
    const a = from.getSize(new THREE.Vector3()), b = to.getSize(new THREE.Vector3());
    const radial = b.y / a.y, at = from.getCenter(new THREE.Vector3()), goal = to.getCenter(new THREE.Vector3());
    const m = new THREE.Matrix4().makeTranslation(goal.x, goal.y, goal.z)
      .multiply(new THREE.Matrix4().makeScale(b.x / a.x, radial, radial))
      .multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    for (const f of list) {
      f.mesh.applyMatrix4(m);
      f.mesh.updateMatrixWorld(true);
      f.box.setFromObject(f.mesh, true);
      f.box.getSize(f.size);
      f.box.getCenter(f.at);
    }
  }
  return found.filter(f => !extra.has(f));
}

// The wheels of a car, one entry a hub. A wheel file of the assets holds all of a car's wheels (tyres in one, rims in
// another, brakes in a third), so scaling a file as a whole would drag every wheel towards the middle of the car: its
// meshes are sorted into corners instead, the biggest first, and whatever is centred inside it goes with it.
function wheelCorners(car, wheelNodes, refNodes = []) {
  car.updateMatrixWorld(true);
  let found = [];
  for (const node of wheelNodes) {
    const meshes = [];
    node.traverseVisible(n => { if (n.isMesh) meshes.push(n); });
    for (const mesh of meshes) {
      const foreign = isForeign(mesh);
      let own = mesh;
      if (mesh.isSkinnedMesh) {
        own = bakeSkinned(mesh);
        mesh.removeFromParent();
        car.add(own);
        own.updateMatrixWorld(true);
      } else car.attach(mesh);
      own.userData.sgForeign = foreign;
      const box = new THREE.Box3().setFromObject(own, true);
      if (!box.isEmpty()) found.push({mesh: own, box, size: box.getSize(new THREE.Vector3()), at: box.getCenter(new THREE.Vector3())});
    }
  }
  found = fitForeignWheels(found, refNodes);
  found.sort((a, b) => b.size.y - a.size.y);
  const corners = [];
  for (const f of found) {
    let c = corners.find(k => k.reach.containsPoint(f.at));
    if (!c) corners.push(c = {reach: f.box.clone().expandByScalar(0.04), at: f.at, radius: f.size.y / 2, meshes: []});
    c.meshes.push(f.mesh);
  }
  return corners;
}

// a node of a part from another car (garage3d.js foreignFiles)
function isForeign(o) {
  for (let x = o; x; x = x.parent) if (x.userData?.sgForeign) return true;
  return false;
}
// PARTS FROM OTHER CARS (1.55.0, experimental): the game fits a part on the car's own bones of the names the part is
// modelled around, so each bone of another car's part that this car has by name is put where this car's is (top down,
// so a bone's children follow it); a part whose bones this car hasn't got stays where it sits on its own model. Answers
// how many foreign files found none of their bones here
export function fitForeign(car) {
  car.updateMatrixWorld(true);
  const own = new Map();
  for (const c of car.children) if (!c.userData.sgForeign) c.traverse(o => { if (o.isBone && o.name && !own.has(o.name)) own.set(o.name, o); });
  const inv = new THREE.Matrix4(), m = new THREE.Matrix4();
  let lost = 0;
  const walk = (o, hit) => {
    const t = o.isBone ? own.get(o.name) : null;
    if (t) {
      m.copy(inv.copy(o.parent.matrixWorld).invert()).multiply(t.matrixWorld);
      m.decompose(o.position, o.quaternion, o.scale);
      o.updateMatrixWorld(true);
      hit.n++;
    }
    for (const c of o.children) walk(c, hit);
  };
  for (const c of car.children) {
    if (!c.userData.sgForeign) continue;
    const hit = {n: 0};
    walk(c, hit);
    if (!hit.n) lost++;
    // a skinned piece's bounds follow its bones, so it isn't culled where it used to be
    else c.traverse(o => { if (o.isSkinnedMesh) { o.computeBoundingBox(); o.computeBoundingSphere(); } });
  }
  return lost;
}

export class Showroom extends Viewer {
  constructor(host, {quality = 'web', spin, ...o} = {}) {
    // the Viewer's own floor stays off: the showroom has its own (stage()); quality is set below, by setQuality
    super(host, {view: [-0.68, 0.20, -1], backdrop: 'garage', ...o, quality, floor: false});
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.18;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    // Studio showroom lighting: crisp automotive clearcoat reflections with strong key + rim contrast
    this.setLights('studio', false);
    this.key.intensity = 1.55; this.fill.intensity = 0.45; this.rim.intensity = 1.1;
    this.scene.environmentIntensity = 1.15;
    this.stageMode = 'studio';
    this.headlightsOn = false;
    this.wheelSpin = false;
    this.camPreset = 'auto';
    this.controls.enableDamping = false;
    this.floor = new THREE.Group();
    this.scene.add(this.floor);
    this.shadowTex = contactShadow();
    this.fadeTex = floorFade();
    this.quality = this.quality === 'hd' && quality === 'hd' ? 'hd' : this.quality === 'simple' ? 'simple' : 'web';
    this.spin = !REDUCED();
    this.sirens = {on: false, pattern: 'patrol', audio: 'off', ac: null, osc: null, lfo: null, gain: null, meshes: [], lights: [], t0: 0};
    this.sixGar = {on: false, activeId: '', spec: null, cache: new Map(), job: 0, saved: null};
    this.mirror = null;
    this.raf = 0;
    this.controls.autoRotateSpeed = 1.2;
    this.controls.addEventListener('start', () => { if (this.spin) this.setSpin(false, true); });
    this.vis = () => {
      const ac = this.sirens.ac;                    // no siren tone from a page nobody is looking at
      if (ac) { if (document.visibilityState === 'hidden') ac.suspend().catch(() => {}); else if (this.sirens.osc) ac.resume().catch(() => {}); }
      this.tick();
    };
    document.addEventListener('visibilitychange', this.vis);
    // the dark studio disc gives way to the garage's own floor while the backdrop shows (the contact shadow stays)
    this.onBackdrop = on => { for (const c of this.floor.children) if (c.userData.sgDisc) c.visible = !(on || this.sixGar?.on); };
    this.setQuality(this.quality);
  }

  get phone() { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; }
  // 'simple' keeps a view made on Simple as it is (its smoothing is set when it is made: the page makes a new one)
  setQuality(q) {
    this.quality = q === 'hdplus' ? 'hdplus' : q === 'hd' ? 'hd' : q === 'simple' || (this.software && !Q3()?.picked()) ? 'simple' : 'web';
    const isHd = this.quality === 'hd' || this.quality === 'hdplus';
    if (this.lost) return;
    const maxDpr = this.quality === 'hdplus' ? 2.5 : this.quality === 'hd' ? 2 : 1.5;
    this.anisotropy = this.quality === 'simple' ? 1 : Math.min(this.renderer.capabilities.getMaxAnisotropy?.() || 1, this.quality === 'hdplus' ? 16 : this.quality === 'hd' ? 8 : 4);
    this.renderer.setPixelRatio(this.quality === 'simple' ? 1 : Math.min(window.devicePixelRatio || 1, !this.phone ? maxDpr : 1.5));
    this.renderer.shadowMap.enabled = isHd;
    if (this.key) {
      this.key.castShadow = isHd;
      const sm = this.quality === 'hdplus' ? 4096 : 2048;
      this.key.shadow.mapSize.set(sm, sm);
      this.key.shadow.bias = -0.0003;
      this.key.shadow.radius = 6;
    }
    this.renderer.shadowMap.needsUpdate = true;
    if (this.vehicle) this.filter(this.vehicle.root);
    if (this.sixGar) {
      if (this.quality === 'simple' && this.sixGar.on) this.setSixGarage(null);
      else if (this.quality !== 'simple' && this.sixGar.spec && !this.sixGar.on) this.setSixGarage(this.sixGar.spec);
    }
    this.stage();
    this.resize();
    if (this.vehicle) this.bdSync();        // Simple: the game room goes; Normal and High: it comes back
  }
  // anisotropic filtering on the high-detail setting on a desktop (textures seen at a slant, the side of a car, stay sharp)
  filter(root) {
    const isHd = this.quality === 'hd' || this.quality === 'hdplus';
    const a = isHd && !this.phone ? this.anisotropy : 1;
    root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) for (const v of Object.values(m)) if (v?.isTexture && v.anisotropy !== a) { v.anisotropy = a; v.needsUpdate = true; } });
  }

  // a car from several files: files [{src, siren, role}] (the body first; role 'body', 'part', 'wheel', 'decal' ...),
  // hidden: body nodes this configuration or a mod leaves out (their names as the export wrote them), paint: '#rrggbb'
  // (sRGB) or [r, g, b] in linear RGB. Files are fetched four at a time; the previous car is disposed of only once the
  // new one is ready, so a failed load leaves it on show. keepView: the camera stays where it is (a mod or a livery
  // changed on the same car).
  async loadAssembly({files = [], hidden = [], paint = null} = {}, {onProgress, signal, keepView = false} = {}) {
    if (!files.length) throw new ModelError('none');
    const got = new Array(files.length).fill(0), size = files.map(f => f.src.size || 0), total = size.reduce((a, b) => a + b, 0);
    const prog = () => onProgress?.(got.reduce((a, b) => a + b, 0), total);
    const objs = new Array(files.length);
    let next = 0;
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        try { objs[i] = await this.open(files[i].src, {signal, onProgress: g => { got[i] = g; prog(); }}); }
        catch (e) { if (i === 0 || e?.code !== 'none') throw e; }   // one piece the host doesn't have: the car without it
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      }
    };
    try { await Promise.all(Array.from({length: Math.min(4, files.length)}, worker)); }
    catch (e) { for (const o of objs) if (o) disposeTree(o); throw e; }
    const car = new THREE.Group();
    car.name = 'vehicle';
    const bodyWrap = new THREE.Group();
    bodyWrap.name = 'asm_body_wrap';
    bodyWrap.userData.sgRole = 'body';
    const wheelNodes = [];
    objs.forEach((o, i) => {
      const role = files[i].role || (i ? 'part' : 'body');
      o.userData.sgSiren = !!files[i].siren;
      o.userData.sgRole = role;
      o.userData.sgForeign = !!files[i].foreign;
      o.userData.sgRef = !!files[i].ref;
      if (role === 'wheel' && !files[i].ref) {
        wheelNodes.push(o);
        car.add(o);
      } else {
        bodyWrap.add(o);
      }
    });
    car.add(bodyWrap);
    // body geometry this configuration leaves out (three.js names a node without [ ] . : /)
    const hide = new Set(hidden.map(n => THREE.PropertyBinding.sanitizeNodeName(String(n))));
    if (hide.size) car.traverse(o => { if (hide.has(o.name) && !isForeign(o)) o.visible = false; });
    fitForeign(car);
    for (const o of unattached(car)) if (!o.userData.sgForeign) o.visible = false;
    for (const o of bodyWrap.children) if (o.userData.sgRef) o.visible = false;
    // High detail's whole-car file has its wheels and brakes in with the body, as '<hash>@wheel_lf/...' meshes: they go on
    // hubs too, or the Stance sliders would have no wheels to move
    for (const o of bodyWrap.children) {
      if (o.userData.sgRole !== 'body' || !o.visible) continue;
      o.traverseVisible(n => { if (IN_WHEEL.test(n.name) && !IN_WHEEL.test(n.parent.name)) wheelNodes.push(n); });
    }
    // Each wheel gets a pivot at its hub so live Stance sliders (spacing, camber, width, size) work on web3d cars too
    const corners = wheelCorners(car, wheelNodes.filter(o => o.visible), bodyWrap.children.filter(o => o.userData.sgRef));
    // measured with the wheels taken out of the body
    const bodyBox = new THREE.Box3().setFromObject(bodyWrap);
    const bodyCenterZ = bodyBox.isEmpty() ? 0 : bodyBox.getCenter(new THREE.Vector3()).z;
    const asmWheels = [];
    for (const {at, radius, meshes} of corners) {
      const pivot = new THREE.Group();
      pivot.name = 'asm_wheel_pivot';
      pivot.userData.sgRole = 'wheel';
      pivot.position.copy(at);
      car.add(pivot);
      pivot.updateMatrixWorld(true);
      for (const m of meshes) pivot.attach(m);
      // the game's cars face -z
      asmWheels.push({node: pivot, x: at.x, y: at.y, z: at.z, front: at.z < bodyCenterZ, radius});
    }
    const view = keepView && this.vehicle ? {t: this.controls.target.clone(), p: this.camera.position.clone(), home: this.home} : null;
    this.setSirens(false);
    this.clear();
    this.root.add(car);
    this.vehicle = {root: car, bodyWrap, asmWheels, paint: ['#paint'], colour: null};
    this.dress(car);
    this.filter(car);
    if (paint != null) this.setPaint(Array.isArray(paint) ? '#' + new THREE.Color().setRGB(...paint, THREE.LinearSRGBColorSpace).getHexString() : paint, false);
    if (view) {
      this.controls.target.copy(view.t); this.camera.position.copy(view.p); this.home = view.home; this.controls.update();
    } else this.frame();
    this.stage();
    this.findSirens();
    this.tick();
    return car;
  }
  // a car fills more of a wide stage than a garment does: frame on its box, not its bounding sphere
  frame() {
    super.frame();
    const box = this.ownBox();
    if (box.isEmpty()) return;
    // parts from other cars can be far bigger than this one (a train's wheel set): aim at the car, not at all of it
    box.getCenter(this.controls.target);
    this.camera.position.copy(this.controls.target).addScaledVector(this.view, 1);
    const size = box.getSize(new THREE.Vector3()), fov = THREE.MathUtils.degToRad(this.camera.fov);
    const need = Math.max(size.y * 0.5 / Math.tan(fov / 2), Math.max(size.x, size.z) * 0.5 / Math.tan(Math.atan(Math.tan(fov / 2) * this.camera.aspect))) * 1.28;
    const off = this.camera.position.clone().sub(this.controls.target).setLength(Math.max(need, size.length() * 0.62));
    // Slightly lower target so the full car sits comfortably above the bottom garage dock
    this.controls.target.y -= size.y * 0.08;
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
    this.home = {target: this.controls.target.clone(), position: this.camera.position.clone()};
    this.render();
  }
  // the car without what comes from other cars; the whole model when that leaves nothing
  ownBox() {
    const box = new THREE.Box3(), v = this.vehicle;
    if (v?.bodyWrap) {
      for (const o of [...v.bodyWrap.children, ...v.root.children]) {
        for (const part of o.name === 'asm_wheel_pivot' ? o.children : [o]) {
          if (o !== v.bodyWrap && o.visible && !part.userData.sgForeign) box.union(new THREE.Box3().setFromObject(part, true));
        }
      }
    }
    return box.isEmpty() ? box.setFromObject(this.root, true) : box;
  }
  // a single-file vehicle (GTA VI Explorer's) gets the same treatment; show() is for vehicles here
  async show(src, o) { return this.loadVehicle(src, o); }
  async loadVehicle(src, {paint = [], wheels = null, rimOverride = '', tuningParts = [], stockStem = '', isSix = false, keepView = false, stance = null, garage = undefined, ...o} = {}) {
    const activeRim = rimOverride || (wheels?.rim ? String(wheels.rim) : '');
    const fr = wheels?.p?.length && activeRim ? activeRim : '';
    const rr = fr && /_f_\d/.test(fr) ? fr.replace('_f_', '_r_') : fr;
    const rimSrc = r => ({url: `/api/models3d/file?f=${encodeURIComponent(`rims/${r}.glb?v=1`)}`, meshopt: true});
    const partList = Array.isArray(tuningParts) ? tuningParts.filter(tp => tp && typeof tp.name === 'string' && tp.name) : [];
    const subOpts = {signal: o.signal};
    const needStock = stockStem && partList.some(tp => SIX_STOCK_RULES.some(([rx]) => rx.test(tp.name)));
    const [obj, rimF, rimR, stockData, partObjs] = await Promise.all([
      this.open(src, o),
      fr ? this.open(rimSrc(fr), subOpts).catch(() => null) : Promise.resolve(null),
      rr && rr !== fr ? this.open(rimSrc(rr), subOpts).catch(() => null) : Promise.resolve(null),
      needStock ? fetchSixMeta(`stock/${stockStem}.json?v=2`, o.signal) : Promise.resolve(null),
      partList.length
        ? Promise.all(partList.map(tp => this.open({url: `/api/models3d/file?f=${encodeURIComponent(`tuning/${tp.name}.glb?v=1`)}`, meshopt: true}, subOpts).catch(() => null)))
        : Promise.resolve([]),
    ]);
    if (o.signal?.aborted) {
      disposeTree(obj); if (rimF) disposeTree(rimF); if (rimR) disposeTree(rimR);
      for (const po of partObjs) if (po) disposeTree(po);
      throw new DOMException('aborted', 'AbortError');
    }
    // Tag chassis primitives in glTF order before stock-part triangle hiding
    let primIdx = 0;
    obj.traverse(n => { if (n.isMesh) n.userData.sxPrim = primIdx++; });
    const fittedNames = [];
    partObjs.forEach((po, idx) => { if (po) fittedNames.push(partList[idx].name); });
    if (stockData && fittedNames.length) applySixStock(obj, stockData, fittedNames);

    const car = new THREE.Group();
    car.name = 'vehicle';
    const bodyWrap = new THREE.Group();
    bodyWrap.name = 'six_body_wrap';
    bodyWrap.userData.sgRole = 'body';
    obj.userData.sgRole = 'body';
    bodyWrap.add(obj);
    partObjs.forEach((po, idx) => {
      if (!po) return;
      const a = partList[idx].at;
      if (Array.isArray(a) && a.length >= 7) {
        po.position.set(a[0], a[1], a[2]);
        po.quaternion.set(a[3], a[4], a[5], a[6]);
      }
      po.userData.sgRole = 'part';
      bodyWrap.add(po);
    });
    car.add(bodyWrap);

    if (wheels?.p?.length && rimF) {
      const wg = new THREE.Group();
      wg.name = 'six_wheels';
      wg.userData.sgRole = 'wheel';
      wg.userData.sixWheels = true;
      const wx = Number.isFinite(wheels.wx) && wheels.wx > 0 ? wheels.wx : 1;
      const tk = Number.isFinite(wheels.tk) && wheels.tk > 1 ? wheels.tk : 1.25;
      const rimMat = new THREE.MeshStandardMaterial({color: 0xd0d6df, metalness: 0.86, roughness: 0.22, side: THREE.DoubleSide, envMapIntensity: 1.15});
      const tyreMat = new THREE.MeshStandardMaterial({color: 0x1a1b1e, metalness: 0.04, roughness: 0.90, side: THREE.DoubleSide, envMapIntensity: 0.45});
      const rotorMat = new THREE.MeshStandardMaterial({color: 0x343840, metalness: 0.78, roughness: 0.42, side: THREE.DoubleSide, envMapIntensity: 0.8});
      for (const p of wheels.p) {
        if (!Array.isArray(p) || p.length < 4) continue;
        const s = p[3] ? wheels.s : (wheels.sr || wheels.s);
        if (!Number.isFinite(s) || s <= 0) continue;
        const wNode = new THREE.Group();
        wNode.position.set(p[0], p[1], p[2]);
        wNode.userData.sixW = {x: p[0], y: p[1], z: p[2], front: !!p[3], s, wx, tk};
        const baseRim = (p[3] || !rimR) ? rimF : rimR;
        const rMesh = baseRim.clone(true);
        rMesh.traverse(n => {
          if (!n.isMesh) return;
          n.material = rimMat.clone();
          n.userData.sixWheelPart = true;
          n.castShadow = true; n.receiveShadow = false;
        });
        rMesh.scale.multiplyScalar(s * 2);
        rMesh.scale.x *= wx;
        if (p[0] > 0) rMesh.rotation.y = Math.PI;
        const tyre = new THREE.Mesh(sixTyreGeometry(s, wx, tk), tyreMat.clone());
        tyre.userData.sixWheelPart = true;
        tyre.castShadow = true; tyre.receiveShadow = false;
        wNode.add(rMesh, tyre);
        // Inner brake disc backing behind open alloy spokes on 4-wheeled vehicles
        if (wx >= 0.75) {
          const rGeo = new THREE.CylinderGeometry(s * 0.72, s * 0.72, Math.max(0.02, s * 0.08), 28);
          rGeo.rotateZ(Math.PI / 2);
          const rotor = new THREE.Mesh(rGeo, rotorMat.clone());
          rotor.position.set(p[0] > 0 ? -s * 0.14 : s * 0.14, 0, 0);
          rotor.userData.sixWheelPart = true;
          rotor.castShadow = false; rotor.receiveShadow = false;
          wNode.add(rotor);
        }
        wg.add(wNode);
      }
      rimMat.dispose(); tyreMat.dispose(); rotorMat.dispose();
      disposeTree(rimF);
      if (rimR) disposeTree(rimR);
      car.add(wg);
    } else {
      if (rimF) disposeTree(rimF);
      if (rimR) disposeTree(rimR);
    }
    const sixMode = !!(isSix || hasSixMaterials(obj));
    const view = keepView && this.vehicle ? {t: this.controls.target.clone(), p: this.camera.position.clone(), home: this.home} : null;
    this.setSirens(false);
    this.clear();
    this.root.add(car);
    this.vehicle = {root: car, bodyWrap, paint: paint.filter(p => typeof p === 'string' && p), colour: null, isSix: sixMode};
    this.dress(car, {isSix: sixMode});
    if (stance) this.setStance(stance, false);
    this.filter(car);
    if (view) {
      this.controls.target.copy(view.t); this.camera.position.copy(view.p); this.home = view.home; this.controls.update();
    } else this.frame();
    this.stage();
    if (garage !== undefined) this.setSixGarage(garage);
    this.findSirens();
    this.tick();
    return car;
  }

  // Live wheel spacing, camber, wheel size, width, and suspension ride-height preview on BOTH six.mics.dev and web3d assembly vehicles.
  setStance(st = null, draw = true) {
    const car = this.vehicle?.root;
    if (!car) return;
    const s = st && typeof st === 'object' ? st : {};
    const num = k => Number.isFinite(Number(s[k])) ? Number(s[k]) : 0;
    const wg = car.getObjectByName('six_wheels');
    if (wg) {
      for (const wn of wg.children) {
        const w = wn.userData?.sixW;
        if (!w) continue;
        const side = w.x >= 0 ? 1 : -1;
        const sp = num('spacing_all') + (w.front ? num('spacing_front') : num('spacing_rear'));
        const cb = num('camber_all') + (w.front ? num('camber_front') : num('camber_rear'));
        const sz = num('wheel_size_all') + (w.front ? num('wheel_size_front') : num('wheel_size_rear'));
        const wid = num('width_all') + (w.front ? num('width_front') : num('width_rear'));
        const sc = wheelScale(sz);
        const wSc = THREE.MathUtils.clamp(1 + wid * 0.055, 0.67, 2.65);
        wn.scale.set(sc * wSc, sc, sc);
        wn.position.set(w.x + side * sp * 0.018, w.y + w.s * w.tk * (sc - 1), w.z);
        wn.rotation.z = -side * cb * 0.032;
      }
    }
    const asmW = this.vehicle.asmWheels;
    if (Array.isArray(asmW) && asmW.length) {
      for (const w of asmW) {
        const side = w.x >= 0 ? 1 : -1;
        const sp = num('spacing_all') + (w.front ? num('spacing_front') : num('spacing_rear'));
        const cb = num('camber_all') + (w.front ? num('camber_front') : num('camber_rear'));
        const sz = num('wheel_size_all') + (w.front ? num('wheel_size_front') : num('wheel_size_rear'));
        const wid = num('width_all') + (w.front ? num('width_front') : num('width_rear'));
        const sc = wheelScale(sz);
        const wSc = THREE.MathUtils.clamp(1 + wid * 0.055, 0.67, 2.65);
        w.node.scale.set(sc * wSc, sc, sc);
        w.node.position.set(w.x + side * sp * 0.018, w.y + w.radius * (sc - 1), w.z);
        w.node.rotation.z = -side * cb * 0.032;
      }
    }
    // after the wheels: how far the body may drop depends on where they now stand
    this._rideHeight(num('suspension_all'), num('suspension_front'), num('suspension_rear'));
    if (draw) { this.stage(); if (this.underglowColor) this._positionUnderglow(); this.render(); }
  }

  // Suspension words to body height and tilt. Each end is all-four plus its own axle (-60..+60); the front of a car is -z.
  // Smaller wheels bring their end of the body down by what their radius lost, using up to 3/4 of the ground clearance;
  // lowering has the rest. Raising is 0.016 a step, a quarter of that past +30. Lowering is shared out over the car's own ground clearance, so every
  // step still shows and the body never goes below the bottom of the wheels.
  _rideHeight(all, front, rear) {
    const car = this.vehicle?.root, body = this.vehicle?.bodyWrap;
    if (!body) return;
    this._rideReadout(all + front, all + rear);
    body.position.y = 0;
    body.rotation.x = 0;
    car.updateMatrixWorld(true);
    const box = visibleBox(body);
    if (box.isEmpty()) return;
    const wheels = new THREE.Box3();
    for (const n of [car.getObjectByName('six_wheels'), ...(this.vehicle.asmWheels || []).map(w => w.node)]) {
      if (n) wheels.union(visibleBox(n));
    }
    // a one-piece model has no wheels to sink past: the floor follows it
    const depth = wheels.isEmpty() ? 0.25 : THREE.MathUtils.clamp(box.min.y - wheels.min.y - 0.008, 0, 0.4);
    const sizes = [
      ...(car.getObjectByName('six_wheels')?.children || []).filter(n => n.userData.sixW)
        .map(n => ({front: n.userData.sixW.front, lost: n.userData.sixW.s * n.userData.sixW.tk * (1 - n.scale.y)})),
      ...(this.vehicle.asmWheels || []).map(w => ({front: w.front, lost: w.radius * (1 - w.node.scale.y)})),
    ];
    const settle = front => Math.min(depth * 0.75, Math.max(0, ...sizes.filter(w => w.front === front).map(w => w.lost)));
    const sF = settle(true), sR = settle(false);
    const offset = (v, sunk) => {
      const u = Math.min(Math.abs(v), 60);
      if (v >= 0) return u <= 30 ? u * 0.016 : 0.48 + (u - 30) * 0.004;
      return -(depth - sunk) * (u <= 10 ? u * 0.04 : u <= 30 ? 0.4 + (u - 10) * 0.0225 : 0.85 + (u - 30) * 0.005);
    };
    const hF = offset(all + front, sF) - sF, hR = offset(all + rear, sR) - sR;
    // a bike is short: tilt it as if it were at least 4 m long, or it would stand on end
    const tilt = (hF - hR) / Math.max(box.max.z - box.min.z, 4);
    body.position.y = (hF + hR) / 2 + (box.min.z + box.max.z) / 2 * tilt;
    body.rotation.x = Math.asin(tilt);
  }

  // Each end's ride height level written on the stage: a low car only has a few centimetres to drop, too few to judge by eye.
  // Lowered and raised both run to 60 (all-four plus the axle's own); hidden on a car at stock height.
  _rideReadout(front, rear) {
    const levels = [front, rear].map(v => Math.round(THREE.MathUtils.clamp(v, -60, 60)));
    let el = this._rideEl;
    if (!levels.some(v => v)) { if (el) el.hidden = true; return; }
    if (!el) {
      const make = (cls, text = '') => { const n = document.createElement('div'); n.className = cls; n.textContent = text; return n; };
      el = this._rideEl = make('ride3d');
      el.append(make('ride3d-title', 'Ride height (notch = 10)'));
      this._rideRows = ['Front', 'Rear'].map(end => {
        const row = make('ride3d-row'), text = make('ride3d-val'), bar = make('ride3d-bar'), fill = make('ride3d-fill');
        bar.append(fill);
        row.append(make('ride3d-end', end), text, bar);
        el.append(row);
        return {row, text, fill};
      });
      this.host.append(el);
    }
    el.hidden = false;
    levels.forEach((v, i) => {
      const {row, text, fill} = this._rideRows[i];
      row.className = 'ride3d-row' + (v < 0 ? ' is-low' : v > 0 ? ' is-high' : '');
      text.textContent = v ? (v < 0 ? 'Lowered ' : 'Raised ') + Math.abs(v) + ' of 60' : 'Stock';
      fill.style.width = Math.abs(v) / 0.6 + '%';
    });
  }

  // Smoothly focus the 3D Showroom camera on a car zone ('overview', 'wheels', 'front', 'rear', 'side', 'top')
  focusZone(zone = 'overview') {
    const car = this.vehicle?.root;
    if (!car || !this.camera || !this.controls) return;
    const box = this.ownBox();
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const sz = box.getSize(new THREE.Vector3());
    const rad = Math.max(sz.length() * 0.5, 1.8);
    // Presets: [dirX, dirY, dirZ, distFactor, targetOffsetX, targetOffsetY, targetOffsetZ]
    const presets = {
      overview: [ 0.78, 0.34,  0.76, 1.32, 0, -0.06,  0.00],
      wheels:   [ 0.96, 0.14,  0.34, 0.96, 0.18, -0.22,  0.10],
      front:    [ 0.38, 0.24,  0.96, 1.05, 0, -0.08,  0.28],
      rear:     [-0.42, 0.26, -0.94, 1.05, 0, -0.06, -0.28],
      side:     [ 1.00, 0.22,  0.06, 1.24, 0, -0.06,  0.00],
      top:      [ 0.55, 0.88,  0.46, 1.18, 0,  0.12,  0.00],
    };
    const p = presets[zone] || presets.overview;
    const endTgt = new THREE.Vector3(c.x + sz.x * p[4], c.y + sz.y * p[5], c.z + sz.z * p[6]);
    const dir = new THREE.Vector3(p[0], p[1], p[2]).normalize();
    // relative to the framed view (frame()), which fits the stage: a fixed multiple of the car's size zoomed past it
    const framed = this.home ? this.home.position.distanceTo(this.home.target) : rad * 1.32;
    const dist = THREE.MathUtils.clamp(framed * p[3] / 1.32, this.controls.minDistance * 1.1, this.controls.maxDistance * 0.9);
    const endPos = endTgt.clone().addScaledVector(dir, dist);
    if (this._focusAnim) cancelAnimationFrame(this._focusAnim);
    if (this.spin) this.setSpin(false);
    const startPos = this.camera.position.clone(), startTgt = this.controls.target.clone();
    const t0 = performance.now(), dur = 360;
    const stopOnDrag = () => { if (this._focusAnim) { cancelAnimationFrame(this._focusAnim); this._focusAnim = 0; } };
    this.controls.addEventListener('start', stopOnDrag, {once: true});
    const step = (now) => {
      if (!this.renderer || this.disposing) { this._focusAnim = 0; return; }
      const u = Math.min(1, (now - t0) / dur);
      const ease = 1 - (1 - u) ** 3;
      this.camera.position.lerpVectors(startPos, endPos, ease);
      this.controls.target.lerpVectors(startTgt, endTgt, ease);
      this.controls.update();
      this.render();
      if (u < 1) this._focusAnim = requestAnimationFrame(step);
      else this._focusAnim = 0;
    };
    this._focusAnim = requestAnimationFrame(step);
  }

  // Real GTA VI 3D garage interior backdrops from six.mics.dev (Euroform, Sky Garage, Paint Shop, Race Garage, Hangar).
  setSixGarage(spec) {
    const G = this.sixGar;
    if (!G || !this.renderer) return;
    const want = spec && typeof spec === 'object' && spec.id && spec.file && this.quality !== 'simple' ? spec : null;
    G.spec = want;
    const job = ++G.job;
    for (const entry of G.cache.values()) if (entry.grp) entry.grp.visible = false;
    if (!want) {
      G.on = false;
      G.activeId = '';
      this.sixGarageLook(false);
      this.onBackdrop?.(false);
      this.render();
      return;
    }
    const hit = G.cache.get(want.id);
    if (hit) {
      G.activeId = want.id;
      G.on = true;
      hit.grp.visible = true;
      this.sixGaragePlace();
      this.sixGarageLook(true, hit.env);
      this.onBackdrop?.(true);
      this.render();
      return;
    }
    G.activeId = want.id;
    Promise.all([
      this.open({url: `/api/models3d/file?f=${encodeURIComponent(want.file)}`, meshopt: true}),
      want.lights ? fetchSixMeta(want.lights) : Promise.resolve(null),
    ]).then(([room, lightsJson]) => {
      if (job !== G.job || !this.renderer || this.disposing) { disposeTree(room); return; }
      const at = Array.isArray(want.at) && want.at.length >= 3 ? want.at : [0, 0, 0];
      room.updateMatrixWorld(true);
      // Light up ceiling lamp meshes matched to the room's game light positions
      const lights = Array.isArray(lightsJson?.lights) ? lightsJson.lights : [];
      if (lights.length) {
        const rc = new THREE.Raycaster(), lit = new Map(), bx = new THREE.Box3(), v3 = new THREE.Vector3(), up = new THREE.Vector3();
        rc.far = 0.5;
        for (const l of lights) {
          if (!Array.isArray(l) || l.length < 6 || l[1] < 2) continue;
          let best = null;
          for (const dy of [1, -1]) {
            rc.set(v3.set(l[0], l[1] - 0.02 * dy, l[2]), up.set(0, dy, 0));
            const h = rc.intersectObject(room, true)[0];
            if (h && (!best || h.distance < best.distance)) best = h;
          }
          if (!best || lit.has(best.object) || Array.isArray(best.object.material)) continue;
          const sz = bx.setFromObject(best.object).getSize(v3).toArray().sort((a, b) => a - b);
          if (sz[2] > 3.5 || sz[1] > 0.6) continue;
          lit.set(best.object, l);
        }
        const emis = new Map();
        for (const [n, l] of lit) {
          const m0 = n.material;
          if (!m0 || !m0.isMeshStandardMaterial) continue;
          if (!emis.has(m0)) {
            const m = m0.clone();
            m.emissive = new THREE.Color(l[3] / 255, l[4] / 255, l[5] / 255);
            if (m0.map) m.emissiveMap = m0.map;
            m.emissiveIntensity = 4.5;
            emis.set(m0, m);
          }
          n.material = emis.get(m0);
        }
      }
      room.position.set(-at[0], -at[1], -at[2]);
      const roomTone = new THREE.Color(0.76, 0.76, 0.78);
      const tonedMats = new Set();
      room.traverse(n => {
        if (!n.isMesh) return;
        n.castShadow = false; n.receiveShadow = false;
        for (const m of [].concat(n.material || [])) {
          if (!m) continue;
          if (!tonedMats.has(m)) {
            tonedMats.add(m);
            if (m.color && (!m.emissive || m.emissive.getHex() === 0)) m.color.multiply(roomTone);
            if ('envMapIntensity' in m) m.envMapIntensity = 0.5;
          }
          if (/~dcl$/.test(m.name || '')) {
            m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; n.renderOrder = 1;
          }
        }
      });
      const lamps = new THREE.Group();
      const near = lights
        .filter(l => Array.isArray(l) && l.length >= 6 && l[1] > 2.5)
        .map(l => ({l, d: Math.hypot(l[0] - at[0], l[2] - at[2])}))
        .filter(o => o.d < 11)
        .sort((a, b) => a.d - b.d)
        .slice(0, 6);
      for (const {l} of near) {
        const p = new THREE.PointLight(new THREE.Color(l[3] / 255, l[4] / 255, l[5] / 255), 5.5, 16, 2);
        p.position.set(l[0] - at[0], l[1] - at[1], l[2] - at[2]);
        lamps.add(p);
      }
      const pivot = new THREE.Group();
      pivot.rotation.y = Number.isFinite(want.rot) ? want.rot : 0;
      pivot.add(room, lamps);
      // Bake reflections directly from the garage interior so clearcoat paint reflects the room
      let env = null;
      try {
        const pm = new THREE.PMREMGenerator(this.renderer), tmp = new THREE.Scene(), hold = new THREE.Group();
        hold.position.y = -0.8;
        hold.add(pivot);
        tmp.add(hold, new THREE.HemisphereLight(0xf0f4ff, 0x3a3c42, 1.45));
        tmp.background = new THREE.Color(0x0b0b0d);
        env = pm.fromScene(tmp, 0.02, 0.05, 80).texture;
        pm.dispose();
      } catch { env = null; }
      const grp = new THREE.Group();
      grp.name = `six_garage_${want.id}`;
      grp.add(pivot);
      this.scene.add(grp);
      G.cache.set(want.id, {grp, env, lamps});
      G.on = true;
      this.sixGaragePlace();
      this.sixGarageLook(true, env);
      this.onBackdrop?.(true);
      this.render();
    }).catch(() => {
      if (job === G.job) { G.on = false; this.sixGarageLook(false); this.onBackdrop?.(false); this.render(); }
    });
  }

  sixGaragePlace() {
    const G = this.sixGar;
    if (!G?.on || !G.activeId) return;
    const hit = G.cache.get(G.activeId);
    const car = this.vehicle?.root;
    if (!hit?.grp || !car) return;
    car.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(car, true);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    hit.grp.position.set(c.x, box.min.y, c.z);
    hit.grp.updateMatrixWorld(true);
  }

  sixGarageLook(on, env = null) {
    const G = this.sixGar, c = this.controls;
    if (!G) return;
    if (on) {
      if (!G.saved) G.saved = {
        bg: this.scene.background, env: this.scene.environment, envI: this.scene.environmentIntensity,
        key: this.key.intensity, fill: this.fill.intensity, rim: this.rim.intensity,
        polar: c.maxPolarAngle, far: c.maxDistance,
      };
      this.scene.background = new THREE.Color(0x0b0b0d);
      this.scene.environment = env || this.envMap;
      const night = this.lightMode === 'room';
      this.scene.environmentIntensity = night ? 0.55 : 0.85;
      this.key.intensity = night ? 0.7 : 1.05;
      this.fill.intensity = night ? 0.2 : 0.3;
      this.rim.intensity = night ? 0.4 : 0.65;
      c.maxPolarAngle = Math.min(G.saved.polar, Math.PI / 2 - 0.04);
      if (this.home) c.maxDistance = Math.min(G.saved.far, 7.2);
    } else if (G.saved) {
      const S = G.saved;
      this.scene.background = S.bg;
      this.scene.environment = S.env || this.envMap;
      this.scene.environmentIntensity = S.envI;
      this.key.intensity = S.key; this.fill.intensity = S.fill; this.rim.intensity = S.rim;
      c.maxPolarAngle = S.polar; c.maxDistance = S.far;
      G.saved = null;
    }
  }

  // the showroom materials (see WHAT THE EXPORT'S FILES NEED above): every mesh its own materials; clear-coated paint
  // on the body's primary paint shader, see-through glass, polished chrome, matte tyres, decals drawn over the paint
  dress(root, {isSix = false} = {}) {
    const sixMode = !!(isSix || hasSixMaterials(root));
    const count = {};
    root.traverse(o => {
      if (!o.isMesh) return;
      let role = ''; for (let p = o; p && !role; p = p.parent) role = p.userData.sgRole || '';
      if (role === 'body') for (const m of [].concat(o.material)) if (matName(m).endsWith('#paint')) count[shaderOf(matName(m))] = (count[shaderOf(matName(m))] || 0) + 1;
    });
    const top = Math.max(0, ...Object.values(count)), primary = new Set(Object.keys(count).filter(k => count[k] === top));
    for (const o of meshesOf(root)) {
      if (o.userData.sixWheelPart) { o.castShadow = true; o.receiveShadow = false; continue; }
      let role = ''; for (let p = o; p && !role; p = p.parent) role = p.userData.sgRole || '';
      rgbOnly(o.geometry);
      const glassy = GLASS.test(o.name);
      const swap = m => {
        if (!m || !m.isMeshStandardMaterial) return m;
        const n = matName(m), cut = m.alphaTest > 0 && !m.transparent;
        if (SIX_VPART.test(n)) {
          const p = new THREE.MeshPhysicalMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(p, m);
          Object.assign(p, {
            vertexColors: !!o.geometry?.attributes?.color,
            metalness: 0.32,
            roughness: 0.36,
            clearcoat: 1,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.05,
            side: m.side,
          });
          // Neutral dark grey (17, 17, 18) in COLOR_0 marks interior/trim on six_vpart meshes: keep it matte
          p.onBeforeCompile = sh => {
            sh.fragmentShader = sh.fragmentShader
              .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\nfloat vcSixTrim = 1.0 - step( 0.015, distance( vColor.rgb, vec3( 17.0, 17.0, 18.0 ) / 255.0 ) );\nroughnessFactor = mix( roughnessFactor, 0.78, vcSixTrim );\n#endif')
              .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\nmetalnessFactor = mix( metalnessFactor, 0.05, vcSixTrim );\n#endif')
              .replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat;\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\nmaterial.clearcoat *= ( 1.0 - vcSixTrim );\n#endif');
          };
          p.customProgramCacheKey = () => 'vc-six-vpart-v1';
          p.userData.sixPaint = true;
          p.userData.sgPaint = true;
          m.dispose();
          return p;
        }
        if (n.endsWith('#paint') && role !== 'decal' && (!primary.size || primary.has(shaderOf(n)) || !shaderOf(n))) {
          const p = new THREE.MeshPhysicalMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(p, m);
          Object.assign(p, {metalness: 0.3, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1, side: THREE.FrontSide});
          // a paint material's picture that is a colour strip (16 x 256: the game's trim palette, which the export
          // also binds to the paint) made a car's paint near-black on the panels whose UVs fall in its dark rows
          // (the Comet S2): the paint is the configuration's colour on its own, as GTA VI Explorer shows it
          const im = p.map?.image;
          if (im && Math.min(im.width || 0, im.height || 0) <= 32 && Math.max(im.width || 0, im.height || 0) >= 128) p.map = null;
          p.userData.sgPaint = true;
          m.dispose();
          return p;
        }
        const c = m.clone();
        // The Explorer clone already carries its source material's original side.
        if (!sixMode) c.side = cut ? THREE.DoubleSide : THREE.FrontSide;
        if (role === 'decal') {
          Object.assign(c, {transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.FrontSide});
          if (c.isMeshPhysicalMaterial || 'clearcoat' in c) Object.assign(c, {clearcoat: 1, clearcoatRoughness: 0.03});
        } else if (sixMode && SIX_GLASS.test(n)) {
          Object.assign(c, {transparent: true, opacity: Math.min(c.opacity, 0.35), roughness: 0.03, metalness: 0.05, envMapIntensity: 1.25, depthWrite: false, side: THREE.DoubleSide});
          if (!c.map) c.color.set(0x1a2026);
          c.userData.sgGlass = {opacity: c.opacity, colour: c.color.clone()};
        } else if (sixMode && m.transparent && c.map) {
          // Textured alpha-blend decals, badges, and headlight lenses on six.mics.dev GLBs keep their full alpha texture
          Object.assign(c, {transparent: true, depthWrite: false, envMapIntensity: 0.95});
        } else if ((m.transparent && !LAMP.test(n)) || glassy) {
          // glass: see-through and glossy, tinted a little where the file gives it no picture
          Object.assign(c, {transparent: true, opacity: Math.min(c.opacity, 0.35), roughness: 0.02, metalness: 0, envMapIntensity: 1.2, depthWrite: false});
          if (!c.map) c.color.set(0x20262c);
          c.userData.sgGlass = {opacity: c.opacity, colour: c.color.clone()};
        } else if (m.transparent) {
          Object.assign(c, {opacity: Math.min(c.opacity, 0.7), roughness: 0.05, depthWrite: false});      // lamp lenses
        } else if (c.metalness >= 0.75) {
          Object.assign(c, {metalness: 1, roughness: Math.min(c.roughness, 0.15), envMapIntensity: 1.1});   // chrome
        } else if (role === 'wheel' && c.roughness >= 0.7) {
          Object.assign(c, {metalness: 0, roughness: 0.92, envMapIntensity: 0.4});                           // tyre rubber
        } else c.envMapIntensity = 0.9;
        m.dispose();
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      for (const m of [].concat(o.material)) if (m.color) m.userData.sgBase = m.color.clone();
      o.userData.sgOwn = true;
      o.castShadow = role !== 'decal';
      o.receiveShadow = false;
      if (role === 'decal') o.renderOrder = 2;
    }
  }

  // the floor: a contact shadow always; on the high-detail setting a dark floor that takes the shadow
  stage() {
    for (const c of [...this.floor.children]) { this.floor.remove(c); if (c !== this.mirror) { c.geometry?.dispose(); c.material?.dispose(); } }
    this.mirror = null;
    const car = this.vehicle?.root;
    if (!car) { this.render(); return; }
    car.updateMatrixWorld(true);
    const box = visibleBox(car);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), y = box.min.y;
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.5, size.z * 1.25),
      new THREE.MeshBasicMaterial({map: this.shadowTex, transparent: true, depthWrite: false, toneMapped: false}));
    blob.rotation.x = -Math.PI / 2; blob.position.set(c.x, y + 0.004, c.z); blob.renderOrder = 1;
    this.floor.add(blob);
    if (this.key) {
      // the key light high and to the front left, wide enough not to throw hard edges
      this.key.position.set(c.x + size.z * 0.5, y + size.z * 1.8, c.z + size.z * 0.8);
      this.key.target.position.copy(c);
      this.key.target.updateMatrixWorld();
    }
    if (this.quality === 'hd') {
      const r = Math.max(size.x, size.z) * 1.5;
      // no mirror image: the car's pieces are skinned, and a clone(true) of a skinned mesh keeps the original's bones, so
      // a flipped copy came out as wheels, suspension and panels scattered under the car (the owner's 5 Dec screenshots)
      // the floor is unlit (a spotlit disc under a key light looks like a stage, not a studio), the shadow a layer of its own
      const floor = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshBasicMaterial({color: 0x101116, transparent: true,
        opacity: 0.9, alphaMap: this.fadeTex, depthWrite: false}));
      floor.rotation.x = -Math.PI / 2; floor.position.set(c.x, y, c.z);
      floor.userData.sgDisc = true; floor.visible = !(this.bd?.on || this.sixGar?.on);
      this.floor.add(floor);
      const shade = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.ShadowMaterial({opacity: 0.45, depthWrite: false}));
      shade.rotation.x = -Math.PI / 2; shade.position.set(c.x, y + 0.002, c.z); shade.receiveShadow = true; shade.renderOrder = 1;
      this.floor.add(shade);
      if (this.key) {
        const s = this.key.shadow.camera, e = Math.max(size.x, size.z) * 0.9;
        Object.assign(s, {left: -e, right: e, top: e, bottom: -e, near: 0.1, far: size.z * 6});
        s.updateProjectionMatrix();
      }
    }
    this.sixGaragePlace();
    this.bdSchedule();
    this.render();
  }

  // light bar lamps: the meshes of the files marked siren (the parts only this police or emergency configuration has)
  // that are lamps (see-through, emissive or named so), and any mesh or material named siren or light bar. Each takes
  // red or blue by its side of the car.
  findSirens() {
    const car = this.vehicle?.root, S = this.sirens;
    for (const l of S.lights) { l.parent?.remove(l); l.dispose?.(); }
    S.meshes = []; S.lights = [];
    if (!car) return;
    car.updateMatrixWorld(true);
    const cbox = new THREE.Box3().setFromObject(car, true), cx = cbox.getCenter(new THREE.Vector3()).x;
    car.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      let fileSiren = false;
      for (let p = o; p && p !== car; p = p.parent) if (p.userData.sgSiren) fileSiren = true;
      const mats = [].concat(o.material);
      const lamp = mats.some(m => m.transparent || (m.emissive && m.emissive.getHex() !== 0) || SIREN.test(matName(m))) || SIREN.test(o.name);
      if (!(fileSiren && lamp) && !SIREN.test(o.name) && !mats.some(m => SIREN.test(matName(m)))) return;
      const b = new THREE.Box3().setFromObject(o, true), x = b.getCenter(new THREE.Vector3()).x;
      for (const m of mats) if (m.emissive) m.userData.sgEmissive = {c: m.emissive.clone(), i: m.emissiveIntensity};
      S.meshes.push({o, side: x < cx ? 0 : 1});
    });
    if (S.meshes.length) {
      const top = cbox.max.y + 0.15, c = cbox.getCenter(new THREE.Vector3()), w = (cbox.max.x - cbox.min.x) * 0.3;
      for (const [col, dx] of [[0xff2020, -w], [0x2050ff, w]]) {
        const l = new THREE.PointLight(col, 0, (cbox.max.z - cbox.min.z) * 1.4, 2);
        l.position.set(c.x + dx, top, c.z);
        this.root.add(l); S.lights.push(l);
      }
    }
    if (S.on) this.setSirens(true);
  }
  get hasSirens() { return this.sirens.meshes.length > 0; }
  setSirens(on) {
    const S = this.sirens;
    S.on = !!on && S.meshes.length > 0;
    S.t0 = performance.now();
    this.lightUp(S.on ? 0 : -1);
    if (!S.on) this.setSirenAudio('off');
    this.tick();
    return S.on;
  }
  setSirenPattern(pattern) {
    const ok = ['patrol', 'amber', 'steady'];
    this.sirens.pattern = ok.includes(pattern) ? pattern : 'patrol';
    this.sirens.t0 = performance.now();
    if (this.sirens.on) { this.lightUp(0); this.tick(); }
    return this.sirens.pattern;
  }
  setSirenAudio(mode) {
    const S = this.sirens;
    const ok = ['off', 'wail', 'yelp'];
    const m = ok.includes(mode) && S.on ? mode : 'off';
    if (S.osc) { try { S.osc.stop(); S.osc.disconnect(); } catch {} S.osc = null; }
    if (S.lfo) { try { S.lfo.stop(); S.lfo.disconnect(); } catch {} S.lfo = null; }
    if (S.gain) { try { S.gain.disconnect(); } catch {} S.gain = null; }
    S.audio = m;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (m === 'off' || !AC) { S.audio = 'off'; return 'off'; }
    try {
      if (!S.ac) S.ac = new AC();
      if (S.ac.state === 'suspended') S.ac.resume().catch(() => {});
      const osc = S.ac.createOscillator(), lfo = S.ac.createOscillator(), lfoGain = S.ac.createGain();
      const filter = S.ac.createBiquadFilter(), gain = S.ac.createGain();
      osc.type = 'sawtooth';
      filter.type = 'bandpass'; filter.frequency.value = 1150; filter.Q.value = 1.6;
      const cfg = m === 'wail' ? {base: 950, span: 380, rate: 0.28, wave: 'sine'} : {base: 1050, span: 420, rate: 2.6, wave: 'sine'};
      osc.frequency.value = cfg.base;
      lfo.type = cfg.wave; lfo.frequency.value = cfg.rate; lfoGain.gain.value = cfg.span;
      gain.gain.value = 0.045;
      lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
      osc.connect(filter); filter.connect(gain); gain.connect(S.ac.destination);
      osc.start(); lfo.start();
      S.osc = osc; S.lfo = lfo; S.gain = gain;
    } catch { S.audio = 'off'; }
    return S.audio;
  }
  // phase -1: off (the lamps as the file has them); otherwise the left side lit in even phases, the right in odd ones
  // (red and blue, or both amber), both steady with reduced motion or the 'steady' pattern
  lightUp(phase) {
    const S = this.sirens, pat = S.pattern || 'patrol', steady = REDUCED() || pat === 'steady';
    const colors = pat === 'amber' ? [0xff9800, 0xffd166] : [0xff2020, 0x2050ff];
    for (const {o, side} of S.meshes) for (const m of [].concat(o.material)) {
      if (!m.emissive) continue;
      if (phase === -1) { const e = m.userData.sgEmissive; if (e) { m.emissive.copy(e.c); m.emissiveIntensity = e.i; } continue; }
      const lit = steady || (phase % 2) === side;
      m.emissive.set(colors[side]);
      m.emissiveIntensity = lit ? 6 : 0.15;
    }
    S.lights.forEach((l, i) => {
      if (phase < 0) { l.intensity = 0; return; }
      l.color.set(colors[i]);
      l.intensity = (steady || (phase % 2) === i) ? 4 : 0;
    });
  }
  setSpin(on, byUser = false) {
    this.spin = !!on;
    this.controls.autoRotate = this.spin;
    if (byUser) this.host.dispatchEvent(new CustomEvent('sg-spin', {detail: this.spin}));
    this.tick();
  }
  setWheelSpin(on) {
    this.wheelSpin = !!on;
    this.tick();
  }
  setHazards(on) {
    this.hazardsOn = !!on;
    this._hazardsT0 = performance.now();
    if (!this.hazardsOn) this._applyHazardPhase(false);
    this.tick();
  }
  _applyHazardPhase(lit) {
    if (!this.vehicle?.root) return;
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      const oname = (o.name || '').toLowerCase();
      for (const m of [].concat(o.material)) {
        const mname = (m?.name || '').toLowerCase();
        const isTurn = /indicator|turn|blinker|signal|amber|corner_light|hazard|headlight|taillight|lamp_/.test(mname)
          || /indicator|turn|blinker|signal|hazard/.test(oname);
        if (isTurn && m.emissive) {
          if (m.userData._origEmissive === undefined) {
            m.userData._origEmissive = m.emissive.clone();
            m.userData._origEmissiveInt = m.emissiveIntensity ?? 1;
          }
          if (lit) {
            m.emissive.setHex(0xff8c00);
            m.emissiveIntensity = 3.6;
          } else if (this.headlightsOn || this.brakesOn) {
            this.setHeadlights(this.headlightsOn, false);
            if (this.brakesOn) this.setBrakes(true, false);
          } else {
            m.emissive.copy(m.userData._origEmissive);
            m.emissiveIntensity = m.userData._origEmissiveInt;
          }
          m.needsUpdate = true;
        }
      }
    });
  }
  // the frame loop runs only while something moves (the turntable, wheel spin, hazard flashers, flashing lamps) and the page is visible
  tick() {
    const moving = this.renderer && !this.lost && (this.spin || this.wheelSpin || (this.hazardsOn && !REDUCED()) || (this.sirens.on && !REDUCED() && this.sirens.pattern !== 'steady')) && document.visibilityState !== 'hidden';
    this.controls.autoRotate = !!this.spin;
    if (!moving) { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; this.render(); return; }
    if (this.raf) return;
    const step = () => {
      this.raf = 0;
      if (!this.renderer) return;
      // each side lit for 320 ms, then the other: about 1.6 flashes a second a side, under WCAG 2.3.1's three
      if (this.sirens.on && !REDUCED()) this.lightUp(Math.floor((performance.now() - this.sirens.t0) / 160) % 4 < 2 ? 0 : 1);
      if (this.hazardsOn && !REDUCED()) {
        const phase = Math.floor((performance.now() - (this._hazardsT0 || 0)) / 360) % 2 === 0;
        if (phase !== this._lastHazardPhase) {
          this._lastHazardPhase = phase;
          this._applyHazardPhase(phase);
        }
      }
      if (this.wheelSpin && this.vehicle?.root) {
        for (const o of this.vehicle.root.children) if (o.userData?.sgRole === 'wheel') o.rotation.x += 0.14;
      }
      this.controls.update();
      this.render();
      if ((this.spin || this.wheelSpin || (this.hazardsOn && !REDUCED()) || (this.sirens.on && !REDUCED() && this.sirens.pattern !== 'steady')) && document.visibilityState !== 'hidden') this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  // window tint, shown only (the game's five: stock, light smoke, dark smoke, limo, pure black): the glass dress() marked
  setWindowTint(level = 0, draw = true) {
    if (!this.vehicle) return;
    const k = [0, 0.3, 0.55, 0.75, 0.9][Math.max(0, Math.min(4, level | 0))];
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        const g = m.userData.sgGlass;
        if (!g) continue;
        m.opacity = g.opacity + (0.97 - g.opacity) * k;
        m.color.copy(g.colour).lerp(new THREE.Color(0x050608), k);
      }
    });
    if (draw) this.render();
  }
  setLampTint(frontHex = null, rearHex = null, draw = true) {
    if (!this.vehicle) return;
    const fCol = frontHex ? new THREE.Color(frontHex) : null;
    const rCol = rearHex ? new THREE.Color(rearHex) : null;
    const fRx = /headlight|lamp_f|light_f|front_light|hl_|drl/i;
    const rRx = /taillight|tail_light|lamp_r|light_r|rear_light|brake_light|tl_/i;
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      const nm = `${o.name || ''} ${o.parent?.name || ''}`;
      for (const m of [].concat(o.material)) {
        if (!m || !m.color) continue;
        const mn = `${nm} ${m.name || ''}`;
        const isF = fRx.test(mn), isR = rRx.test(mn);
        if (!isF && !isR) continue;
        if (!m.userData.infLampBase) m.userData.infLampBase = {color: m.color.clone(), emissive: m.emissive ? m.emissive.clone() : null};
        const base = m.userData.infLampBase;
        const tgt = isR ? rCol : fCol;
        if (tgt) {
          m.color.copy(base.color).lerp(tgt, 0.72);
          if (m.emissive && base.emissive) m.emissive.copy(tgt).multiplyScalar(0.35);
        } else {
          m.color.copy(base.color);
          if (m.emissive && base.emissive) m.emissive.copy(base.emissive);
        }
        m.needsUpdate = true;
      }
    });
    if (draw) this.render();
  }
  // the body paint: the materials dress() marked as the primary paint ('#rrggbb' sRGB, null for the file's own).
  // On GTA VI Explorer six_vpart meshes, paint lives in COLOR_0 while neutral grey (17, 17, 18) marks matte trim/interior.
  setPaint(rgb, draw = true) {
    if (!this.vehicle) return false;
    const c = colourOf(rgb);
    let n = 0;
    const paintedGeos = new Set();
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (m.userData.sixPaint) {
          const at = o.geometry?.attributes?.color;
          if (at && !paintedGeos.has(o.geometry)) {
            paintedGeos.add(o.geometry);
            const arr = at.array, k = at.itemSize;
            if (!o.geometry.userData.sixOrigColor) o.geometry.userData.sixOrigColor = arr.slice();
            const orig = o.geometry.userData.sixOrigColor;
            const sc = arr instanceof Float32Array ? 1 : 255;
            const g0 = (17 / 255) * sc, g2 = (18 / 255) * sc, eps = (1.2 / 255) * sc;
            for (let i = 0; i < at.count; i++) {
              const j = i * k;
              const isTrim = Math.abs(orig[j] - g0) <= eps && Math.abs(orig[j + 1] - g0) <= eps && Math.abs(orig[j + 2] - g2) <= eps;
              if (!c || isTrim) {
                arr[j] = orig[j]; arr[j + 1] = orig[j + 1]; arr[j + 2] = orig[j + 2];
              } else {
                arr[j] = c.r * sc; arr[j + 1] = c.g * sc; arr[j + 2] = c.b * sc;
              }
            }
            at.needsUpdate = true;
          }
          n++;
        } else if (m.userData.sgPaint) {
          m.color.copy(c || m.userData.sgBase || new THREE.Color(1, 1, 1));
          n++;
        }
      }
    });
    this.vehicle.colour = rgb ?? null;
    if (draw) this.render();
    return n > 0;
  }
  // Apply a real GTA VI body paint finish (Chrome, Brushed Metal, Solid Matte, Satin, Metallic, Gloss, Flip/Chameleon)
  // directly on top of the current body paint colour without replacing the colour itself.
  setPaintFinish(finishName, draw = true) {
    if (!this.vehicle) return false;
    const nm = String(finishName || '').toLowerCase();
    let p = {metalness: 0.32, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.04, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 1.05};
    if (/chrome/.test(nm)) {
      p = {metalness: 0.98, roughness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.02, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 1.45};
    } else if (/brushed/.test(nm)) {
      p = {metalness: 0.92, roughness: 0.28, clearcoat: 0.35, clearcoatRoughness: 0.24, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 1.25};
    } else if (/matte metallic/.test(nm)) {
      p = {metalness: 0.58, roughness: 0.62, clearcoat: 0.08, clearcoatRoughness: 0.55, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 0.85};
    } else if (/solid matte|matte/.test(nm)) {
      p = {metalness: 0.04, roughness: 0.82, clearcoat: 0.0, clearcoatRoughness: 0.8, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 0.65};
    } else if (/satin metallic/.test(nm)) {
      p = {metalness: 0.62, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.28, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 1.0};
    } else if (/solid satin|satin/.test(nm)) {
      p = {metalness: 0.14, roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.35, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 0.85};
    } else if (/flip|shift|pearl/.test(nm)) {
      p = {metalness: 0.55, roughness: 0.22, clearcoat: 1.0, clearcoatRoughness: 0.03, iridescence: 0.95, iridescenceIOR: 2.2, envMapIntensity: 1.25};
    } else if (/glitter/.test(nm)) {
      p = {metalness: 0.68, roughness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.03, iridescence: 0.35, iridescenceIOR: 1.6, envMapIntensity: 1.25};
    } else if (/metallic/.test(nm)) {
      p = {metalness: 0.64, roughness: 0.24, clearcoat: 1.0, clearcoatRoughness: 0.04, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 1.2};
    } else if (/smooth gloss|gloss/.test(nm)) {
      p = {metalness: 0.12, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.02, iridescence: 0, iridescenceIOR: 1.3, envMapIntensity: 1.15};
    }
    let n = 0;
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (m.userData.sixPaint || m.userData.sgPaint) {
          if ('metalness' in m) m.metalness = p.metalness;
          if ('roughness' in m) m.roughness = p.roughness;
          if ('clearcoat' in m) m.clearcoat = p.clearcoat;
          if ('clearcoatRoughness' in m) m.clearcoatRoughness = p.clearcoatRoughness;
          if ('iridescence' in m) m.iridescence = p.iridescence;
          if ('iridescenceIOR' in m) m.iridescenceIOR = p.iridescenceIOR;
          if ('envMapIntensity' in m) m.envMapIntensity = p.envMapIntensity;
          m.needsUpdate = true;
          n++;
        }
      }
    });
    this.vehicle.paintFinish = finishName ?? null;
    if (draw) this.render();
    return n > 0;
  }
  // Smooth camera angle presets (Front 3/4, Side, Rear 3/4, Top, Wheels, Auto)
  setCamPreset(name = 'auto') {
    this.camPreset = name;
    if (!this.vehicle?.root) return;
    const box = new THREE.Box3().setFromObject(this.vehicle.root);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    const rad = Math.max(sz.x, sz.y, sz.z) * 0.58 || 2.4;
    const dirs = {
      auto:   [-0.68, 0.24, -1.0, 2.35],
      front:  [0.0,   0.18, -1.0, 2.25],
      side:   [-1.0,  0.16,  0.0, 2.35],
      rear:   [0.68,  0.26,  1.0, 2.35],
      top:    [-0.15, 1.0,  -0.3, 2.55],
      wheels: [-0.95, 0.08, -0.35, 1.65],
    };
    const [dx, dy, dz, mul] = dirs[name] || dirs.auto;
    const dir = new THREE.Vector3(dx, dy, dz).normalize();
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, rad * mul);
    this.camera.lookAt(c);
    this.controls.update();
    this.render();
  }
  // Showroom lighting mode: 'studio' (default dark glossy), 'night' (moody high-contrast), 'day' (bright daylight)
  setStageMode(mode = 'studio') {
    this.stageMode = mode;
    if (mode === 'night') {
      this.renderer.toneMappingExposure = 0.85;
      this.key.color.set('#dce8ff'); this.rim.color.set('#8db6ff');
      this.key.intensity = 0.65; this.fill.intensity = 0.18; this.rim.intensity = 1.65;
      this.scene.environmentIntensity = 0.55;
      this.setHeadlights(true, false);
    } else if (mode === 'hellfire') {
      this.renderer.toneMappingExposure = 1.02;
      this.key.color.set('#ffd2b8'); this.rim.color.set('#ff3b1f');
      this.key.intensity = 1.15; this.fill.intensity = 0.25; this.rim.intensity = 2.4;
      this.scene.environmentIntensity = 0.72;
      this.setHeadlights(true, false);
    } else if (mode === 'sunset') {
      this.renderer.toneMappingExposure = 1.14;
      this.key.color.set('#ffae6b'); this.rim.color.set('#ff4fd8');
      this.key.intensity = 1.75; this.fill.intensity = 0.42; this.rim.intensity = 1.55;
      this.scene.environmentIntensity = 1.05;
    } else if (mode === 'day') {
      this.renderer.toneMappingExposure = 1.32;
      this.key.color.set('#ffffff'); this.rim.color.set('#ffffff');
      this.key.intensity = 2.05; this.fill.intensity = 0.85; this.rim.intensity = 0.8;
      this.scene.environmentIntensity = 1.45;
    } else {
      this.renderer.toneMappingExposure = 1.18;
      this.key.color.set('#ffffff'); this.rim.color.set('#ffffff');
      this.key.intensity = 1.55; this.fill.intensity = 0.45; this.rim.intensity = 1.1;
      this.scene.environmentIntensity = 1.15;
    }
    this.render();
  }
  // Swing doors, hood/bonnet, and trunk/boot open or closed for showroom inspection
  setDoorsOpen(on, draw = true) {
    this.doorsOpen = !!on;
    const root = this.vehicle?.root || this.root;
    if (!root) return;
    let moved = 0;
    root.traverse(o => {
      const nm = (o.name || '').toLowerCase();
      if (!nm || o === root) return;
      const isLeftDoor = /door_dside|door_lf|door_lr|door_l\b/.test(nm);
      const isRightDoor = /door_pside|door_rf|door_rr|door_r\b/.test(nm);
      const isHood = /\b(?:bonnet|hood)\b/.test(nm);
      const isTrunk = /\b(?:boot|trunk|tailgate)\b/.test(nm);
      if (!isLeftDoor && !isRightDoor && !isHood && !isTrunk) return;
      if (!o.userData._origRot) o.userData._origRot = [o.rotation.x, o.rotation.y, o.rotation.z];
      const [rx, ry, rz] = o.userData._origRot;
      if (this.doorsOpen) {
        if (isLeftDoor) o.rotation.set(rx, ry, rz - 0.72);
        else if (isRightDoor) o.rotation.set(rx, ry, rz + 0.72);
        else if (isHood) o.rotation.set(rx + 0.52, ry, rz);
        else if (isTrunk) o.rotation.set(rx - 0.58, ry, rz);
      } else {
        o.rotation.set(rx, ry, rz);
      }
      moved++;
    });
    this.doorsMovedCount = moved;
    if (draw) this.render();
    return moved;
  }
  // Toggle wireframe X-ray inspection on vehicle meshes
  setWireframe(on, draw = true) {
    this.wireframeOn = !!on;
    const root = this.vehicle?.root || this.root;
    if (!root) return;
    root.traverse(o => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (m && 'wireframe' in m) m.wireframe = this.wireframeOn;
      }
    });
    if (draw) this.render();
  }
  // Render a fresh frame and return a PNG data URL snapshot of the 3D showroom
  snapshot() {
    if (!this.renderer) return null;
    this.render();
    try { return this.renderer.domElement.toDataURL('image/png'); } catch { return null; }
  }
  // Toggle emissive headlight & taillight glow on the 3D vehicle
  setHeadlights(on, draw = true) {
    this.headlightsOn = !!on;
    if (!this.vehicle?.root) return;
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      const oname = (o.name || '').toLowerCase();
      for (const m of [].concat(o.material)) {
        const mname = (m?.name || '').toLowerCase();
        const isHead = /headlight|lamp_f|light_f|drl|foglight|emissive/.test(mname) || /headlight|lamp_f/.test(oname);
        const isTail = /taillight|brakelight|lamp_r|light_r|rear_light/.test(mname) || /taillight|brakelight/.test(oname);
        if ((isHead || isTail) && m.emissive) {
          if (m.userData._origEmissive === undefined) {
            m.userData._origEmissive = m.emissive.clone();
            m.userData._origEmissiveInt = m.emissiveIntensity ?? 1;
          }
          if (this.headlightsOn) {
            m.emissive.setHex(isTail ? 0xff1e1e : 0xfff6e5);
            m.emissiveIntensity = isTail ? 2.4 : 3.2;
          } else {
            m.emissive.copy(m.userData._origEmissive);
            m.emissiveIntensity = m.userData._origEmissiveInt;
          }
          m.needsUpdate = true;
        }
      }
    });
    if (draw) this.render();
  }
  // Toggle bright crimson brake-light emissive glow on rear taillight/brake meshes
  setBrakes(on, draw = true) {
    this.brakesOn = !!on;
    if (!this.vehicle?.root) return;
    this.vehicle.root.traverse(o => {
      if (!o.isMesh) return;
      const oname = (o.name || '').toLowerCase();
      for (const m of [].concat(o.material)) {
        const mname = (m?.name || '').toLowerCase();
        const isBrake = /taillight|brakelight|brake|lamp_r|light_r|rear_light|stop_light/.test(mname)
          || /taillight|brakelight|brake/.test(oname);
        if (isBrake && m.emissive) {
          if (m.userData._origEmissive === undefined) {
            m.userData._origEmissive = m.emissive.clone();
            m.userData._origEmissiveInt = m.emissiveIntensity ?? 1;
          }
          if (this.brakesOn) {
            m.emissive.setHex(0xff0d0d);
            m.emissiveIntensity = 4.5;
          } else if (this.headlightsOn) {
            m.emissive.setHex(0xff1e1e);
            m.emissiveIntensity = 2.4;
          } else {
            m.emissive.copy(m.userData._origEmissive);
            m.emissiveIntensity = m.userData._origEmissiveInt;
          }
          m.needsUpdate = true;
        }
      }
    });
    if (draw) this.render();
  }
  // Position the neon underglow plane + downward point light directly beneath the current 3D vehicle
  _positionUnderglow() {
    if (!this._underglowMesh || !this._underglowLight || !this.vehicle?.root) return;
    const box = new THREE.Box3().setFromObject(this.vehicle.root);
    if (box.isEmpty()) return;
    const sz = box.getSize(new THREE.Vector3());
    const ct = box.getCenter(new THREE.Vector3());
    this._underglowMesh.scale.set(Math.max(1.8, sz.x * 1.45), Math.max(2.6, sz.z * 1.28), 1);
    this._underglowMesh.position.set(ct.x, box.min.y + 0.015, ct.z);
    this._underglowLight.position.set(ct.x, box.min.y + 0.25, ct.z);
  }
  // Live neon underglow plane + downward point light beneath the 3D vehicle (colorHex string, [r,g,b], or null/false to turn off)
  setUnderglow(colorHex = null, draw = true) {
    let col = null;
    if (Array.isArray(colorHex) && colorHex.length >= 3) {
      col = new THREE.Color().setRGB(colorHex[0] / 255, colorHex[1] / 255, colorHex[2] / 255, THREE.SRGBColorSpace);
    } else if (typeof colorHex === 'string' && colorHex.trim()) {
      try { col = new THREE.Color(colorHex.trim()); } catch { col = null; }
    }
    if (!col) {
      this.underglowColor = null;
      if (this._underglowMesh) this._underglowMesh.visible = false;
      if (this._underglowLight) this._underglowLight.visible = false;
      if (draw) this.render();
      return;
    }
    this.underglowColor = '#' + col.getHexString();
    if (!this._underglowMesh) {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
      g.addColorStop(0, 'rgba(255,255,255,0.92)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.48)');
      g.addColorStop(0.78, 'rgba(255,255,255,0.14)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(c);
      const mat = new THREE.MeshBasicMaterial({
        map: tex, color: col, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      this._underglowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      this._underglowMesh.rotation.x = -Math.PI / 2;
      this._underglowMesh.renderOrder = 2;
      this.scene.add(this._underglowMesh);
      this._underglowLight = new THREE.PointLight(col, 2.4, 5.5, 1.6);
      this.scene.add(this._underglowLight);
    }
    this._underglowMesh.material.color.copy(col);
    this._underglowLight.color.copy(col);
    this._positionUnderglow();
    this._underglowMesh.visible = true;
    this._underglowLight.visible = true;
    if (draw) this.render();
  }
  clear() {
    if (this._underglowMesh) this._underglowMesh.visible = false;
    if (this._underglowLight) this._underglowLight.visible = false;
    this.hazardsOn = false; this.brakesOn = false; this.underglowColor = null;
    if (this._rideEl) this._rideEl.hidden = true;
    if (this.sirens) this.setSirenAudio('off');
    if (this.mirror) { this.floor.remove(this.mirror); this.mirror = null; }
    for (const l of this.sirens?.lights || []) l.parent?.remove(l);
    if (this.sirens) { this.sirens.meshes = []; this.sirens.lights = []; }
    super.clear();
  }
  dispose() {
    this.setSirenAudio('off');
    if (this.sirens?.ac) { this.sirens.ac.close().catch(() => {}); this.sirens.ac = null; }
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    document.removeEventListener('visibilitychange', this.vis);
    this.clear();
    if (this._underglowMesh) {
      this.scene.remove(this._underglowMesh);
      this._underglowMesh.geometry?.dispose();
      this._underglowMesh.material?.map?.dispose();
      this._underglowMesh.material?.dispose();
      this._underglowMesh = null;
    }
    if (this._underglowLight) {
      this.scene.remove(this._underglowLight);
      this._underglowLight.dispose?.();
      this._underglowLight = null;
    }
    if (this.sixGar) {
      this.sixGar.job++;
      for (const entry of this.sixGar.cache.values()) {
        if (entry.grp) { this.scene.remove(entry.grp); disposeTree(entry.grp); }
        entry.lamps?.traverse?.(l => l.dispose?.());
        entry.env?.dispose?.();
      }
      this.sixGar.cache.clear();
    }
    for (const c of [...this.floor.children]) { this.floor.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
    this.shadowTex?.dispose(); this.fadeTex?.dispose();
    super.dispose();
  }
}
