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
    mainEl,
    hudUnderglowBtn,
    hudUnderglowInput,
    dispatchDoc,
    FakeElement,
  };
}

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
  S.garage[file] = {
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

test('viewer3d.js Showroom: setStance clamps suspension/wheels and repositions active underglow', () => {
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
      suspension_all: 100, // should clamp lift to 0.34
      suspension_front: 50,
      suspension_rear: -50, // should clamp rake to 0.10
      spacing_all: 12,
      camber_front: 5,
      size_all: 4,
      width_all: 2,
    }, true);

    assert.ok(Math.abs(bodyWrap.position.y - 0.34) < 1e-6, 'suspension lift should clamp to 0.34');
    assert.ok(Math.abs(bodyWrap.rotation.x - 0.10) < 1e-6, 'rake should clamp to 0.10');
    assert.ok(showroom._underglowMesh.scale.x > initialScaleX, 'underglow width should expand with wider wheel spacing');
    assert.ok(showroom._underglowMesh.position.y !== initialMeshY || showroom._underglowLight.position.y !== initialLightY,
      'underglow vertical position should track updated vehicle bounds');
    assert.ok(Math.abs(showroom._underglowLight.position.y - showroom._underglowMesh.position.y - 0.235) < 1e-5,
      'point light should remain 0.235 units above underglow plane');
    assert.ok(showroom.stageCalls >= 1);
    assert.ok(showroom.renderCalls >= 1);

    // Extreme lowering clamps to -0.18
    showroom.setStance({ suspension_all: -100, suspension_front: -50, suspension_rear: 50 }, true);
    assert.ok(Math.abs(bodyWrap.position.y - (-0.18)) < 1e-6, 'suspension drop should clamp to -0.18');
    assert.ok(Math.abs(bodyWrap.rotation.x - (-0.10)) < 1e-6, 'negative rake should clamp to -0.10');

    // When underglow is off, setStance must keep it hidden
    showroom.setUnderglow(null, false);
    showroom.setStance({ suspension_all: 5 }, true);
    assert.equal(showroom._underglowMesh.visible, false);
    assert.equal(showroom._underglowLight.visible, false);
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
