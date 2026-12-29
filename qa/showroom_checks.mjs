/**
 * Offline Node regression checks for 3D Showroom underglow, lighting toggles,
 * Merge Lab swatch sync, stance repositioning, and GPU disposal.
 *
 * Run from workspace root:
 *   node --test infamous-gta6-editor/qa/showroom_checks.mjs
 * Or from infamous-gta6-editor/:
 *   node --test qa/showroom_checks.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UI_DIR = path.resolve(__dirname, '../src/infamous/ui');

// Resolve browser import-map specifiers ("three", "three/addons/*") to the bundled Three.js 0.170.0
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three') {
      return {
        shortCircuit: true,
        url: pathToFileURL(path.join(UI_DIR, 'vendor/three/build/three.module.min.js')).href,
      };
    }
    if (specifier.startsWith('three/addons/')) {
      const rel = specifier.slice('three/addons/'.length);
      return {
        shortCircuit: true,
        url: pathToFileURL(path.join(UI_DIR, 'vendor/three/examples/jsm', rel)).href,
      };
    }
    return nextResolve(specifier, context);
  },
});

const THREE = await import('three');
const { Showroom } = await import(pathToFileURL(path.join(UI_DIR, 'viewer3d.js')).href);

// ---------------------------------------------------------------------------
// Minimal DOM & Canvas stubs for running real Showroom + app.js in Node
// ---------------------------------------------------------------------------

function make2dCanvasStub() {
  const stops = [];
  return {
    width: 0,
    height: 0,
    getContext(type) {
      if (type !== '2d') return null;
      return {
        fillStyle: '',
        createRadialGradient() {
          return {
            addColorStop(offset, color) { stops.push([offset, color]); },
          };
        },
        fillRect() {},
        drawImage() {},
        _stops: stops,
      };
    },
  };
}

class FakeElement {
  constructor(tag = 'div', id = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.dataset = {};
    this.style = { setProperty() {} };
    this.className = '';
    this.innerHTML = '';
    this.textContent = '';
    this.value = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.tabIndex = 0;
    this.clientWidth = 800;
    this.clientHeight = 500;
    this.parentNode = null;
    this.children = [];
    this._attrs = new Map();
    this._listeners = new Map();
    const classes = new Set();
    this._classes = classes;
    this.classList = {
      add(...xs) { xs.forEach(x => classes.add(x)); },
      remove(...xs) { xs.forEach(x => classes.delete(x)); },
      toggle(x, force) {
        if (force === undefined) {
          if (classes.has(x)) { classes.delete(x); return false; }
          classes.add(x); return true;
        }
        if (force) classes.add(x); else classes.delete(x);
        return !!force;
      },
      contains(x) { return classes.has(x); },
    };
  }
  setAttribute(k, v) { this._attrs.set(k, String(v)); }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  hasAttribute(k) { return this._attrs.has(k); }
  removeAttribute(k) { this._attrs.delete(k); }
  addEventListener(ev, fn) {
    if (!this._listeners.has(ev)) this._listeners.set(ev, new Set());
    this._listeners.get(ev).add(fn);
  }
  removeEventListener(ev, fn) { this._listeners.get(ev)?.delete(fn); }
  dispatchEvent(ev) {
    for (const fn of this._listeners.get(ev.type) || []) fn(ev);
    return true;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n && typeof n === 'object') {
        n.parentNode = this;
        this.children.push(n);
      }
    }
  }
  remove() {
    if (this.parentNode?.children) {
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    }
    this.parentNode = null;
  }
  focus() {}
  contains() { return false; }
  getBoundingClientRect() { return { width: this.clientWidth, height: this.clientHeight, top: 0, left: 0 }; }
  closest(sel) {
    if (sel === '[data-act]' && this.dataset.act) return this;
    return null;
  }
  querySelector(sel) {
    return this._queryMap?.get(sel) || null;
  }
  querySelectorAll(sel) {
    const hit = this.querySelector(sel);
    return hit ? [hit] : [];
  }
}

/**
 * Create a lightweight Showroom instance backed by real Showroom.prototype
 * methods and real Three.js Scene/Color/Box3/Mesh/PointLight objects, without
 * requiring a native WebGL context.
 */
function createHeadlessShowroom() {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevMatchMedia = globalThis.matchMedia;

  const docListeners = new Map();
  let rafSeq = 1;
  const cancelledRafs = [];
  const createdCanvases = [];

  globalThis.window = globalThis;
  globalThis.document = {
    visibilityState: 'visible',
    createElement(tag) {
      if (tag === 'canvas') {
        const c = make2dCanvasStub();
        createdCanvases.push(c);
        return c;
      }
      return new FakeElement(tag);
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    },
  };
  globalThis.requestAnimationFrame = () => rafSeq++;
  globalThis.cancelAnimationFrame = id => { cancelledRafs.push(id); };
  globalThis.matchMedia = () => ({ matches: false });

  const showroom = Object.create(Showroom.prototype);
  const disposalLog = {
    controls: 0,
    envMap: 0,
    renderer: 0,
    forceContextLoss: 0,
    shadowTex: 0,
    fadeTex: 0,
    keyShadowMap: 0,
    roDisconnect: 0,
    canvasRemoved: 0,
    lostListenerRemoved: 0,
  };

  showroom.host = new FakeElement('div');
  showroom.scene = new THREE.Scene();
  showroom.root = new THREE.Group();
  showroom.scene.add(showroom.root);
  showroom.floor = new THREE.Group();
  showroom.scene.add(showroom.floor);
  showroom.slots = new Map();
  showroom.parts = new Map();
  showroom.base = null;
  showroom.vehicle = null;
  showroom.lit = null;
  showroom.home = null;
  showroom.mirror = null;
  showroom.lost = false;
  showroom.disposing = false;
  showroom.spin = false;
  showroom.wheelSpin = false;
  showroom.headlightsOn = false;
  showroom.brakesOn = false;
  showroom.hazardsOn = false;
  showroom.underglowColor = null;
  showroom._underglowMesh = null;
  showroom._underglowLight = null;
  showroom.stageMode = 'studio';
  showroom.sirens = {
    on: false, pattern: 'patrol', audio: 'off',
    ac: null, osc: null, lfo: null, gain: null,
    meshes: [], lights: [], t0: 0,
  };
  showroom.sixGar = { on: false, activeId: '', spec: null, cache: new Map(), job: 0, saved: null };
  showroom.raf = 0;
  showroom.vis = () => {};
  globalThis.document.addEventListener('visibilitychange', showroom.vis);

  showroom.renderCalls = 0;
  showroom.stageCalls = 0;
  showroom.render = () => { showroom.renderCalls++; };
  showroom.stage = () => { showroom.stageCalls++; };
  showroom.onLost = () => {};
  showroom.controls = {
    autoRotate: false,
    dispose() { disposalLog.controls++; },
  };
  showroom.envMap = { dispose() { disposalLog.envMap++; } };
  showroom.shadowTex = { dispose() { disposalLog.shadowTex++; } };
  showroom.fadeTex = { dispose() { disposalLog.fadeTex++; } };
  showroom.key = { shadow: { map: { dispose() { disposalLog.keyShadowMap++; } } } };
  showroom.ro = { disconnect() { disposalLog.roDisconnect++; } };
  showroom.renderer = {
    domElement: {
      removeEventListener(ev, fn) { if (ev === 'webglcontextlost' && fn === showroom.onLost) disposalLog.lostListenerRemoved++; },
      remove() { disposalLog.canvasRemoved++; },
    },
    dispose() { disposalLog.renderer++; },
    forceContextLoss() { disposalLog.forceContextLoss++; },
  };

  const restore = () => {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
    globalThis.matchMedia = prevMatchMedia;
  };

  return { showroom, disposalLog, docListeners, cancelledRafs, createdCanvases, restore };
}

/**
 * Build a realistic 3D vehicle scene graph with bodyWrap, brake/headlight/indicator
 * emissive materials, and optional six_wheels or asmWheels for stance tests.
 */
function buildMockVehicle({ width = 2.0, height = 1.4, length = 4.4, withSixWheels = false, withAsmWheels = false } = {}) {
  const car = new THREE.Group();
  car.name = 'vehicle';

  const bodyWrap = new THREE.Group();
  bodyWrap.name = 'body_wrap';
  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, length),
    new THREE.MeshStandardMaterial({ name: 'car_paint', color: 0x333333 })
  );
  bodyMesh.position.set(0, height / 2 + 0.25, 0);
  bodyWrap.add(bodyMesh);

  const headMat = new THREE.MeshStandardMaterial({ name: 'headlight_glass', emissive: new THREE.Color(0x000000), emissiveIntensity: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ name: 'taillight_brake', emissive: new THREE.Color(0x110000), emissiveIntensity: 0.3 });
  const turnMat = new THREE.MeshStandardMaterial({ name: 'indicator_front', emissive: new THREE.Color(0x000000), emissiveIntensity: 0.1 });

  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.1), headMat);
  headMesh.name = 'headlight_L';
  const tailMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.1), tailMat);
  tailMesh.name = 'taillight_L';
  const turnMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.1), turnMat);
  turnMesh.name = 'indicator_L';

  bodyWrap.add(headMesh, tailMesh, turnMesh);
  car.add(bodyWrap);

  let asmWheels = null;
  if (withSixWheels) {
    const wg = new THREE.Group();
    wg.name = 'six_wheels';
    const positions = [
      { x: -0.95, y: 0.35, z: 1.4, front: true },
      { x: 0.95, y: 0.35, z: 1.4, front: true },
      { x: -0.95, y: 0.35, z: -1.4, front: false },
      { x: 0.95, y: 0.35, z: -1.4, front: false },
    ];
    for (const p of positions) {
      const wn = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.7, 0.7), new THREE.MeshStandardMaterial({ name: 'wheel' }));
      wn.position.set(p.x, p.y, p.z);
      wn.userData.sixW = { x: p.x, y: p.y, z: p.z, front: p.front, s: 1, tk: 0.35 };
      wg.add(wn);
    }
    car.add(wg);
  }
  if (withAsmWheels) {
    asmWheels = [];
    const positions = [
      { x: -0.9, y: 0.36, z: 1.35, front: true },
      { x: 0.9, y: 0.36, z: -1.35, front: false },
    ];
    for (const p of positions) {
      const pivot = new THREE.Group();
      pivot.position.set(p.x, p.y, p.z);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.72, 0.72), new THREE.MeshStandardMaterial({ name: 'asm_wheel' }));
      pivot.add(mesh);
      car.add(pivot);
      asmWheels.push({ node: pivot, x: p.x, y: p.y, z: p.z, front: p.front, radius: 0.36 });
    }
  }

  return { car, bodyWrap, asmWheels, headMat, tailMat, turnMat };
}

/**
 * Boot the real app.js inside a clean Node vm sandbox with minimal DOM stubs
 * and return the test hook API plus event dispatchers and HUD element refs.
 */
