# InfamousGTA6 Editor — Local Infamous's Custom NPC Builder bridge & Demonic theme proxy
"""Connects Studio to the user's local Custom NPC Builder folder (kept strictly local on the user's PC).

- Unlocked via Discord allowlist or an optional local INFAMOUS_NPC_PASSCODE environment variable.
- Auto-detects the local Custom NPC Builder folder inside the application's install directory (or a custom path).
- Launches Custom-Build/server.py on 127.0.0.1:8793 with hidden console window (no batch window).
- Proxies /npcbuilder/* through Studio's localhost server, re-branding XENO -> Infamous's Custom NPC Builder,
  applying the Demonic obsidian/hellfire crimson & ember theme, adding a Back button, and syncing the active
  Studio save directly into /api/load and back out of /api/save.
"""
import atexit
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

SETTING = 'infamousFeatures'
PASSCODE = os.environ.get('INFAMOUS_NPC_PASSCODE', '').strip()
PORT = int(os.environ.get('INFAMOUS_NPC_PORT') or 8793)
NOWIN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)

_LOCK = threading.Lock()
_PROC = None
_PROC_ROOT = None
_PROC_LOG = None

RITUAL_BACKDROP_SVG = r"""<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100" preserveAspectRatio="xMidYMax slice">
  <defs>
    <radialGradient id="ritualSky" cx="50%" cy="46%" r="64%">
      <stop offset="0%" stop-color="#3a0d12"/>
      <stop offset="38%" stop-color="#1b0709"/>
      <stop offset="76%" stop-color="#0a0406"/>
      <stop offset="100%" stop-color="#050203"/>
    </radialGradient>
    <radialGradient id="emberCore" cx="50%" cy="56%" r="36%">
      <stop offset="0%" stop-color="#ff4522" stop-opacity="0.34"/>
      <stop offset="45%" stop-color="#b91c22" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="obsidianFloor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#22090c"/>
      <stop offset="28%" stop-color="#100507"/>
      <stop offset="100%" stop-color="#060203"/>
    </linearGradient>
    <linearGradient id="horizonGlow" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ff3b1f" stop-opacity="0"/>
      <stop offset="30%" stop-color="#ff4522" stop-opacity="0.45"/>
      <stop offset="50%" stop-color="#ffb84d" stop-opacity="0.72"/>
      <stop offset="70%" stop-color="#ff4522" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#ff3b1f" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="1100" fill="url(#ritualSky)"/>
  <ellipse cx="800" cy="610" rx="560" ry="380" fill="url(#emberCore)"/>
  <!-- Subtle Demonic Ritual Sigil Halo -->
  <g transform="translate(800 560)" fill="none" stroke="#ff4522">
    <circle r="310" stroke-width="1.2" opacity="0.14"/>
    <circle r="272" stroke-width="1" stroke-dasharray="10 14" opacity="0.18"/>
    <circle r="218" stroke-width="1.2" opacity="0.12"/>
    <polygon points="0,-272 235,136 -235,136" stroke-width="1" opacity="0.10"/>
    <polygon points="0,272 235,-136 -235,-136" stroke-width="1" opacity="0.10"/>
    <line x1="-340" y1="0" x2="-272" y2="0" stroke-width="1.2" opacity="0.22"/>
    <line x1="272" y1="0" x2="340" y2="0" stroke-width="1.2" opacity="0.22"/>
  </g>
  <!-- Drifting Ember Specks -->
  <g fill="#ff8a4c">
    <circle cx="290" cy="240" r="1.5" opacity="0.45"/><circle cx="440" cy="390" r="1.2" opacity="0.35"/>
    <circle cx="620" cy="180" r="1.6" opacity="0.4"/><circle cx="960" cy="210" r="1.4" opacity="0.4"/>
    <circle cx="1140" cy="340" r="1.7" opacity="0.45"/><circle cx="1310" cy="250" r="1.2" opacity="0.3"/>
    <circle cx="520" cy="540" r="1.3" opacity="0.5"/><circle cx="1090" cy="520" r="1.5" opacity="0.45"/>
    <circle cx="710" cy="310" r="1.1" opacity="0.35"/><circle cx="890" cy="280" r="1.2" opacity="0.4"/>
  </g>
  <!-- Obsidian Showroom Floor -->
  <rect y="820" width="1600" height="280" fill="url(#obsidianFloor)"/>
  <rect y="819" width="1600" height="2" fill="url(#horizonGlow)"/>
  <g stroke="#ff3b1f" stroke-width="1.1" opacity="0.18" fill="none">
    <path d="M0 848 H1600 M0 886 H1600 M0 938 H1600 M0 1006 H1600 M0 1090 H1600"/>
    <path d="M800 820 L-460 1100 M800 820 L-120 1100 M800 820 L220 1100 M800 820 L520 1100 M800 820 L800 1100 M800 820 L1080 1100 M800 820 L1380 1100 M800 820 L1720 1100 M800 820 L2060 1100"/>
  </g>
</svg>
"""

