const fs = require('node:fs');
const path = require('node:path');
const { dataDir } = require('./paths.cjs');

const titles = new Map();

for (const filename of ['PS5_Titles.tsv', 'PS4_Titles.tsv']) {
  const contents = fs.readFileSync(path.join(dataDir, filename), 'utf8');
  for (const line of contents.split(/\r?\n/).slice(1)) {
    const [titleId, , name] = line.split('\t', 3);
    if (titleId && name) titles.set(titleId.split('_', 1)[0].toUpperCase(), name);
  }
}

function titleName(titleId) {
  return titles.get(String(titleId || '').toUpperCase()) || 'Unknown title';
}

function searchTitles(query, limit = 12) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const results = [];
  for (const [id, name] of titles.entries()) {
    if (!/^(PPSA|CUSA)\d{5}$/.test(id)) continue;
    if (id.toLowerCase().includes(q) || name.toLowerCase().includes(q)) {
      results.push({ title_id: id, name, platform: id.startsWith('PPSA') ? 'ps5' : 'ps4' });
      if (results.length >= limit) break;
    }
  }
  return results;
}

module.exports = { titleName, searchTitles };