function bootAppHarness() {
  const src = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8');
  const elsById = new Map();
  const getIdEl = id => {
    if (!elsById.has(id)) elsById.set(id, new FakeElement('div', id));
    return elsById.get(id);
  };

  const mainEl = getIdEl('main');
  const ge3dHost = new FakeElement('div');
  ge3dHost.setAttribute('data-ge3d-host', '');
  const hudUnderglowBtn = new FakeElement('button');
  hudUnderglowBtn.dataset.act = 'ge-underglow';
  const hudUnderglowInput = new FakeElement('input');
  hudUnderglowInput.value = '#ff2a2a';
  hudUnderglowInput.setAttribute('data-ge-underglow-color', '');

  mainEl._queryMap = new Map([
    ['[data-ge3d-host]', ge3dHost],
    ['[data-act="ge-underglow"]', hudUnderglowBtn],
    ['[data-ge-underglow-color]', hudUnderglowInput],
  ]);

  const docListeners = new Map();
  const winListeners = new Map();

  const doc = {
    documentElement: new FakeElement('html'),
    body: new FakeElement('body'),
    visibilityState: 'visible',
    currentScript: null,
    querySelector(sel) {
      if (mainEl._queryMap.has(sel)) return mainEl._queryMap.get(sel);
      if (/^#[a-z0-9_-]+$/i.test(sel)) return getIdEl(sel.slice(1));
      return null;
    },
    querySelectorAll(sel) {
      const hit = this.querySelector(sel);
      return hit ? [hit] : [];
    },
    getElementById(id) { return getIdEl(id); },
    createElement(tag) {
      if (tag === 'canvas') return make2dCanvasStub();
      return new FakeElement(tag);
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener() {},
  };

  class ResizeObserver { observe() {} unobserve() {} disconnect() {} }
  class MutationObserver { observe() {} disconnect() {} takeRecords() { return []; } }

  let hookedApi = null;
  const win = {
    document: doc,
    SGPlatformChoice: {
      setRefresh() {},
      choice() { return 'ps5'; },
      getPlatform() { return 'ps5'; },
      isSupported() { return true; },
      label() { return 'PS5'; },
    },
    SGXboxFlow: { bind() {} },
    __INFAMOUS_TEST_HOOK__(api) { hookedApi = api; },
    location: { href: 'http://127.0.0.1/', origin: 'http://127.0.0.1', hash: '', search: '', pathname: '/' },
    history: { scrollRestoration: 'auto', replaceState() {}, pushState() {} },
    localStorage: {
      _m: new Map(),
      getItem(k) { return this._m.get(k) ?? null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); },
    },
    sessionStorage: {
      _m: new Map(),
      getItem(k) { return this._m.get(k) ?? null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); },
    },
    navigator: { userAgent: 'node-test', clipboard: {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '0' }),
    scrollTo() {},
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener() {},
    fetch: async () => ({
      ok: true, status: 200, headers: new Headers(),
      json: async () => ({ ok: true, slots: [] }),
      text: async () => '{}',
    }),
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    ResizeObserver,
    MutationObserver,
    HTMLElement: FakeElement,
    HTMLDetailsElement: FakeElement,
    HTMLImageElement: FakeElement,
    CSS: { escape: s => String(s) },
    AbortController, URL, Headers, Blob, FormData, DOMException, CustomEvent, Event,
    Intl, Math, Date, JSON, Map, Set, Array, Object, String, Number, Boolean, RegExp, Error, Promise,
    Uint8Array, DataView, ArrayBuffer, Float32Array, TextDecoder, TextEncoder,
    console, performance,
  };
  win.window = win;
  win.self = win;
  win.globalThis = win;

  const ctx = vm.createContext(win);
  vm.runInContext(src, ctx, { filename: 'app.js' });
  assert.ok(hookedApi, 'app.js test hook should register');

  const dispatchDoc = (type, target) => {
    const ev = { type, target, preventDefault() {}, stopPropagation() {} };
    for (const fn of docListeners.get(type) || []) fn(ev);
  };

  return {
    api: hookedApi,
    win,
    mainEl,
    hudUnderglowBtn,
    hudUnderglowInput,
    dispatchDoc,
    toastEl: getIdEl('toast'),
    FakeElement,
  };
}

// the stance settings as the engine sends them (garage.py STANCE_SPECS): no word-building fields
const ENGINE_STANCE = [...fs.readFileSync(path.resolve(__dirname, '../src/infamous/engine/garage.py'), 'utf8')
  .matchAll(/\{'key': '(\w+)',\s+'label': '([^']+)',\s+'group': '(\w+)',\s+'prefix': '(\w+)',\s+'neg': '(\w+)',\s+'pos': '(\w+)',\s+'min': (-?\d+),\s+'max': (-?\d+),\s+'seenMin': (-?\d+),\s+'seenMax': (-?\d+)\}/g)]
  .map(([, key, label, group, prefix, neg, pos, min, max, seenMin, seenMax]) => ({
    sent: { key, label, group, min: +min, max: +max, seenMin: +seenMin, seenMax: +seenMax }, prefix, neg, pos,
  }));

/**
 * Populate a realistic save slot with two garage vehicles in the app harness.
 */
function seedGarageFixture(api, { file = 'SARC0001' } = {}) {
  const { S } = api;
  S.slot = file;
  S.tab = 'garage';
  S.state = {
    slots: [{ file, label: 'Manual 1', modified: false }],
  };
  assert.equal(ENGINE_STANCE.length, 15, 'every engine stance setting was read');
  S.garage[file] = {
    stanceSpec: ENGINE_STANCE.map(x => ({ ...x.sent })),
    catalogue: [
      { model: 'aabbccdd', name: 'banshee', label: 'Banshee GTS', class: 'Sports' },
      { model: 'eeff0011', name: 'coquette', label: 'Coquette D10', class: 'Sports' },
    ],
    paintColors: [
      { name: 'Graphite Gray', rgb: '#606060', primary: 'aaaaaaaa' },
      { name: 'Vice Magenta', rgb: '#ff2d95', primary: 'bbbbbbbb' },
      { name: 'Ocean Cyan', rgb: '#00e5ff', primary: 'cccccccc' },
      { name: 'Toxic Lime', rgb: '#39ff14', secondary: 'dddddddd' },
    ],
    properties: [
      { id: 'prop1', label: 'Vice Garage', owned: true, spots: [{ id: 'sp0', index: 0 }, { id: 'sp1', index: 1 }] },
    ],
    vehicles: [
      {
        key: '11111111',
        model: 'aabbccdd',
        label: 'Banshee GTS',
        spot: 'sp0',
        property: 'prop1',
        mergeEdit: true,
        stanceEdit: true,
        recordWords: ['0x52b492a1', '0xbbbbbbbb'], // Saved Front underglow + Vice Magenta primary paint
      },
      {
        key: '22222222',
        model: 'eeff0011',
        label: 'Coquette D10',
        spot: 'sp1',
        property: 'prop1',
        mergeEdit: true,
        stanceEdit: true,
        recordWords: ['0xaaaaaaaa'], // Only Graphite Gray, NO underglow words
      },
    ],
  };
  S.ga.ge.sel = 'v:11111111';
  S.ga.mergeKey = '11111111';
  return { file, car1Id: 'v:11111111', car2Id: 'v:22222222', key1: '11111111', key2: '22222222' };
}

// ---------------------------------------------------------------------------
// 1. Saved & staged underglow color resolution (app.js)
// ---------------------------------------------------------------------------

test('app.js: saved, staged, dropped, and explicit underglow color resolution', () => {
  const { api } = bootAppHarness();
  const { file, key1, key2 } = seedGarageFixture(api);
  const {
    S, gaNormHex, gaNormColor, gaVehicleUnderglow, geResolvedUnderglow,
    gePickerUnderglowColor, gaMergeEnsure,
  } = api;

  // Normalization helpers
  assert.equal(gaNormHex(' 0x52B492A1 '), '52b492a1');
  assert.equal(gaNormHex('15ceb2aa'), '15ceb2aa');
  assert.equal(gaNormColor('  #00E5FF '), '#00e5ff');
  assert.equal(gaNormColor('#fff'), null);
  assert.equal(gaNormColor('not-a-color'), null);

  const car1 = { id: `car:${key1}`, kind: 'car', v: S.garage[file].vehicles[0] };
  const car2 = { id: `car:${key2}`, kind: 'car', v: S.garage[file].vehicles[1] };

  // Car 1 has saved Front underglow + saved Vice Magenta paint
  const ug1 = gaVehicleUnderglow(file, car1);
  assert.equal(ug1.active, true);
  assert.equal(ug1.saved, true);
  assert.equal(ug1.staged, false);
  assert.equal(ug1.dirty, false);
  assert.equal(ug1.front, true);
  assert.equal(ug1.back, false);
  assert.equal(ug1.color, '#ff2d95');
  assert.equal(geResolvedUnderglow(file, car1), '#ff2d95');

  // Car 2 has no underglow kit -> inactive
  const ug2 = gaVehicleUnderglow(file, car2);
  assert.equal(ug2.active, false);
  assert.equal(ug2.color, null);
  assert.equal(geResolvedUnderglow(file, car2), null);
  assert.equal(gePickerUnderglowColor(file, car2, null), '#ff2a2a');

  // Staging an underglow kit word + staged paint word on Car 2 overrides saved gray
  const m2 = gaMergeEnsure(file, key2);
  m2.addWords = ['0x15ceb2aa', '0xcccccccc']; // Back underglow + Ocean Cyan
  const ug2Staged = gaVehicleUnderglow(file, car2);
  assert.equal(ug2Staged.active, true);
  assert.equal(ug2Staged.saved, false);
  assert.equal(ug2Staged.staged, true);
  assert.equal(ug2Staged.dirty, true);
  assert.equal(ug2Staged.back, true);
  assert.equal(ug2Staged.color, '#00e5ff');
  assert.equal(geResolvedUnderglow(file, car2), '#00e5ff');

  // Explicit Merge Lab swatch takes highest priority over staged/saved paint words
  S.ga.mergeUnderglow = { [key2]: '#39FF14' };
  const ug2Explicit = gaVehicleUnderglow(file, car2);
  assert.equal(ug2Explicit.color, '#39ff14');
  assert.equal(ug2Explicit.name, 'Toxic Lime');

  // Dropping saved underglow word on Car 1 deactivates it cleanly
  const m1 = gaMergeEnsure(file, key1);
  m1.dropWords = ['0x52b492a1'];
  const ug1Dropped = gaVehicleUnderglow(file, car1);
  assert.equal(ug1Dropped.active, false);
  assert.equal(ug1Dropped.saved, false);
  assert.equal(ug1Dropped.dirty, true);
  assert.equal(ug1Dropped.color, null);
  assert.equal(geResolvedUnderglow(file, car1), null);
});

// ---------------------------------------------------------------------------
// 2. Manual HUD NEON toggles, overrides & vehicle switching (app.js + Showroom)
// ---------------------------------------------------------------------------

test('app.js + Showroom: manual HUD NEON toggle overrides and vehicle switches stay in sync', () => {
  const { api, hudUnderglowBtn, hudUnderglowInput, dispatchDoc, FakeElement } = bootAppHarness();
  const { file, car1Id, car2Id, key1 } = seedGarageFixture(api);
  const { S, GE, geAct, geResolvedUnderglow, gePickerUnderglowColor, geClose } = api;

  const { showroom, restore } = createHeadlessShowroom();
  try {
    const v1 = buildMockVehicle();
    showroom.root.add(v1.car);
    showroom.vehicle = { root: v1.car, bodyWrap: v1.bodyWrap, paint: [] };
    GE.viewer = showroom;

    // Initial load of Car 1 applies its saved Vice Magenta underglow
    const car1 = api.geCar();
    assert.equal(car1.id, car1Id);
    showroom.setUnderglow(geResolvedUnderglow(file, car1), true);
    assert.equal(showroom.underglowColor, '#ff2d95');

    // Manual HUD NEON toggle OFF suppresses saved underglow for Car 1
    const neonBtn = new FakeElement('button');
    neonBtn.dataset.act = 'ge-underglow';
    geAct(neonBtn);
    assert.equal(showroom.underglowColor, null);
    assert.deepEqual({ ...S.ga.ge.underglow[car1Id] }, { color: '#ff2d95', on: false, manual: true });
    assert.equal(geResolvedUnderglow(file, car1), null);

    // Turn brake lights & hazards ON on Car 1
    const brkBtn = new FakeElement('button');
    brkBtn.dataset.act = 'ge-brakes';
    geAct(brkBtn);
    const hzdBtn = new FakeElement('button');
    hzdBtn.dataset.act = 'ge-hazards';
    geAct(hzdBtn);
    assert.equal(showroom.brakesOn, true);
    assert.equal(showroom.hazardsOn, true);

    // Switch to Car 2: Showroom.clear() resets brakes, hazards, and underglow so nothing leaks across cars
    S.ga.ge.sel = car2Id;
    showroom.clear();
    const v2 = buildMockVehicle();
    showroom.root.add(v2.car);
    showroom.vehicle = { root: v2.car, bodyWrap: v2.bodyWrap, paint: [] };
    const car2 = api.geCar();
    assert.equal(car2.id, car2Id);
    showroom.setUnderglow(geResolvedUnderglow(file, car2), true);
    assert.equal(showroom.brakesOn, false, 'brakesOn must reset on vehicle switch');
    assert.equal(showroom.hazardsOn, false, 'hazardsOn must reset on vehicle switch');
    assert.equal(showroom.underglowColor, null, 'Car 2 has no underglow');

    // Live HUD color picker input turns NEON on manually for Car 2
    hudUnderglowInput.value = '#00e5ff';
    dispatchDoc('input', hudUnderglowInput);
    assert.equal(showroom.underglowColor, '#00e5ff');
    assert.deepEqual({ ...S.ga.ge.underglow[car2Id] }, { color: '#00e5ff', on: true, manual: true });
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), true);
    assert.equal(hudUnderglowBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(gePickerUnderglowColor(file, car2, showroom), '#00e5ff');

    // Switch back to Car 1: Car 1 keeps its manual OFF override, while Car 2 keeps its manual ON override
    S.ga.ge.sel = car1Id;
    showroom.clear();
    showroom.setUnderglow(geResolvedUnderglow(file, car1), true);
    assert.equal(showroom.underglowColor, null, 'Car 1 manual OFF override should persist across switch');
    assert.equal(geResolvedUnderglow(file, car2), '#00e5ff', 'Car 2 manual ON override should persist');

    // Stale viewer reference safety: closing the 3D showroom disposes and nulls GE.viewer
    geClose();
    assert.equal(GE.viewer, null);
    assert.doesNotThrow(() => geAct(neonBtn));
    assert.doesNotThrow(() => geAct(brkBtn));
    assert.doesNotThrow(() => geAct(hzdBtn));
    assert.doesNotThrow(() => api.geSyncUnderglowForKey(file, key1));
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 3. Real-time Merge Lab swatch sync (app.js + Showroom)
// ---------------------------------------------------------------------------

test('app.js + Showroom: Merge Lab swatch click, clear, and custom color picker sync live', () => {
  const { api, hudUnderglowBtn, hudUnderglowInput, dispatchDoc, FakeElement } = bootAppHarness();
  const { file, car1Id, car2Id, key1, key2 } = seedGarageFixture(api);
  const { S, GE, gaDraft } = api;

  const { showroom, restore } = createHeadlessShowroom();
  try {
    const v1 = buildMockVehicle();
    showroom.root.add(v1.car);
    showroom.vehicle = { root: v1.car, bodyWrap: v1.bodyWrap, paint: [] };
    GE.viewer = showroom;

    // Pretend user previously turned HUD NEON off manually on Car 1
    S.ga.ge.underglow[car1Id] = { color: '#ff2d95', on: false, manual: true };
    showroom.setUnderglow(null, false);

    // Clicking a Merge Lab swatch for Car 1 stages missing Back word, sets swatch, resets manual override, and updates live Showroom + HUD
    const swBtn = new FakeElement('button');
    swBtn.dataset.act = 'ga-merge-underglow';
    swBtn.dataset.color = '#00e5ff';
    swBtn.dataset.name = 'Ocean Cyan';
    dispatchDoc('click', swBtn);

    const m1 = gaDraft(file).merges[key1];
    assert.ok(m1, 'merge draft should be created for Car 1');
    assert.deepEqual([...m1.addWords], ['0x15ceb2aa'], 'only missing Back word should be added since Front is already saved');
    assert.equal(S.ga.mergeUnderglow[key1], '#00e5ff');
    assert.equal(S.ga.ge.underglow[car1Id], undefined, 'manual HUD override should be cleared on Merge Lab swatch pick');
    assert.equal(showroom.underglowColor, '#00e5ff');
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), true);
    assert.equal(hudUnderglowBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(hudUnderglowInput.value, '#00e5ff');

    // Picking a Merge Lab swatch for Car 2 while Car 1 is displayed in Showroom must NOT clobber Car 1's live Showroom color
    S.ga.mergeKey = key2;
    S.ga.ge.underglow[car2Id] = { color: '#ff2a2a', on: false, manual: true };
    const swBtn2 = new FakeElement('button');
    swBtn2.dataset.act = 'ga-merge-underglow';
    swBtn2.dataset.color = '#39ff14';
    swBtn2.dataset.name = 'Toxic Lime';
    dispatchDoc('click', swBtn2);

    assert.equal(S.ga.mergeUnderglow[key2], '#39ff14');
    assert.deepEqual([...gaDraft(file).merges[key2].addWords], ['0x52b492a1', '0x15ceb2aa']);
    assert.equal(S.ga.ge.underglow[car2Id], undefined, 'Car 2 manual override cleared');
    assert.equal(showroom.underglowColor, '#00e5ff', 'Car 1 live Showroom underglow must stay untouched');

    // Custom Merge Lab color picker input + change on Car 1 updates live Showroom
    S.ga.mergeKey = key1;
    const mergePicker = new FakeElement('input');
    mergePicker.setAttribute('data-ga-merge-underglow-color', '');
    mergePicker.value = '#a855f7';
    dispatchDoc('input', mergePicker);
    assert.equal(showroom.underglowColor, '#a855f7');
    assert.equal(hudUnderglowInput.value, '#a855f7');

    // Clearing staged Merge Lab underglow on Car 1 reverts to its saved Vice Magenta underglow
    const clearBtn = new FakeElement('button');
    clearBtn.dataset.act = 'ga-merge-underglow-clear';
    dispatchDoc('click', clearBtn);
    assert.equal(S.ga.mergeUnderglow[key1], undefined);
    assert.equal(showroom.underglowColor, '#ff2d95', 'should fall back to saved Vice Magenta underglow');
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), true);
    assert.equal(hudUnderglowInput.value, '#ff2d95');

    // Clearing staged Merge Lab underglow on Car 2 (which has no saved underglow) turns it off cleanly
    S.ga.ge.sel = car2Id;
    S.ga.mergeKey = key2;
    showroom.setUnderglow('#39ff14', false);
    dispatchDoc('click', clearBtn);
    assert.equal(S.ga.mergeUnderglow[key2], undefined);
    assert.equal(showroom.underglowColor, null);
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), false);
    assert.equal(hudUnderglowBtn.getAttribute('aria-pressed'), 'false');
  } finally {
    restore();
  }
});