DEMONIC_CSS = r"""
<style id="infamous-demonic-npc-theme">
:root {
  --night: #070405 !important;
  --deep: #0e0608 !important;
  --panel: #14090b !important;
  --raised: #200f12 !important;
  --line: #3f181d !important;
  --line-hot: #6b2229 !important;
  --magenta: #ff3b1f !important;
  --violet: #b91c22 !important;
  --sun: #ff7a33 !important;
  --cyan: #ff9c59 !important;
  --gold: #ffb84d !important;
  --ink: #f7ece8 !important;
  --mute: #b48f89 !important;
}

/* Custom Dark Obsidian & Molten Ember Scrollbars */
* {
  scrollbar-width: thin;
  scrollbar-color: #5c1e24 #0a0406;
}
*::-webkit-scrollbar { width: 7px; height: 7px; }
*::-webkit-scrollbar-track { background: #0a0406; }
*::-webkit-scrollbar-thumb {
  background: linear-gradient(180deg, #6e2228, #3d1418);
  border-radius: 999px;
  border: 1px solid #16080a;
}
*::-webkit-scrollbar-thumb:hover {
  background: linear-gradient(180deg, #ff4522, #9e1b22);
}

body {
  background: #070405 !important;
  color: var(--ink) !important;
}

/* === SINGLE-ROW DEMONIC COMMAND HEADER === */
header {
  display: flex !important;
  flex-wrap: nowrap !important;
  align-items: center !important;
  gap: 8px !important;
  height: 54px !important;
  padding: 0 14px !important;
  background: linear-gradient(180deg, #18090c 0%, #0b0506 100%) !important;
  border-bottom: 1px solid #4c1a20 !important;
  box-shadow: 0 4px 22px rgba(0, 0, 0, 0.55), 0 1px 0 rgba(255, 69, 34, 0.16) !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
}
header > * { flex: none; }
header .grow { flex: 1 1 auto !important; min-width: 8px; }

h1 {
  font-size: 15px !important;
  letter-spacing: 0.03em !important;
  padding-right: 6px !important;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
h1 span {
  background: linear-gradient(95deg, #ffb84d 0%, #ff4522 52%, #d91c29 100%) !important;
  -webkit-background-clip: text !important;
  background-clip: text !important;
  color: transparent !important;
  text-shadow: 0 0 18px rgba(255, 59, 31, 0.35);
}

button, .button {
  background: #1b0d10 !important;
  border: 1px solid #461b20 !important;
  color: #f4e6e1 !important;
  border-radius: 9px !important;
  padding: 6px 11px !important;
  font-size: 12.5px !important;
  transition: border-color .15s, background-color .15s, box-shadow .15s, transform .08s !important;
}
button:hover, .button:hover {
  border-color: #ff4522 !important;
  background: #2a1216 !important;
}
.primary {
  background: linear-gradient(135deg, #ff4522 0%, #c81924 100%) !important;
  border-color: #ff6b3d !important;
  color: #fff6f2 !important;
  font-weight: 700 !important;
  box-shadow: 0 0 16px rgba(255, 59, 31, 0.36) !important;
}
.primary:hover {
  background: linear-gradient(135deg, #ff5d38 0%, #df202c 100%) !important;
  border-color: #ff9c59 !important;
  box-shadow: 0 0 22px rgba(255, 69, 34, 0.5) !important;
}
.cyan {
  border-color: #9e3d24 !important;
  color: #ffb84d !important;
  background: rgba(255, 122, 51, 0.08) !important;
}
.cyan:hover {
  border-color: #ff7a33 !important;
  background: rgba(255, 122, 51, 0.16) !important;
}
.seg button { min-width: 64px !important; padding: 6px 10px !important; }
.seg button[aria-pressed=true],
.chips button[aria-pressed=true],
#nonstop[aria-pressed=true],
#spin[aria-pressed=true] {
  background: linear-gradient(135deg, #c81e26, #7a1118) !important;
  border-color: #ff4522 !important;
  color: #fff5f0 !important;
  box-shadow: 0 0 10px rgba(255, 59, 31, 0.25) !important;
}
.badge {
  background: #ff3b1f !important;
  color: #fff6f2 !important;
}
#lookform { gap: 4px !important; }
#looknum {
  width: 78px !important;
  padding: 6px 9px !important;
  background: #0b0506 !important;
  border-color: #461b20 !important;
}
#looknum:focus { border-color: #ff4522 !important; }

#inf-wardrobe-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px !important;
  color: #e4c6bf !important;
}
#inf-wardrobe-toggle[aria-pressed=true] {
  border-color: #ff7a33 !important;
  color: #ffb84d !important;
  background: rgba(255, 122, 51, 0.12) !important;
}

/* === RITUAL SHOWROOM GRID === */
main {
  grid-template-columns: 184px 312px minmax(420px, 1fr) 292px !important;
  background: #070405 !important;
  transition: grid-template-columns .22s ease;
}
body.inf-wardrobe-collapsed main {
  grid-template-columns: 0px 0px minmax(420px, 1fr) 292px !important;
}
body.inf-wardrobe-collapsed #slots,
body.inf-wardrobe-collapsed #shelf {
  opacity: 0;
  pointer-events: none;
  border-right-width: 0 !important;
  padding: 0 !important;
  overflow: hidden !important;
}

/* Left Category Rail */
#slots {
  background: #0c0608 !important;
  border-right: 1px solid #38151a !important;
  padding: 8px 7px 28px !important;
}
#slots h2 {
  font-size: 10px !important;
  color: #ff7a33 !important;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  margin: 14px 8px 6px !important;
  opacity: 0.9;
}
#slots button {
  border-radius: 9px !important;
  padding: 4px 8px 4px 6px !important;
  margin-bottom: 2px;
  border: 0 !important;
  border-left: 3px solid transparent !important;
  background: transparent !important;
}
#slots button:hover {
  background: rgba(255, 69, 34, 0.09) !important;
}
#slots button[aria-current=true] {
  background: linear-gradient(90deg, rgba(255, 59, 31, 0.22), rgba(255, 59, 31, 0.04)) !important;
  border-left-color: #ff3b1f !important;
  color: #fff5f0 !important;
}
#slots .ico, .tile .art, #picks .art {
  background: radial-gradient(circle at 50% 38%, #47181c, #13080a 78%) !important;
}
#slots .dot::after {
  background: #ff3b1f !important;
  box-shadow: 0 0 8px #ff3b1f !important;
}

/* Part Shelf with Sticky Controls */
#shelf {
  background: #12080a !important;
  border-right: 1px solid #38151a !important;
  padding: 0 10px 14px !important;
  gap: 8px !important;
}
.inf-shelf-head {
  position: sticky;
  top: 0;
  z-index: 4;
  background: linear-gradient(180deg, #12080a 84%, rgba(18, 8, 10, 0.92) 100%);
  padding: 10px 0 8px;
  margin: 0 -2px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  border-bottom: 1px solid rgba(77, 29, 34, 0.55);
}
#search {
  background: #090405 !important;
  border-color: #461b20 !important;
  padding: 8px 11px !important;
}
#search:focus { border-color: #ff4522 !important; }
.chips button {
  padding: 4px 10px !important;
  border-radius: 999px !important;
  font-size: 11.5px !important;
  background: rgba(255, 255, 255, 0.02) !important;
}
#shelf.listed .chips { display: none !important; }
#shelftitle {
  font-size: 12.5px !important;
  letter-spacing: 0.04em;
  color: #f7e8e3;
  margin-top: 2px !important;
}
#grid {
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  gap: 8px !important;
}
.tile {
  background: #0a0506 !important;
  border: 1px solid #351418 !important;
  border-radius: 11px !important;
  transition: border-color .15s, box-shadow .15s, transform .12s;
}
.tile:hover {
  border-color: #ff4522 !important;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45), 0 0 12px rgba(255, 59, 31, 0.22) !important;
  transform: translateY(-1px);
}
.tile .pick { background: transparent !important; border: 0 !important; padding: 0 0 6px !important; }
.tile small { font-size: 11px !important; color: #e8d7d2; padding: 4px 5px 0 !important; }
.tile .heart { background: rgba(10, 4, 6, 0.78) !important; border: 0 !important; }
.tile .versions { background: rgba(10, 4, 6, 0.8) !important; color: #d4b0a8 !important; }
.tile.chosen {
  border-color: #ff3b1f !important;
  box-shadow: 0 0 0 2px #ff3b1f, 0 0 20px rgba(255, 59, 31, 0.35) !important;
}
.tile.chosen::after {
  background: #ff3b1f !important;
  color: #fff6f2 !important;
  box-shadow: 0 0 10px rgba(255, 59, 31, 0.6);
}

/* === CENTER 3D RITUAL SHOWROOM STAGE === */
#stage {
  background: #070405 url(/npcbuilder/web/backdrop.svg) center bottom / cover no-repeat !important;
  box-shadow: inset 0 0 80px rgba(0, 0, 0, 0.55);
}
#savechip {
  top: 12px !important;
  left: 12px !important;
  border: 1px solid rgba(255, 122, 51, 0.55) !important;
  background: rgba(16, 7, 9, 0.84) !important;
  backdrop-filter: blur(10px) !important;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
}
#savechip strong { color: #ffb84d !important; }

/* Floating Top-Right Generator Dock inside Stage */
#inf-stage-gen {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px;
  border-radius: 999px;
  background: rgba(14, 6, 8, 0.82);
  border: 1px solid rgba(255, 69, 34, 0.34);
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.52);
}
#inf-stage-gen button {
  border-radius: 999px !important;
  padding: 5px 12px !important;
  font-size: 12px !important;
  border-color: transparent !important;
  background: transparent !important;
}
#inf-stage-gen button:hover {
  background: rgba(255, 69, 34, 0.16) !important;
  border-color: rgba(255, 69, 34, 0.55) !important;
}

#loading {
  top: 60px !important;
  right: 16px !important;
  color: #ffb84d !important;
  font-size: 12px;
}

/* Floating Bottom Camera Dock */
.views {
  bottom: 16px !important;
  gap: 4px !important;
  padding: 5px 6px !important;
  border-radius: 999px !important;
  background: rgba(14, 6, 8, 0.84) !important;
  border: 1px solid rgba(255, 69, 34, 0.36) !important;
  backdrop-filter: blur(12px) !important;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6), 0 0 22px rgba(255, 59, 31, 0.14);
}
.views button {
  border-radius: 999px !important;
  padding: 5px 12px !important;
  border-color: transparent !important;
  background: transparent !important;
  font-size: 12px !important;
}
.views button:hover {
  background: rgba(255, 69, 34, 0.14) !important;
  border-color: rgba(255, 69, 34, 0.45) !important;
}

/* === RIGHT EQUIPPED LOADOUT PANEL === */
#build {
  background: #12080a !important;
  border-left: 1px solid #38151a !important;
  padding: 12px 12px 12px !important;
  overflow: hidden !important;
  display: flex !important;
  flex-direction: column !important;
}
.buildhead {
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(77, 29, 34, 0.55);
}
.buildhead h2 {
  font-size: 13.5px !important;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #ffb84d;
}
#count {
  color: #b48f89 !important;
  font-size: 12px;
  margin: 8px 0 4px !important;
}
#picks {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-right: 3px !important;
  margin: 6px 0 0;
  gap: 7px !important;
}
#picks li {
  background: #0b0506 !important;
  border: 1px solid #3a161b !important;
  border-radius: 11px !important;
  padding: 7px 7px 7px 6px !important;
  transition: border-color .15s;
}
#picks li:hover { border-color: #6b2229 !important; }
#picks .slot {
  color: #ff8a4c !important;
  font-size: 10.5px !important;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
#picks .name { font-weight: 600; font-size: 12.5px; }
#picks .tag.saved { border-color: #ff7a33 !important; color: #ffb84d !important; }
.swatches button[aria-pressed="true"] {
  outline: 2px solid #ff7a33 !important;
  outline-offset: 1px;
}
.keep {
  margin-top: 10px !important;
  padding: 9px 12px !important;
  width: 100%;
  font-weight: 600 !important;
  background: linear-gradient(135deg, #281014, #19090c) !important;
  border: 1px solid #6b2229 !important;
  color: #ffd7c4 !important;
}
.keep:hover {
  border-color: #ff4522 !important;
  background: linear-gradient(135deg, #3a151b, #230c10) !important;
  color: #ffffff !important;
}

/* === DEMONIC MODALS === */
dialog {
  background: #14090b !important;
  border: 1px solid #6b2229 !important;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.78), 0 0 30px rgba(255, 59, 31, 0.16) !important;
}
dialog::backdrop {
  background: rgba(5, 2, 3, 0.78) !important;
  backdrop-filter: blur(5px) !important;
}
.card {
  background: #0b0506 !important;
  border-color: #3d171c !important;
}
.dropzone {
  border-color: #5a1e24 !important;
  background: rgba(255, 69, 34, 0.04);
}
.dropzone:hover, .dropzone.over {
  border-color: #ff7a33 !important;
  background: rgba(255, 122, 51, 0.1) !important;
}
#drop { background: rgba(7, 3, 4, 0.84) !important; }
#drop div { border-color: #ff4522 !important; color: #ffd7c4; }

/* Studio Back Button & Toast */
#inf-npc-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: linear-gradient(135deg, #2b1115, #18090c) !important;
  border: 1px solid #ff4522 !important;
  color: #ffd7c4 !important;
  font-weight: 600 !important;
  padding: 6px 12px !important;
  margin-right: 2px;
}
#inf-npc-back-btn:hover {
  background: linear-gradient(135deg, #42171d, #240c10) !important;
  color: #ffffff !important;
}
#inf-npc-toast {
  position: fixed;
  bottom: 18px;
  right: 18px;
  z-index: 99999;
  background: linear-gradient(135deg, #260d10, #120608);
  border: 1px solid #ff4522;
  color: #fff2ec;
  padding: 10px 16px;
  border-radius: 10px;
  box-shadow: 0 8px 28px rgba(0,0,0,0.65), 0 0 16px rgba(255, 59, 31, 0.28);
  font: 600 13px/1.4 var(--text);
  max-width: 420px;
}

@media (max-width: 1360px) {
  main { grid-template-columns: 164px 264px minmax(340px, 1fr) 256px !important; }
  #grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
}
@media (max-width: 1100px) {
  main { grid-template-columns: 152px 228px minmax(260px, 1fr) 224px !important; }
}
@media (max-width: 880px) {
  header { height: auto !important; flex-wrap: wrap !important; padding: 8px 12px !important; }
  main { grid-template-columns: 140px 1fr !important; grid-auto-rows: 72vh; }
  #inf-stage-gen { top: 8px; right: 8px; }
}
</style>
"""

