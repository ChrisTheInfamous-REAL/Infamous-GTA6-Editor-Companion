// Checks InfamousJB payloads against the official GitHub releases.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { LIST_URL, CATALOG, missing } = require('./jb_catalog.cjs');

const MAX_PAYLOAD = 64 * 1024 * 1024;
const CACHE_MS = 60 * 60 * 1000;

// Payloads recognised by file name. "asset" is the release file that "Get latest" downloads.
const KNOWN = [
  { match: /^garlic[-_ ]?worker(?!.*ps4)/i, sources: [['earthonion/garlic-worker', /^garlic-worker-ps5\.elf$/]] },
  { match: /^garlic[-_ ]?savemgr/i, sources: [['earthonion/garlic-savemgr', /^garlic-savemgr\.elf$/]] },
  { match: /^nanodns(?!.*ps4)/i, sources: [['drakmor/nanoDNS', /^nanodns\.elf$/]] },
  { match: /^elfldr(?!.*ps4)/i, sources: [['ps5-payload-dev/elfldr', /^elfldr-ps5\.elf$/]] },
  { match: /^klogsrv(?!.*ps4)/i, sources: [['ps5-payload-dev/klogsrv', /^klogsrv-ps5\.elf$/]] },
  ...CATALOG,
];

function createUpdateChecker(fetcher) {
  const cache = new Map();

  async function releases(repo) {
    const hit = cache.get(repo);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.list;
    const response = await fetcher(`https://api.github.com/repos/${repo}/releases?per_page=100`,
      { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'InfamousGTA6-Editor' }, signal: AbortSignal.timeout(15000) });
    if (response.status === 403 || response.status === 429) throw new Error('GitHub is limiting update checks. Try again in an hour.');
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${repo}.`);
    const list = (await response.json()).filter(release => !release.draft);
    cache.set(repo, { at: Date.now(), list });
    return list;
  }

  const latestOf = list => list.find(release => !release.prerelease);
  const assetOf = (release, pattern) => {
    for (const one of [pattern].flat()) {
      const found = release?.assets.find(asset => one.test(asset.name));
      if (found) return found;
    }
    return undefined;
  };

  // The 14.42 list's own copy of a payload, for the builds its projects do not release.
  async function mirrored(id) {
    let hit = cache.get(LIST_URL);
    if (!hit || Date.now() - hit.at >= CACHE_MS) {
      const response = await fetcher(LIST_URL, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`The payload list answered ${response.status}.`);
      hit = { at: Date.now(), list: (await response.json()).payloads || [] };
      cache.set(LIST_URL, hit);
    }
    const entry = hit.list.find(item => item.id === id);
    if (!entry || !/^[0-9a-f]{64}$/i.test(entry.checksum)) throw new Error('The payload list has no checked download for this.');
    return { version: entry.version, download: { mirror: true, url: entry.url, digest: `sha256:${entry.checksum.toLowerCase()}` } };
  }

  async function identify(name, file) {
    const known = KNOWN.find(item => item.match.test(name));
    if (!known) return { state: 'untracked', note: 'No update source for this file.' };
    const digest = `sha256:${crypto.createHash('sha256').update(await fs.promises.readFile(file)).digest('hex')}`;
    const mirror = known.mirror ? await mirrored(known.id) : null;
    if (mirror && mirror.download.digest === digest) return { state: 'current', note: `Up to date (${mirror.version}, 14.42 list)` };
    const sources = [];
    for (const [repo, pattern] of known.sources) sources.push({ repo, pattern, list: await releases(repo) });
    for (const { repo, pattern, list } of sources) {
      const release = list.find(item => item.assets.some(asset => asset.digest === digest));
      if (!release) continue;
      const latest = latestOf(list), asset = assetOf(latest, pattern);
      if (!latest || release === latest || release.prerelease && release.published_at > latest.published_at) {
        return { state: 'current', note: `Up to date (${release.tag_name})` };
      }
      return { state: 'outdated', note: `Outdated: you have ${release.tag_name}, latest is ${latest.tag_name}`,
        latest: latest.tag_name, download: asset && { repo, url: asset.browser_download_url, digest: asset.digest } };
    }
    if (mirror) return { state: 'unknown', note: `Version not recognised. The 14.42 list has ${mirror.version}`,
      latest: mirror.version, download: mirror.download };
    const newest = sources.map(({ repo, pattern, list }) => ({ repo, latest: latestOf(list), asset: assetOf(latestOf(list), pattern) }))
      .filter(item => item.latest);
    // With two possible projects, replacing an unrecognised file could swap one for the other.
    const only = sources.length === 1 && newest[0];
    return { state: 'unknown', note: `Version not recognised. Latest is ${newest.map(item => `${item.repo.split('/')[1]} ${item.latest.tag_name}`).join(' or ')}`,
      latest: only ? only.latest.tag_name : undefined,
      download: only && only.asset ? { repo: only.repo, url: only.asset.browser_download_url, digest: only.asset.digest } : undefined };
  }

  // One failed source must not hide the results for the others.
  async function check(items) {
    const results = {};
    // Payloads included with the app are updated by app updates, so they get no note.
    for (const item of items.filter(entry => !entry.bundled)) {
      try { results[item.id] = await identify(item.name, item.file); }
      catch (error) { results[item.id] = { state: 'error', note: `Could not check: ${error.message}` }; }
    }
    return results;
  }

  async function fetchAsset(download) {
    const url = new URL(download.url);
    const allowed = download.mirror
      ? url.protocol === 'https:' && url.hostname === 'thehuskinator.github.io' && url.pathname.startsWith('/ps5-1442-payloads/payloads/')
      : download.url.startsWith(`https://github.com/${download.repo}/releases/download/`);
    if (!allowed) throw new Error('Unexpected download address.');
    const response = await fetcher(download.url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`The download failed (${response.status}).`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_PAYLOAD || bytes.toString('latin1', 0, 4) !== '\x7fELF') throw new Error('The download is not a PS5 payload.');
    if (`sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}` !== download.digest) {
      throw new Error('The download does not match the checksum GitHub lists for it.');
    }
    return bytes;
  }

  // First copy of the worker, when the library has none.
  async function fetchGarlicWorker(file) {
    const [repo, pattern] = KNOWN[0].sources[0];
    const asset = assetOf(latestOf(await releases(repo)), pattern);
    if (!asset) throw new Error('There is no download for GarlicWorker.');
    const bytes = await fetchAsset({ repo, url: asset.browser_download_url, digest: asset.digest });
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, bytes);
  }

  // First copy of Garlic SaveMgr, when the library has none.
  async function fetchGarlicSaveMgr(file) {
    const [repo, pattern] = KNOWN[1].sources[0];
    const asset = assetOf(latestOf(await releases(repo)), pattern);
    if (!asset) throw new Error('There is no download for Garlic SaveMgr.');
    const bytes = await fetchAsset({ repo, url: asset.browser_download_url, digest: asset.digest });
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, bytes);
  }

  // Replaces a library file with the official release, keeping the old one beside it.
  async function update(item) {
    const { download } = await identify(item.name, item.file);
    if (!download) throw new Error('There is no download for this payload.');
    const bytes = await fetchAsset(download);
    await fs.promises.writeFile(`${item.file}.new`, bytes);
    await fs.promises.copyFile(item.file, `${item.file}.old`);
    await fs.promises.rename(`${item.file}.new`, item.file);
  }

  // Adds each payload of the 14.42 set that the library lacks. One failure does not stop the others.
  async function addMissing(directory, names) {
    const added = [], failed = [];
    for (const entry of missing(names)) {
      try {
        let download;
        if (entry.mirror) ({ download } = await mirrored(entry.id));
        else {
          const [repo, pattern] = entry.sources[0];
          const asset = assetOf(latestOf(await releases(repo)), pattern);
          if (!asset?.digest) throw new Error('No checked download in the latest release.');
          download = { repo, url: asset.browser_download_url, digest: asset.digest };
        }
        const bytes = await fetchAsset(download);
        await fs.promises.mkdir(directory, { recursive: true });
        await fs.promises.writeFile(path.join(directory, entry.file), bytes, { flag: 'wx' });
        added.push(entry.file);
      } catch (error) { failed.push(`${entry.file}: ${error.message}`); }
    }
    return { added, failed };
  }

  return { check, update, addMissing, fetchGarlicWorker, fetchGarlicSaveMgr };
}

module.exports = { createUpdateChecker };