test('app.js + Showroom: Studio inspector ge-ug-kit, ge-ug-swatch, and ge-ug-reset sync cleanly', () => {
  const { api, hudUnderglowBtn, hudUnderglowInput, FakeElement } = bootAppHarness();
  const { file, key1 } = seedGarageFixture(api);
  const { S, GE, geAct, gaDraft } = api;

  const { showroom, restore } = createHeadlessShowroom();
  try {
    const v1 = buildMockVehicle();
    showroom.root.add(v1.car);
    showroom.vehicle = { root: v1.car, bodyWrap: v1.bodyWrap, paint: [] };
    GE.viewer = showroom;
    showroom.setUnderglow('#ff2d95', false);

    // Turning kit off drops the saved Front word and turns Showroom neon off
    const kitOff = new FakeElement('button');
    kitOff.dataset.act = 'ge-ug-kit';
    kitOff.dataset.part = 'off';
    geAct(kitOff);
    assert.deepEqual([...gaDraft(file).merges[key1].dropWords], ['0x52b492a1']);
    assert.equal(showroom.underglowColor, null);
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), false);

    // Picking a Studio swatch re-enables full kit (clears dropWords, adds missing Back word) and syncs Showroom
    const swatch = new FakeElement('button');
    swatch.dataset.act = 'ge-ug-swatch';
    swatch.dataset.color = '#ffd600';
    swatch.dataset.name = 'Solar Gold';
    geAct(swatch);
    assert.deepEqual([...(gaDraft(file).merges[key1].dropWords || [])], []);
    assert.deepEqual([...gaDraft(file).merges[key1].addWords], ['0x15ceb2aa']);
    assert.equal(S.ga.mergeUnderglow[key1], '#ffd600');
    assert.equal(showroom.underglowColor, '#ffd600');
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), true);
    assert.equal(hudUnderglowInput.value, '#ffd600');

    // Resetting staged underglow edits restores Car 1's saved Vice Magenta underglow
    const resetBtn = new FakeElement('button');
    resetBtn.dataset.act = 'ge-ug-reset';
    geAct(resetBtn);
    assert.equal(S.ga.mergeUnderglow[key1], undefined);
    assert.equal(showroom.underglowColor, '#ff2d95');
    assert.equal(hudUnderglowBtn.classList.contains('is-on'), true);
    assert.equal(hudUnderglowInput.value, '#ff2d95');
  } finally {
    restore();
  }
});