BRIDGE_JS = r"""
<script id="infamous-studio-bridge">
(function() {
  const params = new URLSearchParams(window.location.search);
  const slotFile = params.get('slot') || '';
  const origFetch = window.fetch.bind(window);
  const origCreateObjectURL = URL.createObjectURL.bind(URL);

  // Prevent Chromium/Electron from appending .txt to extensionless SARC0000 Blob downloads
  URL.createObjectURL = function(obj) {
    if (obj instanceof Blob && !obj.type) {
      obj = new Blob([obj], { type: 'application/octet-stream' });
    }
    return origCreateObjectURL(obj);
  };

  function showToast(msg, isErr) {
    let el = document.getElementById('inf-npc-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'inf-npc-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.borderColor = isErr ? '#ff2a55' : '#ff5a2b';
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 5200);
  }

  // Rewrite root-relative /api/, /web/, /data/, /gen/, /ex/, /tex/ fetches through /npcbuilder/
  // and intercept /api/save so edited JSAV bytes are written straight back to Studio's active save!
  window.fetch = async function(input, init) {
    let url = typeof input === 'string' ? input : (input && input.url) || '';
    let isSaveCall = false;
    if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('/npcbuilder/') && !url.startsWith('/api/npcbuilder/')) {
      if (url === '/api/save') isSaveCall = true;
      url = '/npcbuilder' + url;
      input = typeof input === 'string' ? url : new Request(url, input);
    } else if (typeof url === 'string' && url === '/npcbuilder/api/save') {
      isSaveCall = true;
    }

    const resp = await origFetch(input, init);
    if (isSaveCall && resp.ok && slotFile) {
      try {
        const clone = resp.clone();
        const data = await clone.json();
        const files = data && data.files;
        if (files && typeof files === 'object') {
          const pickedName = files[slotFile] ? slotFile : Object.keys(files)[0];
          const b64 = pickedName ? files[pickedName] : '';
          if (b64) {
            const applyRes = await origFetch('/api/npcbuilder/apply-save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ file: slotFile, data: b64 }),
            });
            const applyJson = await applyRes.json().catch(() => ({}));
            if (applyRes.ok && applyJson.ok) {
              showToast('Saved directly to your active InfamousGTA6 Editor save (' + slotFile + ') — no download needed!');
              try { window.parent.postMessage({ type: 'infamous-npc-saved', file: slotFile }, '*'); } catch {}
              // Replace the old folder/download result box with a clean direct-save confirmation
              setTimeout(() => {
                const resEl = document.getElementById('result');
                if (resEl) {
                  resEl.innerHTML =
                    '<div class="done" style="border:1px solid #ff4522;background:rgba(38,13,16,0.9);border-radius:10px;padding:14px;">' +
                    '<strong style="color:#ffb84d;display:block;margin-bottom:6px;">\u2713 Saved directly to your active save (' + slotFile + ')!</strong>' +
                    '<p style="margin:0 0 12px;color:#e7d4cf;font-size:13px;">Your custom NPC changes are now live in InfamousGTA6 Editor — no separate file download needed. You can keep editing or return to Edit your save.</p>' +
                    '<button type="button" id="inf-npc-return-after-save" class="primary" style="padding:8px 16px;font-weight:600;cursor:pointer;">\u2190 Return to Edit your save</button>' +
                    '</div>';
                  const retBtn = document.getElementById('inf-npc-return-after-save');
                  if (retBtn) {
                    retBtn.onclick = () => {
                      try { window.parent.postMessage({ type: 'infamous-npc-back' }, '*'); } catch {}
                    };
                  }
                }
              }, 80);
            } else {
              showToast('Builder saved locally, but Studio sync failed: ' + (applyJson.detail || applyJson.error || applyRes.status), true);
            }
          }
        }
      } catch (e) {
        showToast('Could not sync edited save back to Studio: ' + (e && e.message || e), true);
      }
    }
    return resp;
  };

  window.addEventListener('DOMContentLoaded', () => {
    const hdr = document.querySelector('header');
    if (hdr && slotFile && !document.getElementById('inf-npc-back-btn')) {
      const btn = document.createElement('button');
      btn.id = 'inf-npc-back-btn';
      btn.type = 'button';
      btn.textContent = '\u2190 Back to Edit your save';
      btn.onclick = () => {
        try { window.parent.postMessage({ type: 'infamous-npc-back' }, '*'); } catch {}
      };
      hdr.insertBefore(btn, hdr.firstChild);
    }

    // Ritual Showroom layout: move generators into floating stage dock so header stays single-row
    const stage = document.getElementById('stage');
    if (stage && !document.getElementById('inf-stage-gen')) {
      const genDock = document.createElement('div');
      genDock.id = 'inf-stage-gen';
      genDock.setAttribute('role', 'group');
      genDock.setAttribute('aria-label', 'Look generators');
      for (const id of ['surprise', 'nonstop', 'ideas']) {
        const el = document.getElementById(id);
        if (el) genDock.appendChild(el);
      }
      if (genDock.children.length) stage.appendChild(genDock);
    }

    // Collapsible wardrobe drawer toggle (only when using the legacy 4-column layout without Focus 3D HUD)
    const seg = hdr && hdr.querySelector('.seg');
    if (hdr && seg && !document.getElementById('inf-wardrobe-toggle') && !document.getElementById('inf-hud-toggle')) {
      const wt = document.createElement('button');
      wt.id = 'inf-wardrobe-toggle';
      wt.type = 'button';
      wt.setAttribute('aria-pressed', 'false');
      wt.textContent = 'Hide wardrobe';
      wt.title = 'Collapse or expand the left wardrobe panels';
      wt.onclick = () => {
        const collapsed = document.body.classList.toggle('inf-wardrobe-collapsed');
        wt.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
        wt.textContent = collapsed ? 'Show wardrobe' : 'Hide wardrobe';
        // Let the Three.js canvas resize cleanly after the grid transition
        window.dispatchEvent(new Event('resize'));
        setTimeout(() => window.dispatchEvent(new Event('resize')), 240);
      };
      seg.insertAdjacentElement('afterend', wt);
    }

    // Keep search bar, filter chips, and shelf title pinned while scrolling parts
    const shelf = document.getElementById('shelf');
    if (shelf && !shelf.querySelector('.inf-shelf-head')) {
      const head = document.createElement('div');
      head.className = 'inf-shelf-head';
      const search = document.getElementById('search');
      const chips = shelf.querySelector(':scope > .chips');
      const title = document.getElementById('shelftitle');
      const note = document.getElementById('shelfnote');
      for (const node of [search, chips, title, note]) {
        if (node && node.parentNode === shelf) head.appendChild(node);
      }
      if (head.children.length) shelf.insertBefore(head, shelf.firstChild);
    }

    const makeBtn = document.getElementById('make');
    if (makeBtn && slotFile) {
      makeBtn.textContent = 'Save to current save';
      makeBtn.title = 'Save this custom NPC build directly into your currently open InfamousGTA6 Editor save (no download needed)';
    }
    const saveBoxH2 = document.querySelector('#savebox .boxhead h2');
    if (saveBoxH2 && slotFile) saveBoxH2.textContent = 'Save to current save';
    const writeBtn = document.getElementById('write');
    if (writeBtn && slotFile) writeBtn.textContent = 'Save to current save';
    // Auto-load the active Studio save into the builder's file input if a save is open
    if (slotFile) {
      setTimeout(async () => {
        try {
          const r = await origFetch('/api/npcbuilder/current-save?file=' + encodeURIComponent(slotFile));
          if (!r.ok) return;
          const j = await r.json();
          if (!j || !j.ok || !j.data) return;
          const binStr = atob(j.data);
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
          const f = new File([bytes], j.name || slotFile, { type: 'application/octet-stream' });
          const dt = new DataTransfer();
          dt.items.add(f);
          // Trigger the builder's drag-and-drop save loader cleanly
          const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
          document.body.dispatchEvent(ev);
          showToast("Loaded your active save (" + (j.name || slotFile) + ") into Infamous's NPC Builder.");
        } catch {}
      }, 900);
    }
  });
})();
</script>
"""


