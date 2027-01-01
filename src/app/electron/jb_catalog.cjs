// The PS5 14.42 payload set, and how the payload list is arranged.
const fs = require('node:fs');
const path = require('node:path');

// The list the set comes from. Only entries marked "mirror" are downloaded through it: their builds are not on the
// project's own releases.
const LIST_URL = 'https://thehuskinator.github.io/ps5-1442-payloads/payloads.json';

// "match" recognises a library file; "file" is the name a new copy is saved under. When a source has several file
// patterns, the first one the release has is used.
const CATALOG = [
  { id: 'kstuff', file: 'kstuff.elf', match: /^kstuff/i, category: 'Core',
    sources: [['Fenix46/kstuff-ng-14.xx', /^kstuff\.elf$/], ['EchoStretch/kstuff-lite', /^kstuff\.elf$/], ['EchoStretch/kstuff', /^kstuff\.elf$/]] },
  { id: 'aniketoshen', file: 'AniketosHEN.elf', match: /^aniketos/i, category: 'Core', sources: [['Andrew-dll/AniketosHEN_2.0', /^AniketosHEN\.elf$/i]] },
  { id: 'elnino-autoloader', file: 'elnino-autoloader.elf', match: /^(eymenhuda-)?elnino/i, category: 'Core', sources: [['eymenhuda/elnino-autoloader', /elninoautoloader\.elf$/i]] },
  { id: 'shadowmountplus', file: 'shadowmountplus.elf', match: /^shadowmount/i, category: 'Mounting', mirror: true, sources: [['drakmor/ShadowMountPlus', /^shadowmountplus\.elf$/i]] },
  { id: 'ftpsrv', file: 'ftpsrv-ps5.elf', match: /^ftpsrv(?!.*ps4)/i, category: 'Networking', sources: [['ps5-payload-dev/ftpsrv', /^ftpsrv-ps5\.elf$/]] },
  { id: 'ps5upload', file: 'ps5upload.elf', match: /^ps5upload/i, category: 'Networking', sources: [['phantomptr/ps5upload', /^ps5upload-[\d.]+\.elf$/]] },
  { id: 'discord-ng', file: 'ps5-discord-ng.elf', match: /^ps5-discord/i, category: 'Networking', sources: [['geodox/ps5-discord-ng', /^ps5-discord-ng\.elf$/]] },
  { id: 'vicetuner', file: 'ViceTuner.elf', match: /^vicetuner/i, category: 'Game Mods', sources: [['HSgod/ViceTuner', /^ViceTuner.*\.elf$/i]] },
  { id: 'map-by-tzc', file: 'map_1442.elf', match: /^map_\d{4}/i, category: 'Game Mods', sources: [['re4re43/map', [/^map_1442_v\d+\.elf$/, /^map_1442\.elf$/]]] },
  { id: 'vi-modloader', file: 'vimodloader.elf', match: /^vimodloader/i, category: 'Game Mods', sources: [['flashierpeak/VIModLoader', /^VImodloader.*\.elf$/i]] },
  { id: 'openleonida-menu', file: 'openleonida-menu.elf', match: /^openleonida/i, category: 'Game Mods', sources: [['jamesst20/OpenLeonidaMenu', /^OpenLeonidaMenu.*\.elf$/i]] },
  { id: 'leonida-ee', file: 'leonida-ee.elf', match: /^leonida[-_ ]?(ee(?![a-z])|enhanced)/i, category: 'Game Mods', sources: [['lowbit/leonida-enhanced-edition', /^leonida-ee\.elf$/i]] },
  { id: 'hearbridge', file: 'HearBridge.elf', match: /^hearbridge/i, category: 'Utilities', sources: [['X-F1REBALL-X/HearBridge-PS5', /^HearBridge-[\d.]+\.elf$/]] },
  { id: 'dump-forge', file: 'ps5-dump-forge.elf', match: /^ps5-dump-forge/i, category: 'Utilities', sources: [['quer3q/ps5-dump-forge', /^ps5-dump-forge-[\d.]+-ps5\.elf$/]] },
  { id: 'ps5-dev-dumper', file: 'ps5-dev-dumper.elf', match: /^ps5-dev-dumper/i, category: 'Utilities', sources: [['geodox/ps5-dev-dumper', /^ps5-dev-dumper\.elf$/]] },
  { id: 'ps5-app-dumper', file: 'ps5-app-dumper.elf', match: /^ps5-app-dumper/i, category: 'Utilities', mirror: true, sources: [] },
  { id: 'ps5debug-ng', file: 'ps5debug-NG.elf', match: /^ps5debug/i, category: 'Debug', sources: [['Pharaoh2k/ps5debug-NG', /^ps5debug-NG.*\.elf$/i]] },
];