test('app.js + Showroom: unmounted 3D host disposes viewer without leaving stale references', () => {
  const { api, mainEl, dispatchDoc, FakeElement } = bootAppHarness();
  const { file, key1 } = seedGarageFixture(api);
  const { S, GE, geResolvedUnderglow } = api;

  const { showroom, disposalLog, restore } = createHeadlessShowroom();
  try {
    const v1 = buildMockVehicle();
    showroom.root.add(v1.car);
    showroom.vehicle = { root: v1.car, bodyWrap: v1.bodyWrap, paint: [] };
    showroom.setUnderglow('#ff2d95', false);
    GE.viewer = showroom;

    // Simulate navigating away from 3D Studio so [data-ge3d-host] is no longer in the DOM
    mainEl._queryMap.delete('[data-ge3d-host]');

    const swBtn = new FakeElement('button');
    swBtn.dataset.act = 'ga-merge-underglow';
    swBtn.dataset.color = '#ff6d00';
    swBtn.dataset.name = 'Ember Orange';
    dispatchDoc('click', swBtn);

    assert.equal(GE.viewer, null, 'unmounted host should dispose and null GE.viewer');
    assert.equal(disposalLog.renderer, 1, 'old viewer renderer should be disposed');
    assert.equal(S.ga.mergeUnderglow[key1], '#ff6d00', 'staged swatch should still be persisted');
    assert.equal(geResolvedUnderglow(file, api.geCar()), '#ff6d00', 're-opening Showroom will resolve Ember Orange');
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 4. Showroom setUnderglow normalization, stance repositioning & GPU disposal
// ---------------------------------------------------------------------------

test('viewer3d.js Showroom: setUnderglow color normalization, mesh reuse, and toggle off', () => {
  const { showroom, createdCanvases, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap } = buildMockVehicle({ width: 2.0, height: 1.4, length: 4.4 });
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, paint: [] };

    // Uppercase + whitespace hex string normalization
    showroom.setUnderglow('  #00E5FF  ', true);
    assert.equal(showroom.underglowColor, '#00e5ff');
    assert.ok(showroom._underglowMesh, 'underglow mesh should be lazily created');
    assert.ok(showroom._underglowLight, 'underglow point light should be lazily created');
    assert.equal(showroom._underglowMesh.visible, true);
    assert.equal(showroom._underglowLight.visible, true);
    assert.equal(showroom._underglowMesh.material.color.getHexString(), '00e5ff');
    assert.equal(showroom._underglowLight.color.getHexString(), '00e5ff');
    assert.equal(createdCanvases.length, 1);
    assert.equal(showroom.renderCalls, 1);

    const meshRef = showroom._underglowMesh;
    const lightRef = showroom._underglowLight;

    // Short 3-digit hex normalization
    showroom.setUnderglow('#f0a', false);
    assert.equal(showroom.underglowColor, '#ff00aa');
    assert.equal(showroom._underglowMesh, meshRef, 'mesh should be reused, not recreated');
    assert.equal(showroom._underglowLight, lightRef, 'light should be reused, not recreated');
    assert.equal(createdCanvases.length, 1);
    assert.equal(showroom.renderCalls, 1, 'draw=false must not call render()');

    // RGB array normalization (sRGB)
    showroom.setUnderglow([255, 42, 42], true);
    assert.equal(showroom.underglowColor, '#ff2a2a');
    assert.equal(showroom._underglowMesh.material.color.getHexString(), 'ff2a2a');
    assert.equal(showroom.renderCalls, 2);

    // Null / false / blank string turn off underglow and hide both nodes
    for (const offVal of [null, false, '', '   ']) {
      showroom.setUnderglow('#39ff14', false);
      assert.equal(showroom._underglowMesh.visible, true);
      showroom.setUnderglow(offVal, false);
      assert.equal(showroom.underglowColor, null);
      assert.equal(showroom._underglowMesh.visible, false);
      assert.equal(showroom._underglowLight.visible, false);
    }
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: setStance moves suspension/wheels and repositions active underglow', () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap, asmWheels } = buildMockVehicle({
      width: 1.6, height: 1.2, length: 3.8, withSixWheels: true, withAsmWheels: true,
    });
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, asmWheels, paint: [] };

    showroom.setUnderglow('#ff2a2a', false);
    const initialScaleX = showroom._underglowMesh.scale.x;
    const initialMeshY = showroom._underglowMesh.position.y;
    const initialLightY = showroom._underglowLight.position.y;

    // Apply wide wheel spacing + positive suspension lift + rake + camber
    showroom.setStance({
      suspension_all: 100, // each end stops at +60: no tilt left, 0.6 up
      suspension_front: 50,
      suspension_rear: -30,
      spacing_all: 12,
      camber_front: 5,
      wheel_size_all: 15,
      wheel_size_front: 15,
      width_all: 2,
    }, true);

    assert.ok(Math.abs(bodyWrap.position.y - 0.6) < 1e-6, 'suspension lift should stop at 0.6');
    assert.ok(Math.abs(bodyWrap.rotation.x) < 1e-6, 'two ends at the limit should sit level');
    assert.ok(showroom._underglowMesh.scale.x > initialScaleX, 'underglow width should expand with wider wheel spacing');
    assert.ok(showroom._underglowMesh.position.y !== initialMeshY || showroom._underglowLight.position.y !== initialLightY,
      'underglow vertical position should track updated vehicle bounds');
    assert.ok(Math.abs(showroom._underglowLight.position.y - showroom._underglowMesh.position.y - 0.235) < 1e-5,
      'point light should remain 0.235 units above underglow plane');
    assert.ok(showroom.stageCalls >= 1);
    assert.ok(showroom.renderCalls >= 1);

    // monster wheels: all-four and front words stack to +30 up front, +15 behind
    for (const w of asmWheels) assert.ok(Math.abs(w.node.scale.y - (w.front ? 1.66 : 1.33)) < 1e-6, 'monster wheel size should show');

    // When underglow is off, setStance must keep it hidden
    showroom.setUnderglow(null, false);
    showroom.setStance({ suspension_all: 5 }, true);
    assert.equal(showroom._underglowMesh.visible, false);
    assert.equal(showroom._underglowLight.visible, false);
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: extreme suspension stays distinct and never drops the body through the floor', () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    for (const [kind, opts] of [['six', { withSixWheels: true }], ['assembly', { withAsmWheels: true }]]) {
      const { car, bodyWrap, asmWheels } = buildMockVehicle(opts);
      for (const n of ['headlight_L', 'taillight_L', 'indicator_L']) bodyWrap.getObjectByName(n).position.y = 0.8; // body bottom 0.25, wheels stand on 0
      // a hidden reference piece far below must not count as the car's underside
      const hidden = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
      hidden.position.y = -3;
      hidden.visible = false;
      bodyWrap.add(hidden);
      showroom.root.add(car);
      showroom.vehicle = { root: car, bodyWrap, asmWheels, paint: [] };
      const bottom = () => {
        car.updateMatrixWorld(true);
        const box = new THREE.Box3();
        bodyWrap.traverseVisible(n => { if (n.isMesh) box.expandByObject(n, true); });
        return box;
      };
      const at = st => { showroom.setStance(st, false); return { y: bodyWrap.position.y, box: bottom() }; };
      const rest = at(null);

      let last = rest.y;
      for (const v of [11, 21, 30]) {
        const { y } = at({ suspension_all: v });
        assert.ok(y > last + 0.05, `${kind}: +${v} should stand visibly higher`);
        last = y;
      }
      assert.ok(at({ suspension_all: 30, suspension_front: 30, suspension_rear: 30 }).y > last + 0.1, `${kind}: stacked raise`);

      last = rest.y;
      for (const v of [-11, -20, -30]) {
        const { y, box } = at({ suspension_all: v });
        assert.ok(y < last - 0.02, `${kind}: ${v} should sit visibly lower`);
        assert.ok(box.min.y >= 0, `${kind}: ${v} put the body through the floor`);
        last = y;
      }
      for (const st of [
        { suspension_all: -30, suspension_front: -30, suspension_rear: -30 },
        { suspension_front: -30, suspension_rear: 30 },
        { suspension_front: 30, suspension_rear: -30 },
        { suspension_all: -30, wheel_size_all: -15, camber_all: -15 },
      ]) assert.ok(at(st).box.min.y >= -1e-6, `${kind}: ${JSON.stringify(st)} put the body through the floor`);

      // raised front lifts the -z end (the game's cars face -z)
      showroom.setStance({ suspension_front: 30, suspension_rear: -30 }, false);
      assert.ok(bodyWrap.rotation.x > 0.1, `${kind}: front/rear split should tilt the body`);

      // back to stock
      assert.ok(Math.abs(at({}).y) < 1e-9 && Math.abs(bodyWrap.rotation.x) < 1e-9, `${kind}: stock sits at rest`);
      showroom.root.remove(car);
    }
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: small wheels stay on their hubs and the body settles with them', async () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    // as the assets are: one file holding all four wheels, skinned (tyres) or plain (brakes)
    const HUBS = [[-0.8, 0.35, -1.4], [0.8, 0.35, -1.4], [-0.8, 0.35, 1.4], [0.8, 0.35, 1.4]];
    const box = (w, h, d, [x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const tyres = new THREE.Group();
    for (const hub of HUBS) {
      const geo = box(0.26, 0.7, 0.7, hub), n = geo.attributes.position.count;
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
      const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
      const bone = new THREE.Bone();
      tyres.add(mesh, bone);
      tyres.updateMatrixWorld(true);
      mesh.bind(new THREE.Skeleton([bone]));
    }
    const brakes = new THREE.Group();
    for (const [x, y, z] of HUBS) brakes.add(new THREE.Mesh(box(0.08, 0.2, 0.2, [x * 0.95, y, z + 0.1]), new THREE.MeshStandardMaterial()));
    const body = new THREE.Group();
    body.add(new THREE.Mesh(box(1.5, 0.8, 4.4, [0, 0.65, 0]), new THREE.MeshStandardMaterial()));   // underside at 0.25, floor at 0

    const files = { body, tyres, brakes };
    for (const m of ['setSirens', 'clear', 'dress', 'filter', 'frame', 'findSirens', 'tick']) showroom[m] = () => {};
    showroom.open = async src => files[src];
    await showroom.loadAssembly({ files: [{ src: 'body', role: 'body' }, { src: 'tyres', role: 'wheel' }, { src: 'brakes', role: 'wheel' }] });

    const { asmWheels, bodyWrap, root } = showroom.vehicle;
    assert.equal(asmWheels.length, 4, 'one pivot a wheel');
    for (const w of asmWheels) {
      assert.equal(w.node.children.length, 2, 'tyre and brake go together');
      assert.equal(w.front, w.z < 0, 'the cars face -z');
    }
    const bounds = o => { root.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o, true); };
    let last = 0;
    for (const size of [-5, -15, -30]) {
      showroom.setStance({ wheel_size_all: size / 2, wheel_size_front: size / 2, wheel_size_rear: size / 2 }, false);
      for (const w of asmWheels) {
        const c = bounds(w.node).getCenter(new THREE.Vector3());
        assert.ok(Math.abs(c.x - w.x) < 0.02 && Math.abs(c.z - w.z) < 0.05, `${size}: a wheel left its arch`);
        assert.ok(Math.abs(bounds(w.node).min.y) < 1e-6, `${size}: a wheel left the floor`);
        assert.ok(bounds(w.node).max.y > w.y, `${size}: the tyre no longer reaches its hub`);
      }
      assert.ok(bodyWrap.position.y < last, `${size}: the body should come down with the wheels`);
      last = bodyWrap.position.y;
    }
    // smallest wheels and lowest suspension: still a step to see, still clear of the floor
    showroom.setStance({ wheel_size_all: -15, wheel_size_front: -15, wheel_size_rear: -15, suspension_all: -30, suspension_front: -30, suspension_rear: -30 }, false);
    assert.ok(bodyWrap.position.y < last - 0.02, 'lowering should still show on the smallest wheels');
    assert.ok(bounds(bodyWrap).min.y > 0, 'the body went through the floor');
    // small fronts only: the nose comes down, the tail stays
    showroom.setStance({ wheel_size_front: -15 }, false);
    assert.ok(bodyWrap.rotation.x < -0.01, 'small front wheels should drop the nose');
    showroom.setStance(null, false);
    assert.ok(Math.abs(bodyWrap.position.y) < 1e-9, 'stock sits at rest');
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: wheels from another car take the place and size of the car\'s own', async () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    // two meshes a hub, numbered as the files number them: a car and its donor don't share the numbers
    const wheels = (hubs, w, d, y, x, z, [tyre, rim]) => {
      const g = new THREE.Group();
      for (const hub of hubs) {
        const side = hub[0] === 'l' ? -1 : 1, end = hub[1] === 'f' ? -1 : hub[1] === 'r' ? 1 : 0;
        for (const [geom, k] of [[tyre, 1], [rim, 0.5]]) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w * k, d * k, d * k).translate(side * x, y, end * z), new THREE.MeshStandardMaterial());
          m.name = `0c9009@wheel_${hub}${geom}_0`;
          g.add(m);
        }
      }
      return g;
    };
    const body = new THREE.Group();
    body.add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.8, 4.4).translate(0, 0.65, 0), new THREE.MeshStandardMaterial()));
    const corners = ['lf', 'rf', 'lr', 'rr'];
    // a truck's: twice as big, four times as wide, further apart, and with a middle axle
    const files = { body, own: wheels(corners, 0.2, 0.6, 0.35, 0.8, 1.4, ['geom01', 'geom02']), truck: wheels([...corners, 'lm1', 'rm1'], 0.8, 1.2, 0.6, 1.3, 9, ['geom00', 'geom03']) };
    for (const m of ['setSirens', 'clear', 'dress', 'filter', 'frame', 'findSirens', 'tick']) showroom[m] = () => {};
    showroom.open = async src => files[src];
    await showroom.loadAssembly({ files: [{ src: 'body', role: 'body' }, { src: 'own', role: 'wheel', ref: true }, { src: 'truck', role: 'wheel', foreign: true }] });

    const { asmWheels, root } = showroom.vehicle;
    assert.equal(asmWheels.length, 4, 'the middle axle has no hub on this car');
    root.updateMatrixWorld(true);
    for (const w of asmWheels) {
      const size = new THREE.Box3().setFromObject(w.node, true).getSize(new THREE.Vector3());
      assert.ok(Math.abs(Math.abs(w.x) - 0.8) < 1e-6 && Math.abs(Math.abs(w.z) - 1.4) < 1e-6 && Math.abs(w.y - 0.35) < 1e-6, 'on the car\'s hub');
      assert.ok(Math.abs(size.x - 0.2) < 1e-6 && Math.abs(size.y - 0.6) < 1e-6, 'the size of the wheel it replaces');
    }
    let shown = 0;
    root.traverseVisible(n => { if (n.isMesh && /@wheel_/.test(n.name)) shown++; });
    assert.equal(shown, 8, 'tyre and rim on each of the four hubs');
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: the sliders move the wheels of a whole-car High file', async () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    // one file for body, wheels and brakes; names as GLTFLoader gives the export's '<hash>@wheel_lf/geomNN_...'
    const mesh = (name, w, h, d, [x, y, z]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), new THREE.MeshStandardMaterial());
      m.name = name;
      return m;
    };
    const whole = new THREE.Group();
    whole.add(mesh('bodygeom00_323f40', 1.5, 0.8, 4.4, [0, 0.65, 0]));
    for (const [end, x, z] of [['lf', -0.8, -1.4], ['rf', 0.8, -1.4], ['lr', -0.8, 1.4], ['rr', 0.8, 1.4]]) {
      whole.add(mesh(`4b0c9009@wheel_${end}geom00_0`, 0.26, 0.7, 0.7, [x, 0.35, z]));
      // a mesh of two materials comes as a named group
      const brake = new THREE.Group();
      brake.name = `b08e347b@wheel_${end}geom00_103e0`;
      brake.add(mesh(`${brake.name}_1`, 0.08, 0.2, 0.2, [x * 0.95, 0.35, z + 0.1]), mesh(`${brake.name}_2`, 0.06, 0.15, 0.15, [x * 0.95, 0.35, z]));
      whole.add(brake);
    }
    for (const m of ['setSirens', 'clear', 'dress', 'filter', 'frame', 'findSirens', 'tick']) showroom[m] = () => {};
    showroom.open = async () => whole;
    await showroom.loadAssembly({ files: [{ src: 'whole', role: 'body' }] });

    const { asmWheels, bodyWrap, root } = showroom.vehicle;
    assert.equal(asmWheels.length, 4, 'one pivot a wheel');
    for (const w of asmWheels) assert.equal(w.node.children.length, 3, 'tyre and brake go together');
    const bounds = o => { root.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o, true); };
    const body = bounds(bodyWrap).clone();
    assert.ok(body.min.y > 0.2, 'no wheel is left in the body');
    const stock = asmWheels.map(w => bounds(w.node).clone());
    showroom.setStance({ wheel_size_all: 10, spacing_all: 10, width_all: 5, camber_all: 5 }, false);
    asmWheels.forEach((w, i) => {
      const now = bounds(w.node), was = stock[i];
      assert.ok(now.max.y - now.min.y > (was.max.y - was.min.y) * 1.1, 'bigger wheel');
      assert.ok(Math.abs(now.getCenter(new THREE.Vector3()).x) > Math.abs(w.x) + 0.1, 'wider spacing');
      assert.ok(now.max.x - now.min.x > (was.max.x - was.min.x) * 1.2, 'wider wheel');
      assert.notEqual(w.node.rotation.z, 0, 'camber');
    });
    assert.ok(bounds(bodyWrap).equals(body), 'the body itself stays put');
    showroom.setStance({ suspension_all: -20 }, false);
    assert.ok(bodyWrap.position.y < 0, 'lowering moves the body');
    asmWheels.forEach((w, i) => assert.ok(Math.abs(bounds(w.node).min.y - stock[i].min.y) < 1e-6, 'and not the wheels'));
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: monster wheel widths show at their true width on both model kinds', () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap, asmWheels } = buildMockVehicle({ withSixWheels: true, withAsmWheels: true });
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, asmWheels, paint: [] };
    const sixWheels = car.getObjectByName('six_wheels').children;
    const wheels = [...sixWheels, ...asmWheels.map(w => w.node)];

    // +30 is the all-four and per-axle sliders both at their +15 maximum
    for (const [stance, width] of [
      [{ width_all: 6 }, 1.33],
      [{ width_all: 10 }, 1.55],
      [{ width_all: 15 }, 1.825],
      [{ width_all: 15, width_front: 15, width_rear: 15 }, 2.65],
    ]) {
      showroom.setStance(stance, false);
      for (const w of wheels) assert.ok(Math.abs(w.scale.x - width) < 1e-6, `${JSON.stringify(stance)} should be ${width}x wide, got ${w.scale.x}`);
    }
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: stacked negative wheel size and width stay distinct on both model kinds', () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap, asmWheels } = buildMockVehicle({ withSixWheels: true, withAsmWheels: true });
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, asmWheels, paint: [] };
    const sixWheels = car.getObjectByName('six_wheels').children;
    const wheels = [...sixWheels, ...asmWheels.map(w => w.node)];

    // each size slider bottoms out at -15 and each width slider at -3; all-four stacks on the axle
    for (const [key, min, scaleOf] of [
      ['wheel_size', -15, w => w.scale.y],
      ['width', -3, w => w.scale.x / w.scale.y],
    ]) {
      let last = wheels.map(() => Infinity);
      for (let v = 0; v >= 2 * min; v--) {
        const all = Math.max(v, min);
        showroom.setStance({ [`${key}_all`]: all, [`${key}_front`]: v - all, [`${key}_rear`]: v - all }, false);
        wheels.forEach((w, i) => {
          const now = scaleOf(w);
          assert.ok(now > 0.3, `${key} ${v}: wheel vanished or turned inside out (${now})`);
          assert.ok(now < last[i] - 0.01, `${key} ${v}: should be visibly smaller than ${v + 1}`);
          last[i] = now;
        });
      }
    }
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: brake lights, hazard flashers, and headlight fallbacks stay consistent', () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap, headMat, tailMat, turnMat } = buildMockVehicle();
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, paint: [] };

    // Brakes on -> bright crimson taillight emissive
    showroom.setBrakes(true, false);
    assert.equal(showroom.brakesOn, true);
    assert.equal(tailMat.emissive.getHex(), 0xff0d0d);
    assert.equal(tailMat.emissiveIntensity, 4.5);

    // Headlights on, then brakes off -> taillights fall back to headlight red (0xff1e1e, 2.4)
    showroom.setHeadlights(true, false);
    showroom.setBrakes(false, false);
    assert.equal(tailMat.emissive.getHex(), 0xff1e1e);
    assert.equal(tailMat.emissiveIntensity, 2.4);
    assert.equal(headMat.emissive.getHex(), 0xfff6e5);

    // Hazard flash phase lit -> amber on indicator/headlight/taillight
    showroom.setHazards(true);
    showroom._applyHazardPhase(true);
    assert.equal(turnMat.emissive.getHex(), 0xff8c00);
    assert.equal(turnMat.emissiveIntensity, 3.6);

    // Hazard off while headlights are still on -> headlights/taillights restored
    showroom.setHazards(false);
    assert.equal(showroom.hazardsOn, false);
    assert.equal(headMat.emissive.getHex(), 0xfff6e5);
    assert.equal(tailMat.emissive.getHex(), 0xff1e1e);

    // Headlights off + hazard off -> original emissives restored
    showroom.setHeadlights(false, false);
    showroom._applyHazardPhase(false);
    assert.equal(turnMat.emissive.getHex(), 0x000000);
    assert.equal(turnMat.emissiveIntensity, 0.1);
    assert.equal(tailMat.emissive.getHex(), 0x110000);
    assert.equal(tailMat.emissiveIntensity, 0.3);
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: dispose() releases underglow GPU resources and detaches scene nodes', () => {
  const { showroom, disposalLog, docListeners, cancelledRafs, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap } = buildMockVehicle();
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, paint: [] };
    showroom.raf = 42;
    showroom.setUnderglow('#00e5ff', false);

    // Spy on GPU resource disposal methods
    let geomDisposed = 0;
    let mapDisposed = 0;
    let matDisposed = 0;
    let lightDisposed = 0;

    const mesh = showroom._underglowMesh;
    const light = showroom._underglowLight;
    const origGeomDispose = mesh.geometry.dispose.bind(mesh.geometry);
    mesh.geometry.dispose = () => { geomDisposed++; origGeomDispose(); };
    const origMapDispose = mesh.material.map.dispose.bind(mesh.material.map);
    mesh.material.map.dispose = () => { mapDisposed++; origMapDispose(); };
    const origMatDispose = mesh.material.dispose.bind(mesh.material);
    mesh.material.dispose = () => { matDisposed++; origMatDispose(); };
    const origLightDispose = light.dispose.bind(light);
    light.dispose = () => { lightDisposed++; origLightDispose(); };

    // Add a floor child to ensure floor disposal runs too
    let floorGeomDisposed = 0;
    let floorMatDisposed = 0;
    const floorChild = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    floorChild.geometry.dispose = () => { floorGeomDisposed++; };
    floorChild.material.dispose = () => { floorMatDisposed++; };
    showroom.floor.add(floorChild);

    assert.equal(showroom.scene.children.includes(mesh), true);
    assert.equal(showroom.scene.children.includes(light), true);

    showroom.dispose();

    assert.equal(showroom._underglowMesh, null);
    assert.equal(showroom._underglowLight, null);
    assert.equal(showroom.underglowColor, null);
    assert.equal(showroom.brakesOn, false);
    assert.equal(showroom.hazardsOn, false);
    assert.equal(showroom.scene.children.includes(mesh), false, 'underglow mesh removed from scene');
    assert.equal(showroom.scene.children.includes(light), false, 'underglow light removed from scene');
    assert.equal(geomDisposed, 1, 'underglow PlaneGeometry disposed');
    assert.equal(mapDisposed, 1, 'underglow CanvasTexture map disposed');
    assert.equal(matDisposed, 1, 'underglow MeshBasicMaterial disposed');
    assert.equal(lightDisposed, 1, 'underglow PointLight disposed');
    assert.equal(floorGeomDisposed, 1);
    assert.equal(floorMatDisposed, 1);
    assert.equal(disposalLog.shadowTex, 1);
    assert.equal(disposalLog.fadeTex, 1);
    assert.equal(disposalLog.controls, 1);
    assert.equal(disposalLog.envMap, 1);
    assert.equal(disposalLog.renderer, 1);
    assert.equal(disposalLog.lostListenerRemoved, 1);
    assert.equal(disposalLog.canvasRemoved, 1);
    assert.ok(cancelledRafs.includes(42), 'active RAF cancelled on dispose');
    assert.equal(docListeners.get('visibilitychange')?.has(showroom.vis), false, 'visibilitychange listener removed');
  } finally {
    restore();
  }
});