def read_config(cfg):
    cfg = cfg if isinstance(cfg, dict) else {}
    raw = cfg.get(SETTING) if isinstance(cfg.get(SETTING), dict) else {}
    return {
        'npcBuilderUnlocked': bool(raw.get('npcBuilderUnlocked', False)),
        'npcBuilderPath': str(raw.get('npcBuilderPath') or '').strip(),
    }


def _candidate_roots(custom_path=''):
    out = []
    if custom_path:
        out.append(Path(custom_path))
    env_inst = os.environ.get('INFAMOUS_INSTALL_DIR') or ''
    if env_inst:
        p = Path(env_inst)
        out.extend([
            p / 'Custom NPC Builder',
            p / 'Custom-Build',
            p.parent / 'Custom NPC Builder',
            p.parent / 'Custom-Build',
        ])
    # Also check relative to the running Studio folder (portable / dev)
    here = Path(__file__).resolve().parent.parent.parent
    out.extend([
        here / 'Custom NPC Builder',
        here.parent / 'Custom NPC Builder',
        here.parent / 'Custom-Build',
    ])
    if os.name == 'nt':
        local = Path(os.environ.get('LOCALAPPDATA', str(Path.home())))
        out.extend([
            local / 'Programs' / 'InfamousGTA6 Editor' / 'Custom NPC Builder',
            local / 'Programs' / 'InfamousGTA6 Editor' / 'Custom-Build',
        ])
    seen, uniq = set(), []
    for p in out:
        try:
            rp = str(p.resolve())
        except OSError:
            rp = str(p)
        if rp not in seen:
            seen.add(rp)
            uniq.append(p)
    return uniq