const GROUPS = ['Favourites', 'Included with the app', 'Core', 'Mounting', 'Networking', 'Game Mods', 'Utilities', 'Debug', 'Other'];

const missing = names => CATALOG.filter(entry => !names.some(name => entry.match.test(name)));

// ---- Layout: the user's order, groups and favourites, kept beside the library ----
function readLayout(directory) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(path.join(directory, 'layout.json'), 'utf8')) || {}; } catch { /* none yet */ }
  const strings = value => Array.isArray(value) ? value.filter(item => typeof item === 'string').slice(0, 500) : [];
  const groups = Object.fromEntries(Object.entries(saved.groups || {}).filter(([, group]) => GROUPS.includes(group)));
  return { order: strings(saved.order), pinned: strings(saved.pinned), closed: strings(saved.closed), groups };
}

function writeLayout(directory, layout) {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'layout.json'), JSON.stringify(layout));
}

const homeGroup = item => item.bundled ? 'Included with the app' : CATALOG.find(entry => entry.match.test(item.name))?.category || 'Other';

// Items in the order shown, which is also the order the startup set is sent in.
function arrange(items, layout) {
  const place = item => {
    const at = layout.order.indexOf(item.id);
    if (at >= 0) return at;
    const known = CATALOG.findIndex(entry => entry.match.test(item.name));
    return layout.order.length + (known >= 0 ? known : CATALOG.length);
  };
  return items.map(item => {
    const pinned = layout.pinned.includes(item.id), group = layout.groups[item.id] || homeGroup(item);
    return { ...item, pinned, group: pinned ? 'Favourites' : group, homeGroup: group, closed: layout.closed.includes(pinned ? 'Favourites' : group) };
  }).sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || place(a) - place(b));
}

// One change from the page: pin, group, move (up or down within its group) or open/close a group.
function changeLayout(layout, items, change) {
  const shown = arrange(items, layout);
  const next = { order: shown.map(item => item.id), pinned: [...layout.pinned], closed: [...layout.closed], groups: { ...layout.groups } };
  const toggle = (list, value, on) => [...list.filter(entry => entry !== value), ...(on ? [value] : [])];
  if (change?.type === 'close' && GROUPS.includes(change.group)) return { ...next, closed: toggle(next.closed, change.group, change.value === true) };
  const item = shown.find(entry => entry.id === change?.id);
  if (!item) throw new Error('Choose a payload from the list.');
  if (change.type === 'pin') next.pinned = toggle(next.pinned, item.id, change.value === true);
  else if (change.type === 'group' && GROUPS.includes(change.value) && change.value !== 'Favourites') next.groups[item.id] = change.value;
  else if (change.type === 'move' && (change.value === -1 || change.value === 1)) {
    const peers = shown.filter(entry => entry.group === item.group);
    const other = peers[peers.indexOf(item) + change.value];
    if (other) {
      const a = next.order.indexOf(item.id), b = next.order.indexOf(other.id);
      [next.order[a], next.order[b]] = [next.order[b], next.order[a]];
    }
  } else throw new Error('That change is not supported.');
  return next;
}

module.exports = { LIST_URL, CATALOG, GROUPS, missing, readLayout, writeLayout, arrange, changeLayout };