test('viewer3d.js Showroom: the ride height readout tells moderate from extreme lowering on a low car', () => {
  const { showroom, restore } = createHeadlessShowroom();
  try {
    const { car, bodyWrap, asmWheels } = buildMockVehicle({ withAsmWheels: true });
    showroom.root.add(car);
    showroom.vehicle = { root: car, bodyWrap, asmWheels, paint: [] };
    const read = () => showroom._rideRows.map(r => [r.text.textContent, r.fill.style.width]);

    showroom.setStance(null, false);
    assert.equal(showroom._rideEl, undefined, 'no readout on a stock car');

    showroom.setStance({ suspension_all: -20 }, false);
    assert.deepEqual(read().map(r => r[0]), ['Lowered 20 of 60', 'Lowered 20 of 60']);
    const moderate = parseFloat(read()[0][1]);

    showroom.setStance({ suspension_all: -30, suspension_front: -30, suspension_rear: 40 }, false);
    assert.deepEqual(read().map(r => r[0]), ['Lowered 60 of 60', 'Raised 10 of 60']);
    assert.ok(parseFloat(read()[0][1]) > moderate * 2, 'extreme lowering fills far more of the bar');

    showroom.setStance(null, false);
    assert.equal(showroom._rideEl.hidden, true, 'back to stock hides it');
    showroom.setStance({ suspension_front: -10 }, false);
    assert.deepEqual(read().map(r => r[0]), ['Lowered 10 of 60', 'Stock']);
    showroom.clear();
    assert.equal(showroom._rideEl.hidden, true, 'the next car starts without it');
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// Mod Lab tuning sliders: what is chosen is what reads back
// ---------------------------------------------------------------------------

test('app.js: every front/rear pair of every Mod Lab slider writes only real levels and reads back', () => {
  const { api } = bootAppHarness();
  const { GA_TUNE_SLIDERS, gaTuneBuildWords, gaTuneFitPair, gaTuneRead } = api;
  const families = Object.entries(GA_TUNE_SLIDERS);
  assert.ok(families.length, 'there are sliders to check');

  for (const [fam, def] of families) {
    const gap = def.gap || 2 * def.cap;
    const wrong = [];
    for (let f = def.min; f <= def.max; f++) {
      for (let r = def.min; r <= def.max; r++) {
        const words = gaTuneBuildWords(fam, f, r);
        const got = gaTuneRead(words, fam);
        // Pairs within reach are exact; wider ones are narrowed to the gap with one axle kept as chosen.
        const ok = Math.abs(f - r) <= gap
          ? got.F === f && got.R === r
          : Math.abs(got.F - got.R) === gap && (got.F === f || got.R === r);
        if (!ok) wrong.push(`front ${f} / rear ${r} reads ${got.F} / ${got.R}`);
        for (const w of words) {
          const one = gaTuneRead([w], fam);
          // A rim word for one axle counts up from stock 7; every other word is its own level.
          const axleRim = fam === 'rim' && one.F !== one.R;
          const level = axleRim ? Math.abs(one.F - one.R) : Math.max(Math.abs(one.F), Math.abs(one.R));
          if (level > (axleRim ? def.gap : def.cap)) wrong.push(`front ${f} / rear ${r} writes a level ${level} word`);
        }
        for (const moved of ['front', 'rear']) {
          const fit = gaTuneFitPair(fam, f, r, moved);
          if (moved === 'front' ? fit.R !== r : fit.F !== f) wrong.push(`moving ${moved} changed the other axle at ${f} / ${r}`);
        }
      }
    }
    assert.equal(wrong.length, 0, `${fam}: ${wrong.length} problems, e.g. ${wrong.slice(0, 5).join('; ')}`);
  }
});

test('app.js: moving a Mod Lab slider keeps the car\'s other tuning, paint, parts and staged edits', () => {
  // Saved front / rear of every slider, and two further picks to move it to.
  const SAVED = { height: [20, -5], rim: [20, 24], wheel: [10, -4], width: [6, 2], spacing: [12, -8], camber: [-6, 3] };
  const PICKS = { height: [40, 15], rim: [12, 16], wheel: [22, 5], width: [11, -2], spacing: [35, 9], camber: [8, -12] };
  // Underglow, paint, turbo, bulletproof glass and tires, widebody, window tint
  const PARTS = ['52b492a1', 'bbbbbbbb', 'd543d54b', 'b8f23806', '814a5969', 'dd804ee6', '17fe6b4c'];
  const NITROUS = '0e238755', TINT = '17fe6b4c';

  const { api, dispatchDoc, FakeElement } = bootAppHarness();
  const { GA_TUNE_SLIDERS, gaTuneBuildWords, gaTuneRead, gaDraft, gaMergeEnsure, gaNormHex } = api;
  const families = Object.keys(GA_TUNE_SLIDERS);
  assert.deepEqual(Object.keys(SAVED).sort(), [...families].sort(), 'every slider has a saved value here');

  for (const fam of families) {
    assert.deepEqual(gaTuneRead(PARTS, fam), gaTuneRead([], fam), `a part word here is also a ${fam} slider word`);
  }

  const savedOf = fam => gaTuneBuildWords(fam, ...SAVED[fam]);
  const record = [...PARTS, ...families.flatMap(savedOf)].map(w => '0x' + w);
  assert.equal(new Set(record).size, record.length, 'no saved word belongs to two sliders or parts');

  for (const fam of families) {
    assert.deepEqual({ ...gaTuneRead(record, fam) }, { F: SAVED[fam][0], R: SAVED[fam][1] }, `${fam}: the saved car reads as set up`);
  }

  let run = 0;
  for (const fam of families) {
    for (const event of ['change', 'input']) {
      for (const axle of ['both', 'front', 'rear']) {
        const { file, key1, key2 } = seedGarageFixture(api, { file: `SARC${++run}` });
        api.S.garage[file].vehicles[0].recordWords = [...record];
        // Edits already staged on this car and on the other one
        Object.assign(gaMergeEnsure(file, key1), { plate: 'XENO', addWords: ['0x' + NITROUS], dropWords: ['0x' + TINT] });
        gaMergeEnsure(file, key2).addWords = ['0x15ceb2aa'];
        const otherCar = JSON.stringify(gaDraft(file).merges[key2]);

        let [F, R] = SAVED[fam];
        const [a, b] = PICKS[fam];
        const def = GA_TUNE_SLIDERS[fam];
        // Move twice (the second replaces staged words), go to stock, then return to the saved value
        const back = axle === 'rear' ? R : F;
        for (const value of [a, b, def.def, back]) {
          const el = new FakeElement('input');
          el.setAttribute('data-ga-tune', fam);
          el.setAttribute('data-axle', axle);
          el.value = String(value);
          dispatchDoc(event, el);

          const fit = api.gaTuneFitPair(fam, axle === 'rear' ? F : value, axle === 'front' ? R : value, axle);
          ({ F, R } = fit);
          const where = `${fam} ${axle} to ${value} (${event})`;
          const m = gaDraft(file).merges[key1];
          const added = m.addWords.map(gaNormHex);
          const dropped = new Set(m.dropWords.map(gaNormHex));
          const now = [...record.map(gaNormHex).filter(w => !dropped.has(w)), ...added];

          const others = [...PARTS.filter(w => w !== TINT), NITROUS, ...families.filter(x => x !== fam).flatMap(savedOf)];
          const want = [...others, ...gaTuneBuildWords(fam, F, R)];
          assert.deepEqual([...now].sort(), want.sort(), `${where}: wrong words on the car`);
          assert.equal(m.plate, 'XENO', `${where}: staged plate lost`);
          assert.equal(JSON.stringify(gaDraft(file).merges[key2]), otherCar, `${where}: other car changed`);
        }
      }
    }
  }
});

test('app.js: the Ride Height slider says when it takes the Lift Piece upgrade off', () => {
  const LIFT = '0x5c912476';
  const FULL = ['c098317d', '51f996f6', '4e3e1521', 'fc452fa8', '5c912476', '36e8dc99', '2ef83c29', '30f7ca29'].map(w => '0x' + w);
  const cases = [
    { record: [LIFT], moves: [30], want: /replaced your Lift Piece/ },
    { record: FULL, moves: [30], want: /Full Off-Road Lift Kit/ },
    { record: [], moves: [30], want: null },
    { record: [], moves: [20, 30], want: null }, // the slider's own +20 is not a kit the user picked
  ];
  let run = 0;
  for (const event of ['input', 'change']) {
    for (const { record, moves, want } of cases) {
      const { api, dispatchDoc, FakeElement, mainEl, toastEl } = bootAppHarness();
      const note = new FakeElement('div');
      mainEl._queryMap.set('[data-ga-lift-note]', note);
      const { file } = seedGarageFixture(api, { file: `SARL${++run}` });
      api.S.garage[file].vehicles[0].recordWords = [...record];
      for (const value of moves) {
        const el = new FakeElement('input');
        el.setAttribute('data-ga-tune', 'height');
        el.setAttribute('data-axle', 'both');
        el.value = String(value);
        dispatchDoc(event, el);
        if (value === 20) assert.match(note.textContent, /Lift Piece \(\+1 Step\) is on/);
      }
      assert.match(note.textContent, /^Shares a setting with Lift Piece/);
      const said = toastEl.innerHTML;
      if (want) assert.match(said, want);
      else assert.doesNotMatch(said, /Ride Height replaced/);
    }
  }
});

test('app.js: a one-click setup says when its Ride Height replaces the Lift Piece', () => {
  const LIFT = '0x5c912476';
  const cases = [
    { combo: 'lifted54', record: [], want: /replaced the Lift Kit’s Lift Piece/ },
    { combo: 'mudlift', record: [], want: /replaced the Lift Kit’s Lift Piece/ },
    { combo: 'squat', record: [], want: /replaced the Lift Kit’s Lift Piece/ },
    { combo: 'drag', record: [LIFT], want: /replaced your Lift Piece/ },
    { combo: 'drag', record: [], want: null },
    { combo: 'bp5', record: [LIFT], want: null }, // leaves the piece on
  ];
  let run = 0;
  for (const { combo, record, want } of cases) {
    const { api, dispatchDoc, FakeElement, toastEl } = bootAppHarness();
    const { file, key1 } = seedGarageFixture(api, { file: `SARO${++run}` });
    const v = api.S.garage[file].vehicles[0];
    v.recordWords = [...record];
    const el = new FakeElement('button');
    el.dataset.act = 'ga-tune-combo';
    el.dataset.combo = combo;
    dispatchDoc('click', el);
    const said = toastEl.innerHTML;
    assert.match(said, /Staged/, `${combo}: the setup ran`);
    if (!want) { assert.doesNotMatch(said, /Lift Piece/, combo); continue; }
    assert.match(said, want, combo);
    const m = api.gaDraft(file).merges[key1];
    const onCar = (record.length && !m.dropWords.map(api.gaNormHex).includes('5c912476')) || m.addWords.map(api.gaNormHex).includes('5c912476');
    assert.equal(onCar, false, `${combo}: the message matches the car`);
  }
});

test('app.js: the 3D preview stance includes Mod Lab slider changes on top of the save and garage sliders', () => {
  const { api, dispatchDoc, FakeElement } = bootAppHarness();
  const { geCurrentStance, gaTuneBuildWords, gaDraft } = api;
  const { file, key1 } = seedGarageFixture(api, { file: 'SARP1' });
  const v = api.S.garage[file].vehicles[0];
  const car = { id: `v:${key1}`, kind: 'car', v };
  // saved: lowered 10, wheels poked 5
  v.recordWords = [...gaTuneBuildWords('height', -10, -10), ...gaTuneBuildWords('spacing', 5, 5)].map(w => '0x' + w);
  v.stance = { suspension_all: -10, spacing_all: 5 };
  const slide = (fam, axle, value) => {
    const el = new FakeElement('input');
    el.setAttribute('data-ga-tune', fam);
    el.setAttribute('data-axle', axle);
    el.value = String(value);
    dispatchDoc('input', el);
  };
  const now = () => ({ ...geCurrentStance(file, car) });
  assert.deepEqual(now(), { suspension_all: -10, spacing_all: 5 });

  slide('height', 'both', 50);
  assert.deepEqual(now(), { spacing_all: 5, suspension_all: 30, suspension_front: 20, suspension_rear: 20 });

  slide('height', 'both', 0);
  assert.deepEqual(now(), { spacing_all: 5 }, 'a dropped saved word is gone');

  slide('height', 'front', -15);
  assert.deepEqual(now(), { spacing_all: 5, suspension_front: -15 });

  // a garage slider change on another axis stays alongside the Mod Lab one
  gaDraft(file).stance[key1] = { camber_all: 4 };
  assert.deepEqual(now(), { spacing_all: 5, camber_all: 4, suspension_front: -15 });
});

test('app.js: applying a saved build sends its stance to the 3D preview right away', () => {
  const { api, dispatchDoc, FakeElement, win } = bootAppHarness();
  const { file, key1 } = seedGarageFixture(api, { file: 'SARB1' });
  win.localStorage.getItem = () => JSON.stringify([
    { id: 'low', name: 'Low', stance: { suspension_all: -20 } },
    { id: 'stock', name: 'Stock', stance: { suspension_all: 0 } },
  ]);
  const sent = [];
  api.GE.viewer = { setStance: st => sent.push(st && { ...st }), dispose() {} };
  const apply = id => {
    const el = new FakeElement('button');
    el.dataset.act = 'ge-bp-apply';
    el.dataset.bpid = id;
    dispatchDoc('click', el);
  };

  apply('low');
  assert.equal(api.gaDraft(file).stance[key1].suspension_all, -20);
  assert.deepEqual(sent[0], { suspension_all: -20 });

  sent.length = 0;
  apply('stock');
  assert.equal(sent[0], null, 'a preset back to stock resets the car');
});

test('app.js: garage stance sliders take over Mod Lab height changes on their own axis', () => {
  const { api, dispatchDoc, FakeElement } = bootAppHarness();
  const { geCurrentStance, gaDraft } = api;
  const { file, key1 } = seedGarageFixture(api, { file: 'SARS1' });
  const v = api.S.garage[file].vehicles[0];
  const car = { id: `v:${key1}`, kind: 'car', v };
  v.recordWords = [];
  v.stance = {};
  const slide = (attrs, value) => {
    const el = new FakeElement('input');
    for (const [k, x] of Object.entries(attrs)) el.setAttribute(k, x);
    el.value = String(value);
    dispatchDoc('input', el);
  };
  const garage = (axis, value) => {
    const el = new FakeElement('input');
    el.dataset.geStance = axis;
    el.value = String(value);
    dispatchDoc('input', el);
  };
  slide({ 'data-ga-tune': 'height', 'data-axle': 'both' }, 50);
  assert.deepEqual({ ...geCurrentStance(file, car) }, { suspension_all: 30, suspension_front: 20, suspension_rear: 20 });

  garage('suspension_front', -5);
  assert.deepEqual({ ...geCurrentStance(file, car) }, { suspension_all: 30, suspension_front: -5, suspension_rear: 20 });

  for (const axis of ['suspension_all', 'suspension_front', 'suspension_rear']) garage(axis, 0);
  assert.equal(geCurrentStance(file, car), null);
  assert.equal(gaDraft(file).merges[key1], undefined, 'nothing left staged');
});

test('app.js: applying a saved build keeps Mod Lab changes on the settings the build does not set', () => {
  const { api, dispatchDoc, FakeElement, win } = bootAppHarness();
  const { geCurrentStance, gaDraft } = api;
  const { file, key1 } = seedGarageFixture(api, { file: 'SARB2' });
  const v = api.S.garage[file].vehicles[0];
  const car = { id: `v:${key1}`, kind: 'car', v };
  v.recordWords = [];
  v.stance = {};
  win.localStorage.getItem = () => JSON.stringify([
    { id: 'poke', name: 'Poke', stance: { spacing_all: 3 } },
    { id: 'parts', name: 'Parts only', stance: {} },
  ]);
  // an older garage value, then a newer Mod Lab one on top
  gaDraft(file).stance[key1] = { suspension_front: 5 };
  const lab = new FakeElement('input');
  lab.setAttribute('data-ga-tune', 'height');
  lab.setAttribute('data-axle', 'front');
  lab.value = '20';
  dispatchDoc('input', lab);
  const before = { ...geCurrentStance(file, car) };
  assert.equal(before.suspension_front, 20);
  const apply = id => {
    const el = new FakeElement('button');
    el.dataset.act = 'ge-bp-apply';
    el.dataset.bpid = id;
    dispatchDoc('click', el);
  };

  apply('parts');
  assert.deepEqual({ ...geCurrentStance(file, car) }, before);
  apply('poke');
  assert.deepEqual({ ...geCurrentStance(file, car) }, { ...before, spacing_all: 3 });
});

/** A car with the Mod Lab panel drawn, to compare its sliders with the garage stance. */
function bootStanceHarness({ words = [], stance = {} } = {}) {
  const h = bootAppHarness();
  const { api, mainEl, dispatchDoc, FakeElement } = h;
  const fixture = seedGarageFixture(api, { file: 'SARM1' });
  const { file } = fixture;
  const v = api.S.garage[file].vehicles[0];
  v.recordWords = [...words];
  v.stance = { ...stance };
  api.S.state.localEdit = true;
  api.S.ga.sub = 'merge';
  api.S.ga.tuneLinked = false;
  const send = (type, attrs, value, dataset = {}) => {
    const el = new FakeElement(type === 'click' ? 'button' : 'input');
    for (const [k, x] of Object.entries(attrs)) el.setAttribute(k, x);
    Object.assign(el.dataset, dataset);
    el.value = String(value);
    dispatchDoc(type, el);
  };
  const lab = (fam, axle, value) => send('input', { 'data-ga-tune': fam, 'data-axle': axle }, value);
  const garage = (axis, value) => send('input', {}, value, { geStance: axis });
  const press = dataset => send('click', {}, '', dataset);
  // the Mod Lab slider positions, from the panel as it is drawn
  const sliders = fam => {
    // redraw without staging anything
    press({ act: 'ga-tune-link-toggle' });
    press({ act: 'ga-tune-link-toggle' });
    const at = axle => Number(mainEl.innerHTML.match(new RegExp(`value="(-?\\d+)" data-ga-tune="${fam}" data-axle="${axle}"`))[1]);
    return [at('front'), at('rear')];
  };
  const car = () => ({ ...api.geCurrentStance(file, { kind: 'car', v }) });
  return { ...h, ...fixture, v, lab, garage, press, sliders, car };
}

// the game's string hash, as garage.py's J()
function joaat(text) {
  let h = 0;
  for (const c of Buffer.from(text.toLowerCase())) {
    h = (h + c) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  return ((h + (h << 15)) >>> 0).toString(16).padStart(8, '0');
}

const savedHeight = n => {
  const { api } = bootAppHarness();
  return api.gaTuneBuildWords('height', n, n).map(w => '0x' + w);
};

test('app.js: Mod Lab sliders read garage stance changes, in either editing order', () => {
  const { sliders, garage, lab, car } = bootStanceHarness();
  garage('suspension_front', 5);
  assert.deepEqual(sliders('height'), [5, 0]);
  lab('height', 'rear', 12);
  assert.deepEqual(sliders('height'), [5, 12]);
  garage('suspension_all', -3);
  // the rear +12 is a whole-car +5 and a rear +7, so the garage's all-four slider replaces the +5
  assert.deepEqual(sliders('height'), [-3, 4]);
  garage('wheel_size_rear', 4);
  assert.deepEqual(sliders('wheel'), [0, 4]);
  assert.deepEqual(car(), { suspension_all: -3, suspension_rear: 7, wheel_size_rear: 4 });
});

test('app.js: zeroing a Mod Lab slider also takes garage changes off that setting', () => {
  for (const saved of [0, 10]) {
    const { api, file, key1, sliders, garage, lab, car, press } = bootStanceHarness(
      saved ? { words: savedHeight(saved), stance: { suspension_all: saved } } : {});
    garage('suspension_front', 5);
    garage('camber_all', 2);
    lab('height', 'front', 0);
    lab('height', 'rear', 0);
    assert.deepEqual(sliders('height'), [0, 0]);
    assert.deepEqual(car(), { camber_all: 2 }, `saved ${saved}: only the other setting is left`);
    assert.deepEqual({ ...api.gaDraft(file).stance[key1] }, { camber_all: 2 });

    // the Reset button does the same, also after the garage lowered the setting to 0
    garage('suspension_all', 0);
    garage('suspension_rear', -7);
    press({ act: 'ga-tune-reset-fam', fam: 'height' });
    assert.deepEqual(car(), { camber_all: 2 }, `saved ${saved}: reset`);

    // back to the saved height: nothing left staged for it
    garage('suspension_all', 4);
    lab('height', 'front', saved);
    lab('height', 'rear', saved);
    assert.deepEqual(sliders('height'), [saved, saved]);
    assert.equal(car().suspension_all, saved || undefined);
    assert.equal(api.gaDraft(file).merges[key1], undefined);
  }
});

test('app.js: garage changes moved into Mod Lab are the engine’s own statmod words', () => {
  for (const { sent } of ENGINE_STANCE) {
    for (const value of [sent.min, sent.max]) {
      const { api, file, key1, garage, press, car } = bootStanceHarness();
      garage(sent.key, value);
      // a kit on another setting of the same kind leaves this one alone; Stock takes it off
      press({ act: 'ga-tune-kit', kit: 'lift' });
      assert.equal(car()[sent.key], sent.key === 'suspension_all' ? 20 : value);
      press({ act: 'ga-tune-combo', combo: 'stock' });
      assert.deepEqual(car(), {}, `${sent.key} ${value}`);
      assert.equal(api.gaDraft(file).merges[key1], undefined, `${sent.key} ${value}: nothing left staged`);
    }
  }
  // moving one axle keeps the other setting as the word the engine would write
  const { api, file, key1, garage, lab } = bootStanceHarness();
  garage('suspension_front', 5);
  lab('height', 'rear', 12);
  const real = new Set(ENGINE_STANCE.flatMap(({ sent, prefix, neg, pos }) => {
    const out = [];
    for (let n = 1; n <= 30; n++) out.push(`${prefix}${neg}_${String(n).padStart(2, '0')}`, `${prefix}${pos}_${String(n).padStart(2, '0')}`);
    return out;
  }).map(joaat));
  const added = api.gaDraft(file).merges[key1].addWords.map(api.gaNormHex);
  assert.ok(added.length && added.every(w => real.has(w)), `not statmod words: ${added}`);
});

test('app.js: Mod Lab kits and Stock agree with the garage stance', () => {
  const { sliders, garage, press, car } = bootStanceHarness({ words: savedHeight(10), stance: { suspension_all: 10 } });
  // the Lift Piece is Ride Height +20 on top of the saved +10: the last one is what the car has
  press({ act: 'ga-tune-kit', kit: 'lift' });
  assert.equal(car().suspension_all, 20);
  assert.deepEqual(sliders('height'), [20, 20]);
  garage('suspension_all', 6);
  assert.deepEqual(sliders('height'), [6, 6]);
  press({ act: 'ga-tune-combo', combo: 'stock' });
  assert.deepEqual(sliders('height'), [0, 0]);
  assert.deepEqual(car(), {});
});

// ---------------------------------------------------------------------------
// Saved builds: Save build, Copy code, Import code, Delete
// ---------------------------------------------------------------------------

/**
 * Open the Mod Shop in the app harness, so the saved-build card is drawn for real.
 * `answers` feeds prompt() in order; `asked` records what each prompt showed.
 */
function bootPresetHarness(presets = []) {
  const h = bootAppHarness();
  const { api, win, mainEl, toastEl, dispatchDoc, FakeElement } = h;
  const fixture = seedGarageFixture(api, { file: 'SARB3' });
  api.S.state.localEdit = true;
  api.S.ga.sub = 'studio';
  win.btoa = btoa;
  win.atob = atob;
  const answers = [];
  const asked = [];
  win.prompt = (message, value) => {
    asked.push({ message, value });
    assert.ok(answers.length, `unexpected prompt: ${message}`);
    return answers.shift();
  };
  win.localStorage.setItem('infamousBuildPresetsV1', JSON.stringify(presets));

  const stored = () => JSON.parse(win.localStorage.getItem('infamousBuildPresetsV1'));
  // the preset list as the card shows it, with the buttons each row offers
  const listed = () => [...mainEl.innerHTML.matchAll(/<div class="inf-bp-item">([\s\S]*?)<\/span>\s*<\/div>/g)].map(([, row]) => ({
    name: row.match(/<strong>(.*?)<\/strong>/)[1],
    summary: row.match(/<small>(.*?)<\/small>/)[1],
    buttons: Object.fromEntries([...row.matchAll(/data-act="(ge-bp-\w+)" data-bpid="([^"]*)"/g)].map(m => [m[1], m[2]])),
  }));
  const press = (act, bpid) => {
    const el = new FakeElement('button');
    el.dataset.act = act;
    if (bpid) el.dataset.bpid = bpid;
    toastEl.innerHTML = '';
    dispatchDoc('click', el);
  };
  const said = () => toastEl.innerHTML.match(/<span>(.*?)<\/span>/)?.[1] ?? '';

  return { ...h, ...fixture, answers, asked, stored, listed, press, said };
}

const buildCode = obj => 'INFBUILD1-' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');

test('app.js: Save build adds the current car’s setup to the preset list', () => {
  const { api, file, key1, answers, asked, stored, listed, press, said } = bootPresetHarness([
    { id: 'old', name: 'Old', summary: '1 stance', stance: { camber_all: 2 } },
  ]);
  api.gaDraft(file).stance[key1] = { suspension_all: -15, spacing_all: 4 };
  api.gaDraft(file).protection = { [key1]: { tires: true } };

  answers.push('  Street Racer  ');
  press('ge-bp-save');
  assert.equal(asked[0].value, 'Banshee GTS Build', 'the car names the suggestion');
  assert.equal(said(), 'Saved Infamous build preset &quot;Street Racer&quot;.');
  assert.deepEqual(listed().map(p => [p.name, p.summary]), [['Street Racer', '2 stance · Bulletproof'], ['Old', '1 stance']]);
  const [saved] = stored();
  assert.deepEqual(saved.stance, { suspension_all: -15, spacing_all: 4 });
  assert.deepEqual(saved.protection, { tires: true, glass: false, body: false });
  assert.deepEqual(listed()[0].buttons, { 'ge-bp-apply': saved.id, 'ge-bp-copy': saved.id, 'ge-bp-del': saved.id });
});

test('app.js: Save build adds nothing when the name is cancelled or empty', () => {
  const { answers, stored, press, said } = bootPresetHarness();
  answers.push(null);
  press('ge-bp-save');
  assert.equal(said(), '');
  answers.push('   ');
  press('ge-bp-save');
  assert.equal(said(), 'Preset name cannot be empty.');
  assert.deepEqual(stored(), []);
});

test('app.js: Copy code gives a code that Import code turns back into the same build', async () => {
  const preset = {
    id: 'rt', name: 'Ünder <Glow> 🔥', summary: '1 mods · 1 stance · Bulletproof',
    mods: { spoiler: 'wing_a' }, stance: { suspension_all: -20 }, protection: { tires: true, glass: false, body: true },
  };
  const { win, answers, stored, listed, press, said } = bootPresetHarness([preset]);
  const copied = [];
  win.navigator.clipboard.writeText = async text => { copied.push(text); };

  press('ge-bp-copy', 'rt');
  await new Promise(setImmediate);
  assert.equal(said(), 'Copied INFBUILD1- preset code.');
  assert.equal(copied.length, 1);
  assert.match(copied[0], /^INFBUILD1-[A-Za-z0-9+/=]+$/);

  answers.push(`  ${copied[0]}\n`);
  press('ge-bp-import');
  assert.equal(said(), 'Imported build preset &quot;Ünder &lt;Glow&gt; 🔥&quot;.');
  assert.deepEqual(listed().map(p => [p.name, p.summary]), Array(2).fill(['Ünder &lt;Glow&gt; 🔥', preset.summary]));
  const [imported] = stored();
  assert.notEqual(imported.id, 'rt');
  assert.deepEqual({ ...imported, id: 'rt' }, preset);
});

test('app.js: Copy code shows the code to copy by hand when the clipboard is unavailable or refuses', async () => {
  const { win, asked, answers, press, said } = bootPresetHarness([{ id: 'a', name: 'A' }]);
  const want = buildCode({ v: 1, name: 'A', mods: {}, stance: {}, protection: null });

  answers.push(null);
  press('ge-bp-copy', 'a'); // no writeText at all
  assert.equal(asked[0].value, want);

  win.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  answers.push(null);
  press('ge-bp-copy', 'a');
  await new Promise(setImmediate);
  assert.equal(asked[1]?.value, want);
  assert.equal(said(), '', 'nothing claims the code was copied');
});

test('app.js: Import code rejects bad codes and leaves the preset list alone', () => {
  const keep = { id: 'keep', name: 'Keep' };
  const { answers, stored, press, said } = bootPresetHarness([keep]);
  const cases = [
    [null, ''],
    ['   ', ''],
    ['INFBODY1-abcd', 'Invalid code — expected an INFBUILD1- build preset code.'],
    ['INFBUILD1-%%%', 'Invalid or corrupted INFBUILD1- preset code.'],
    [buildCode({ v: 1, mods: {} }), 'Invalid or corrupted INFBUILD1- preset code.'], // no name
  ];
  for (const [code, message] of cases) {
    answers.push(code);
    press('ge-bp-import');
    assert.equal(said(), message, String(code));
    assert.deepEqual(stored(), [keep], String(code));
  }
});

test('app.js: Delete removes only the chosen preset from the list', () => {
  const { stored, listed, press, said, mainEl } = bootPresetHarness([
    { id: 'a', name: 'Alpha' }, { id: 'b', name: 'Bravo' },
  ]);
  press('ge-bp-del', 'a');
  assert.equal(said(), 'Preset removed.');
  assert.deepEqual(listed().map(p => p.name), ['Bravo']);
  assert.deepEqual(stored().map(p => p.id), ['b']);

  press('ge-bp-del', listed()[0].buttons['ge-bp-del']);
  assert.deepEqual(listed(), []);
  assert.deepEqual(stored(), []);
  assert.match(mainEl.innerHTML, /Save your current car’s mods, finishes, stance/);
});

// ---------------------------------------------------------------------------
// Stance shown by the editor against the car the Python save writes
// ---------------------------------------------------------------------------

const ENGINE_DIR = path.resolve(__dirname, '../src/infamous/engine');
const ASSETS_DIR = path.resolve(__dirname, '../../attached_assets');
const SAVE_FIXTURE = fs.existsSync(ASSETS_DIR)
  ? fs.readdirSync(ASSETS_DIR).filter(n => n.startsWith('SARC0000')).sort().map(n => path.join(ASSETS_DIR, n)).at(-1)
  : undefined;

// argv: engine dir, save to read, and for a save also the output file; the garage edit comes in on stdin
const ENGINE_PY = `
import json,sys
sys.path.insert(0,sys.argv[1])
import garage,savedit
data=open(sys.argv[2],'rb').read()
if len(sys.argv)>3:
    data,_=savedit.apply(data,{'garage':json.load(sys.stdin)})
    open(sys.argv[3],'wb').write(data)
json.dump(garage.read(data),sys.stdout)
`;
const engine = (args, edit) => JSON.parse(execFileSync('python3', ['-B', '-c', ENGINE_PY, ENGINE_DIR, ...args], {
  input: edit ? JSON.stringify(edit) : '', maxBuffer: 256 * 1024 * 1024, encoding: 'utf8',
}));

/** The app harness with a save opened as the engine reads it, and the editor's own controls to stage changes. */
function openSave(garage) {
  const h = bootAppHarness();
  const { api, dispatchDoc, FakeElement } = h;
  const file = 'SARC0000';
  api.S.slot = file;
  api.S.tab = 'garage';
  api.S.state = { slots: [{ file, label: 'Manual 1', modified: false }], localEdit: true };
  api.S.garage[file] = structuredClone(garage);
  api.S.ga.sub = 'studio';
  api.S.ga.tuneLinked = false;

  const carOf = key => api.S.garage[file].vehicles.find(v => v.key === key);
  const select = key => { api.S.ga.ge.sel = `v:${key}`; api.S.ga.mergeKey = key; };
  const slide = (attrs, data, value) => {
    const el = new FakeElement('input');
    for (const [k, x] of Object.entries(attrs)) el.setAttribute(k, x);
    Object.assign(el.dataset, data);
    el.value = String(value);
    dispatchDoc('input', el);
  };
  const press = (key, data) => {
    select(key);
    const el = new FakeElement('button');
    Object.assign(el.dataset, data);
    dispatchDoc('click', el);
  };
  return {
    api, file, press, win: h.win,
    garageSlider(key, axis, value) { select(key); slide({}, { geStance: axis }, value); },
    modLab(key, fam, axle, value) { select(key); slide({ 'data-ga-tune': fam, 'data-axle': axle }, {}, value); },
    // what the garage sliders and 3D preview show
    shownStance: key => ({ ...api.geCurrentStance(file, { kind: 'car', v: carOf(key) }) }),
    // what a Mod Lab slider shows
    shownModLab: (key, fam) => ({ ...api.gaTuneRead(api.gaTuneLastWords(api.gaTuneCarWords(file, carOf(key))), fam) }),
  };
}

const TUNE_FAMS = ['height', 'wheel', 'width', 'spacing', 'camber'];
const nonZero = stance => Object.fromEntries(Object.entries(stance).filter(([, v]) => v));

test('app.js + garage.py: the written car has the height and stance the editor showed', { skip: !SAVE_FIXTURE && 'No SARC0000 save fixture available' }, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stance-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = engine([SAVE_FIXTURE]);
  const keys = first.vehicles.filter(v => v.stanceEdit && v.mergeEdit).map(v => v.key).slice(0, 5);
  assert.equal(keys.length, 5, 'the fixture has five cars whose stance can be edited both ways');
  const [a, b, c, d, e] = keys;

  // Stage on an opened save, note what is on screen, write it, and compare with the car read back.
  const round = (name, garage, from, to, stage) => {
    const ed = openSave(garage);
    stage(ed);
    const shown = keys.map(key => ({ key, stance: ed.shownStance(key), lab: TUNE_FAMS.map(fam => ed.shownModLab(key, fam)) }));
    const request = ed.api.gaEdit(ed.api.gaDraft(ed.file));
    assert.ok(request, `${name}: something is staged`);
    const written = engine([from, to], structuredClone(request));
    const reopened = openSave(written);
    for (const { key, stance, lab } of shown) {
      const car = written.vehicles.find(v => v.key === key);
      assert.deepEqual(nonZero(car.stance), stance, `${name}: car ${key} was written as the garage sliders showed it`);
      assert.deepEqual(TUNE_FAMS.map(fam => reopened.shownModLab(key, fam)), lab, `${name}: car ${key} reopens with the Mod Lab values shown`);
    }
    return { written, shown: Object.fromEntries(shown.map(x => [x.key, x.stance])) };
  };

  const save1 = path.join(dir, 'first'), save2 = path.join(dir, 'second');
  const one = round('first save', first, SAVE_FIXTURE, save1, ed => {
    // garage sliders alone
    ed.garageSlider(a, 'suspension_all', -12);
    ed.garageSlider(a, 'suspension_front', 7);
    ed.garageSlider(a, 'suspension_rear', 30);
    ed.garageSlider(a, 'camber_rear', -4);
    // Mod Lab alone, higher than one word can hold
    ed.modLab(b, 'height', 'front', 50);
    ed.modLab(b, 'height', 'rear', 35);
    ed.modLab(b, 'spacing', 'both', 18);
    // garage first, then Mod Lab on top
    ed.garageSlider(c, 'suspension_front', 5);
    ed.garageSlider(c, 'wheel_size_all', 9);
    ed.modLab(c, 'height', 'rear', 12);
    // Mod Lab first, then the garage takes over one axis
    ed.modLab(d, 'height', 'both', 40);
    ed.garageSlider(d, 'suspension_all', -8);
    // a Mod Lab kit with a garage slider on another axis
    ed.press(e, { act: 'ga-tune-kit', kit: 'lift' });
    ed.garageSlider(e, 'suspension_front', -6);
  });
  for (const key of keys) assert.ok(Object.keys(one.shown[key]).some(k => k.startsWith('suspension_')), `car ${key} had a height change staged`);

  // Change the car just written: lower, replace and remove heights that are now saved in it.
  round('second save', one.written, save1, save2, ed => {
    ed.garageSlider(a, 'suspension_all', 0);
    ed.garageSlider(a, 'suspension_front', -30);
    ed.modLab(b, 'height', 'front', 0);
    ed.modLab(b, 'height', 'rear', -20);
    ed.modLab(c, 'height', 'both', 0);
    ed.garageSlider(c, 'suspension_rear', 3);
    ed.garageSlider(d, 'suspension_all', 22);
    ed.modLab(d, 'height', 'front', -15);
    ed.press(e, { act: 'ga-tune-combo', combo: 'stock' });
  });
});

test('app.js + garage.py: an XML car with no record to copy is added from its own parts', { skip: !SAVE_FIXTURE && 'No SARC0000 save fixture available' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xml-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = engine([SAVE_FIXTURE]);
  const dump = first.catalogue.find(m => m.name === 'dump');
  assert.equal(dump.donor, null, 'the Dump has no record to copy');
  const spot = first.spots.find(s => s.free).id;
  assert.throws(() => engine([SAVE_FIXTURE, path.join(dir, 'no')], { add: [{ model: dump.model, spot, record: 'donor' }], experimental: true }), /no_donor/);

  // The editor's own XML step, with the engine answering the check it asks for.
  const ed = openSave(first);
  ed.win.AbortSignal = AbortSignal;
  ed.win.fetch = async (url, { body }) => {
    const sent = JSON.parse(body);
    const answer = execFileSync('python3', ['-B', '-c', `
import json,sys
sys.path.insert(0,sys.argv[1])
import vehicleshare
b=json.load(sys.stdin)
print(json.dumps({'cars':[vehicleshare.preview(open(sys.argv[2],'rb').read(),b['car'],b['target'],b.get('plate'),None)]}))`,
      ENGINE_DIR, SAVE_FIXTURE], { input: JSON.stringify(sent), encoding: 'utf8' });
    return { ok: true, text: async () => answer };
  };
  const parts = ['0x9083343f', '0xab868429', '0xaa125966'];
  await ed.api.gaLxmlShared(ed.file, { name: 'DumpTrack', parts, plate: '', neonName: '' }, dump, spot);
  const request = ed.api.gaEdit(ed.api.gaDraft(ed.file));
  assert.equal(request.shared.length, 1, 'the car is staged');
  assert.equal(request.add, undefined);

  const written = engine([SAVE_FIXTURE, path.join(dir, 'out')], structuredClone(request));
  const added = written.vehicles.find(v => v.spotId === spot);
  assert.equal(added.model, dump.model);
  const words = added.recordWords.map(w => String(w).replace(/^0x/, ''));
  for (const part of parts) assert.ok(words.includes(part.slice(2)), part);
});

test('app.js + garage.py: a community car is written into an empty spot with its own parts', { skip: !SAVE_FIXTURE && 'No SARC0000 save fixture available' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'community-car-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = engine([SAVE_FIXTURE]);
  const source = first.vehicles.find(v => v.key && v.recordWords?.length && first.catalogue.find(m => m.model === v.model)?.donor);
  const spot = first.spots.find(s => s.free).id;
  const ed = openSave(first);
  const page = { window: {}, document: { addEventListener() {} } };
  new Function('window', 'document', fs.readFileSync(path.join(UI_DIR, 'communitycars.js'), 'utf8'))(page.window, page.document);
  const { recipe, read } = page.window.InfCommunityCars;
  const car = recipe({ model: source.model, parts: source.recordWords, plate: 'FORGE1' });
  assert.deepEqual(read(JSON.stringify(car)), car);
  ed.api.S.ga.flySpot = spot;
  assert.equal(await ed.api.gaStageRecipe(ed.file, car, 'spot', { id: 'community-1', name: 'Test car' }), true);
  const written = engine([SAVE_FIXTURE, path.join(dir, 'out')], structuredClone(ed.api.gaEdit(ed.api.gaDraft(ed.file))));
  const added = written.vehicles.find(v => v.spotId === spot);
  assert.equal(added.model, source.model);
  const words = added.recordWords.map(w => String(w).replace(/^0x/, ''));
  for (const part of car.parts) assert.ok(words.includes(part.slice(2)), part);
});

test('app.js: the 3D preview shows parts added, swapped and removed under All parts & compare cars', () => {
  const { api } = bootAppHarness();
  const gv = (mods, slots, parts) => ({ tiers: { web: { pieces: {} } }, decals: {}, mods, configs: { 0: { slots, parts, implied: [] } } });
  const spoiler = 'aaaaaaaa', wing = 'bbbbbbbb', hood = 'cccccccc', hull = 'dddddddd';
  api.S.models3d = { manifest: { garage: {} } };
  const garage = api.S.models3d.manifest.garage;
  garage['11111111'] = gv({ [wing]: { slot: '0000000a' }, [spoiler]: { slot: '0000000a' }, [hood]: { slot: '0000000b' } },
    { '0000000a': spoiler, '0000000b': hood }, [spoiler, hood]);
  garage['22222222'] = gv({ [hull]: { slot: '0000000c' } }, {}, []);
  const car = { kind: 'car', model: '11111111', v: { key: 'k', recordWords: [spoiler, hood], mods: { slots: {} }, modEdit: true } };
  api.S.garage.SARC0000 = { vehicles: [car.v], catalogue: [], spots: [], properties: [], items: [] };
  api.gaDraft('SARC0000').merges = { k: { addWords: ['0x' + wing, '0x' + hull], dropWords: ['0x' + spoiler, '0x' + hood] } };
  const view = api.geView('SARC0000', car, []);
  assert.equal(view['0000000a'], wing, 'the swapped spoiler');
  assert.equal(view['0000000b'], null, 'the removed hood');
  assert.deepEqual(Object.values(api.geForeignShown('SARC0000', car)).map(x => [x.part, x.from]), [[hull, '22222222']]);
});