def _validate_root(p):
    """Return (builder_root, custom_build_dir) if p is a valid Custom NPC Builder folder, else (None, None)."""
    if not p or not p.is_dir():
        return None, None
    if (p / 'Custom-Build' / 'server.py').is_file():
        return p, p / 'Custom-Build'
    if (p / 'server.py').is_file() and (p / 'web' / 'index.html').is_file():
        return p.parent, p
    return None, None


def locate(cfg):
    fcfg = read_config(cfg)
    for cand in _candidate_roots(fcfg['npcBuilderPath']):
        root, cb = _validate_root(cand)
        if root is not None:
            has_game = (root / 'gta6-extract' / 'sixng_out' / 'clothes2').is_dir()
            return {
                'found': True,
                'root': str(root),
                'customBuild': str(cb),
                'hasGameExtract': has_game,
                'ready': bool(has_game),
            }
    return {'found': False, 'root': '', 'customBuild': '', 'hasGameExtract': False, 'ready': False}


def _port_open(port=PORT):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=0.35):
            return True
    except OSError:
        return False


def public_state(cfg):
    fcfg = read_config(cfg)
    loc = locate(cfg)
    return {
        'npcBuilderUnlocked': fcfg['npcBuilderUnlocked'],
        'npcBuilderPath': fcfg['npcBuilderPath'],
        'found': loc['found'],
        'ready': loc['ready'],
        'running': _port_open(PORT),
        'detectedRoot': loc['root'],
        'hasGameExtract': loc['hasGameExtract'],
    }


