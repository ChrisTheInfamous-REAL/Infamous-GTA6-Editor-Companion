// Checks InfamousJB payloads against the official GitHub releases.
const fs = require('node:fs');
const crypto = require('node:crypto');

const MAX_PAYLOAD = 64 * 1024 * 1024;
const CACHE_MS = 60 * 60 * 1000;

// Payloads recognised by file name. "asset" is the release file that "Get latest" downloads.
const KNOWN = [
  { match: /^garlic[-_ ]?worker(?!.*ps4)/i, sources: [['earthonion/garlic-worker', /^garlic-worker-ps5\.elf$/]] },
  { match: /^ftpsrv(?!.*ps4)/i, sources: [['ps5-payload-dev/ftpsrv', /^ftpsrv-ps5\.elf$/]] },
  { match: /^nanodns(?!.*ps4)/i, sources: [['drakmor/nanoDNS', /^nanodns\.elf$/]] },
  { match: /^kstuff/i, sources: [['EchoStretch/kstuff-lite', /^kstuff\.elf$/], ['EchoStretch/kstuff', /^kstuff\.elf$/]] },
  { match: /^shadowmount/i, sources: [['drakmor/ShadowMountPlus', /^shadowmountplus\.elf$/i]] },
  { match: /^elfldr(?!.*ps4)/i, sources: [['ps5-payload-dev/elfldr', /^elfldr-ps5\.elf$/]] },
  { match: /^klogsrv(?!.*ps4)/i, sources: [['ps5-payload-dev/klogsrv', /^klogsrv-ps5\.elf$/]] },
];

// The upstream release each included payload was built from.
const BUNDLED = {
  'builtin:helper': ['earthonion/GarlicTransfer', 'v0.4.32'],
  'builtin:ftp': ['ps5-payload-dev/ftpsrv', 'v0.23'],
  'builtin:nanodns': ['drakmor/nanoDNS', '0.4a'],
};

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
  const assetOf = (release, pattern) => release?.assets.find(asset => pattern.test(asset.name));

  async function identify(name, file) {
    const known = KNOWN.find(item => item.match.test(name));
    if (!known) return { state: 'untracked', note: 'No update source for this file.' };
    const digest = `sha256:${crypto.createHash('sha256').update(await fs.promises.readFile(file)).digest('hex')}`;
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
    const newest = sources.map(({ repo, pattern, list }) => ({ repo, latest: latestOf(list), asset: assetOf(latestOf(list), pattern) }))
      .filter(item => item.latest);
    // With two possible projects, replacing an unrecognised file could swap one for the other.
    const only = sources.length === 1 && newest[0];
    return { state: 'unknown', note: `Version not recognised. Latest is ${newest.map(item => `${item.repo.split('/')[1]} ${item.latest.tag_name}`).join(' or ')}`,
      latest: only ? only.latest.tag_name : undefined,
      download: only && only.asset ? { repo: only.repo, url: only.asset.browser_download_url, digest: only.asset.digest } : undefined };
  }

  async function bundled(id) {
    const [repo, built] = BUNDLED[id];
    const latest = latestOf(await releases(repo))?.tag_name;
    return !latest || latest === built ? { state: 'current', note: `Up to date (based on ${built})` }
      : { state: 'app', note: `Based on ${built}; ${repo.split('/')[1]} ${latest} is out. Needs an app update.` };
  }

  // One failed source must not hide the results for the others.
  async function check(items) {
    const results = {};
    for (const item of items) {
      try { results[item.id] = item.bundled ? await bundled(item.id) : await identify(item.name, item.file); }
      catch (error) { results[item.id] = { state: 'error', note: `Could not check: ${error.message}` }; }
    }
    return results;
  }

  // Replaces a library file with the official release, keeping the old one beside it.
  async function update(item) {
    const { download } = await identify(item.name, item.file);
    if (!download) throw new Error('There is no download for this payload.');
    if (!download.url.startsWith(`https://github.com/${download.repo}/releases/download/`)) throw new Error('Unexpected download address.');
    const response = await fetcher(download.url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`The download failed (${response.status}).`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_PAYLOAD || bytes.toString('latin1', 0, 4) !== '\x7fELF') throw new Error('The download is not a PS5 payload.');
    if (`sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}` !== download.digest) {
      throw new Error('The download does not match the checksum GitHub lists for it.');
    }
    await fs.promises.writeFile(`${item.file}.new`, bytes);
    await fs.promises.copyFile(item.file, `${item.file}.old`);
    await fs.promises.rename(`${item.file}.new`, item.file);
  }

  return { check, update };
}

module.exports = { createUpdateChecker };