def merge_settings(cur, patch):
    if not isinstance(patch, dict):
        raise ValueError('infamousFeatures must be an object')
    out = dict(cur)
    if 'passcode' in patch:
        code = str(patch.get('passcode') or '').strip()
        expected = os.environ.get('INFAMOUS_NPC_PASSCODE', '').strip()
        if not expected or code != expected:
            raise ValueError('Invalid passcode.')
        out['npcBuilderUnlocked'] = True
    if patch.get('lock') is True:
        out['npcBuilderUnlocked'] = False
    if 'npcBuilderPath' in patch:
        p = str(patch.get('npcBuilderPath') or '').strip()
        if p:
            root, _ = _validate_root(Path(p))
            if root is None:
                raise ValueError('That folder does not contain Custom-Build/server.py.')
            out['npcBuilderPath'] = str(root)
        else:
            out['npcBuilderPath'] = ''
    return out


def stop():
    global _PROC, _PROC_ROOT, _PROC_LOG
    with _LOCK:
        if _PROC is not None:
            try:
                _PROC.terminate()
                _PROC.wait(timeout=3)
            except Exception:
                try:
                    _PROC.kill()
                except Exception:
                    pass
            _PROC = None
            _PROC_ROOT = None
        if _PROC_LOG is not None:
            try:
                _PROC_LOG.close()
            except Exception:
                pass
            _PROC_LOG = None


atexit.register(stop)


def _tail_log(log_path):
    try:
        txt = Path(log_path).read_text('utf-8', 'replace').strip()
        if not txt:
            return ''
        lines = [l.strip() for l in txt.splitlines() if l.strip()]
        return ' | '.join(lines[-4:])[:360]
    except Exception:
        return ''


def ensure_running(cfg, timeout=90.0):
    """Ensure local Custom-Build/server.py is running on 127.0.0.1:PORT."""
    global _PROC, _PROC_ROOT, _PROC_LOG
    fcfg = read_config(cfg)
    if not fcfg['npcBuilderUnlocked']:
        raise RuntimeError('Unlock Infamous Features in Settings with the passcode first.')
    if _port_open(PORT):
        return {'ok': True, 'port': PORT, 'alreadyRunning': True}

    loc = locate(cfg)
    if not loc['found']:
        raise RuntimeError(
            'Custom NPC Builder folder not found. Move your "Custom NPC Builder" folder into the '
            'InfamousGTA6 Editor install directory or select it in Settings -> Unlock Infamous Features.'
        )
    if not loc['hasGameExtract']:
        raise RuntimeError(
            'Found Custom-Build at %s, but gta6-extract/sixng_out/clothes2 is missing next to it.' % loc['root']
        )

    root = Path(loc['root'])
    cb = Path(loc['customBuild'])
    py_exe = root / 'runtime' / 'python' / ('python.exe' if os.name == 'nt' else 'python3')
    if not py_exe.is_file():
        py_exe = Path(sys.executable)

    env = {
        k: v for k, v in os.environ.items()
        if not k.upper().startswith(('ELECTRON_', 'CHROME_', 'NODE_', 'PYTHON', 'SAVEGARAGE_', 'INFAMOUS_'))
    }
    env['CUSTOM_BUILD_PORT'] = str(PORT)
    env['PYTHONUTF8'] = '1'
    env['PYTHONDONTWRITEBYTECODE'] = '1'
    node_dir = root / 'runtime' / 'node'
    if node_dir.is_dir():
        env['PATH'] = str(node_dir) + os.pathsep + env.get('PATH', '')

    log_path = cb / 'infamous-npc-server.log'
    flags = NOWIN | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0)
    with _LOCK:
        if not _port_open(PORT):
            if _PROC is not None and _PROC.poll() is not None:
                _PROC = None
            if _PROC is None:
                try:
                    if _PROC_LOG is not None:
                        _PROC_LOG.close()
                except Exception:
                    pass
                _PROC_LOG = open(log_path, 'w', encoding='utf-8', errors='replace')
                _PROC = subprocess.Popen(
                    [str(py_exe), '-u', '-E', '-s', '-B', '-X', 'utf8', 'server.py'],
                    cwd=str(cb),
                    env=env,
                    stdin=subprocess.DEVNULL,
                    stdout=_PROC_LOG,
                    stderr=subprocess.STDOUT,
                    creationflags=flags,
                )
                _PROC_ROOT = str(root)

    deadline = time.monotonic() + float(timeout)
    while time.monotonic() < deadline:
        if _port_open(PORT):
            return {'ok': True, 'port': PORT, 'root': str(root)}
        if _PROC is not None and _PROC.poll() is not None:
            detail = _tail_log(log_path)
            raise RuntimeError(
                'Local Custom NPC Builder server exited (code %s)%s'
                % (_PROC.returncode, (': ' + detail) if detail else '.')
            )
        time.sleep(0.25)
    detail = _tail_log(log_path)
    raise RuntimeError(
        'Local Custom NPC Builder server did not open port %d within %ds%s'
        % (PORT, int(timeout), ('. Last output: ' + detail) if detail else '.')
    )


BRIDGE_CHROME_CSS = r"""
<style id="infamous-studio-chrome">
#inf-npc-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: linear-gradient(135deg, #2b1115, #18090c);
  border: 1px solid #ff4522;
  color: #ffd7c4;
  font-weight: 600;
  padding: 6px 12px;
  margin-right: 2px;
}
#inf-npc-back-btn:hover {
  background: linear-gradient(135deg, #42171d, #240c10);
  color: #ffffff;
}
#inf-npc-toast {
  position: fixed;
  bottom: 18px;
  right: 18px;
  z-index: 99999;
  background: linear-gradient(135deg, #260d10, #120608);
  border: 1px solid #ff4522;
  color: #fff2ec;
  padding: 10px 16px;
  border-radius: 10px;
  box-shadow: 0 8px 28px rgba(0,0,0,0.65), 0 0 16px rgba(255, 59, 31, 0.28);
  font: 600 13px/1.4 var(--text);
  max-width: 420px;
}
</style>
"""

_LOCAL_CUSTOM_THEME = False


def _rewrite_html(raw_bytes):
    global _LOCAL_CUSTOM_THEME
    html = raw_bytes.decode('utf-8', 'replace')
    # If the user's local Custom-Build/web/index.html already includes our custom HUD layout,
    # respect their local style.css and backdrop.svg so future local edits always take effect.
    has_local_layout = ('id="inf-hud-v2"' in html) or ('id="inf-stage-gen"' in html)
    _LOCAL_CUSTOM_THEME = has_local_layout
    html = html.replace('<title>XENO Custom Build</title>', "<title>Infamous's NPC Builder</title>")
    html = html.replace("<title>Infamous's Custom NPC Builder</title>", "<title>Infamous's NPC Builder</title>")
    html = html.replace('<h1><span>XENO</span> Custom Build</h1>', "<h1><span>INFAMOUS'S</span> NPC Builder</h1>")
    html = html.replace("<h1><span>INFAMOUS'S</span> Custom NPC Builder</h1>", "<h1><span>INFAMOUS'S</span> NPC Builder</h1>")
    html = html.replace('XENO Custom Build', "Infamous's NPC Builder")
    html = html.replace("Infamous's Custom NPC Builder", "Infamous's NPC Builder")
    # Prefix static asset links cleanly so they load through /npcbuilder/
    html = html.replace('href="/web/', 'href="/npcbuilder/web/')
    html = html.replace('src="/web/', 'src="/npcbuilder/web/')
    html = html.replace('"/web/vendor/', '"/npcbuilder/web/vendor/')
    inject = (BRIDGE_CHROME_CSS if has_local_layout else DEMONIC_CSS) + BRIDGE_JS
    if '</head>' in html:
        html = html.replace('</head>', inject + '\n</head>', 1)
    else:
        html = inject + html
    return html.encode('utf-8')


def proxy_request(subpath, *, method='GET', body=None, content_type=None, query=''):
    """Forward a request to 127.0.0.1:PORT and return (status, ctype, raw_bytes)."""
    rel = subpath if subpath.startswith('/') else '/' + subpath
    if method == 'GET' and rel in ('/web/backdrop.svg', '/backdrop.svg') and not _LOCAL_CUSTOM_THEME:
        return 200, 'image/svg+xml; charset=utf-8', RITUAL_BACKDROP_SVG.encode('utf-8')
    target = 'http://127.0.0.1:%d%s%s' % (PORT, rel, ('?' + query) if query else '')
    hdrs = {'Host': '127.0.0.1:%d' % PORT, 'X-Builder': '1'}
    if content_type:
        hdrs['Content-Type'] = content_type
    req = urllib.request.Request(target, data=body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120.0) as resp:
            raw = resp.read()
            ctype = resp.headers.get('Content-Type') or 'application/octet-stream'
            if rel in ('/', '/web/index.html') or ctype.startswith('text/html'):
                raw = _rewrite_html(raw)
                ctype = 'text/html; charset=utf-8'
            return resp.status, ctype, raw
    except urllib.error.HTTPError as e:
        raw = e.read() if hasattr(e, 'read') else b''
        ctype = (e.headers.get('Content-Type') if e.headers else None) or 'application/json'
        return e.code, ctype, raw
    except (urllib.error.URLError, OSError) as e:
        return 502, 'application/json', ('{"error":"Local Custom NPC Builder is not reachable: %s"}' % str(e)).encode('utf-8')
