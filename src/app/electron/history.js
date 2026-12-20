// History page: the last downloads and uploads (transfer_watch.cjs keeps them
// in transfer-history.json, without IP address, console ID, account ID or
// file path), with totals, the most frequent errors and a filter.
(function (root) {
  'use strict';
  const uiText = (source, ...values) => (root.GarlicI18n ? root.GarlicI18n.t(source, ...values)
    : Array.isArray(source) ? source.reduce((text, part, index) => text + part + (index < values.length ? values[index] : ''), '') : source);

  const TITLES = {
    'download:done': () => uiText('Download'),
    'upload:done': () => uiText('Upload'),
    'download:error': () => uiText('Download failed'),
    'upload:error': () => uiText('Upload failed'),
    'download:stopped': () => uiText('Download stopped'),
    'upload:stopped': () => uiText('Upload stopped'),
  };

  // Function = Readable Size
  function readableSize(bytes) {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Number(bytes) || 0;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  }

  // Function = Duration
  function duration(seconds) {
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    if (value < 60) return uiText`${value} s`;
    const minutes = Math.floor(value / 60);
    if (minutes < 60) return uiText`${minutes} min ${value % 60} s`;
    return uiText`${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  }

  // Function = History Item
  function historyItem(entry, document = root.document, language = document.documentElement.lang || 'en') {
    const item = document.createElement('li');
    item.className = 'history-item';
    item.dataset.kind = entry.kind === 'upload' ? 'upload' : 'download';
    item.dataset.outcome = ['done', 'error', 'stopped'].includes(entry.outcome) ? entry.outcome : 'done';
    const head = document.createElement('div');
    head.className = 'history-head';
    const title = document.createElement('strong');
    title.textContent = TITLES[`${item.dataset.kind}:${item.dataset.outcome}`]();
    const when = document.createElement('time');
    const date = new Date(entry.finished || entry.started || 0);
    if (!Number.isNaN(date.getTime())) {
      when.dateTime = date.toISOString();
      try {
        when.textContent = date.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' });
      } catch {
        when.textContent = date.toLocaleString();
      }
    }
    head.append(title, when);
    const facts = document.createElement('p');
    facts.className = 'history-facts';
    const parts = [uiText`${Number(entry.count) || 0} save(s)`];
    if (Number(entry.bytes) > 0) parts.push(readableSize(entry.bytes));
    parts.push(duration(entry.seconds));
    facts.textContent = parts.join(' · ');
    item.append(head, facts);
    // PS5 name and PS5 user, blurred by YouTube mode like the other names.
    const where = [entry.consoleName, entry.userName].filter(Boolean).join(' · ');
    if (where) {
      const place = document.createElement('p');
      place.className = 'history-place';
      place.dataset.youtubePrivate = '';
      place.textContent = where;
      item.append(place);
    }
    const names = Array.isArray(entry.names) ? entry.names.filter(Boolean) : [];
    if (names.length) {
      const list = document.createElement('p');
      list.className = 'history-names';
      const shown = names.slice(0, 5).join(', ');
      list.textContent = names.length > 5 ? uiText`${shown} and ${names.length - 5} more` : shown;
      item.append(list);
    }
    if (item.dataset.outcome !== 'done' && entry.message) {
      const reason = document.createElement('p');
      reason.className = 'history-reason';
      reason.textContent = uiText(entry.message);
      item.append(reason);
    }
    item.dataset.search = [...names, entry.consoleName, entry.userName].filter(Boolean).join(' ').toLowerCase();
    return item;
  }

  // Function = History Filter
  // Text (game, PS5 or user name) and kind; returns how many items show.
  function filterHistory(list, { query = '', kind = 'all' } = {}) {
    const needle = String(query).trim().toLowerCase();
    let shown = 0;
    for (const item of list.children) {
      const keep = (kind === 'all' || item.dataset.kind === kind) && (!needle || (item.dataset.search || '').includes(needle));
      item.hidden = !keep;
      if (keep) shown++;
    }
    return shown;
  }

  function formatTimestamp(ms, language = 'en') {
    if (!ms) return '';
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return '';
    try {
      return date.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return date.toLocaleString();
    }
  }

  // Function = History Statistics
  // Totals of the history and its three most frequent errors (with last-seen timestamp & kind).
  function historyStats(entries) {
    const finished = entries.filter(entry => ['done', 'error'].includes(entry.outcome));
    const done = entries.filter(entry => entry.outcome === 'done');
    const errors = new Map();
    for (const entry of entries) {
      if (entry.outcome !== 'error') continue;
      const key = String(entry.message || 'Unknown error');
      const text = uiText(key);
      const ts = Number(entry.finished || entry.started || 0) || 0;
      const kind = entry.kind === 'upload' ? 'upload' : 'download';
      const item = errors.get(key) || { title: text.length > 110 ? `${text.slice(0, 107).trimEnd()}…` : text, full: text, count: 0, lastAt: 0, lastKind: kind };
      item.count++;
      if (ts >= item.lastAt) {
        item.lastAt = ts;
        item.lastKind = kind;
      }
      errors.set(key, item);
    }
    return {
      transfers: entries.length,
      saves: done.reduce((sum, entry) => sum + (Number(entry.count) || 0), 0),
      bytes: done.reduce((sum, entry) => sum + (Number(entry.bytes) || 0), 0),
      success: finished.length ? Math.round(done.length * 100 / finished.length) : 0,
      latestOutcome: entries[0]?.outcome || null,
      errors: [...errors.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, 3),
    };
  }

  function renderStats(entries, document = root.document) {
    const box = document.getElementById('historyStats');
    if (!box) return;
    box.hidden = entries.length === 0;
    const stats = historyStats(entries);
    const set = (id, text) => { const node = document.getElementById(id); if (node) node.textContent = text; };
    set('historyStatTransfers', String(stats.transfers));
    set('historyStatSize', readableSize(stats.bytes));
    set('historyStatSuccess', `${stats.success} %`);
    set('historyStatSaves', String(stats.saves));
    const errorBox = document.getElementById('historyStatErrors');
    const list = document.getElementById('historyStatErrorList');
    if (!errorBox || !list) return;
    errorBox.hidden = stats.errors.length === 0;
    const label = errorBox.querySelector('.history-stat-label');
    if (label) {
      label.textContent = stats.latestOutcome === 'done'
        ? uiText('Past errors (all-time · latest transfer succeeded)')
        : uiText('Most frequent errors (all-time)');
    }
    const language = document.documentElement?.lang || 'en';
    list.replaceChildren(...stats.errors.map(error => {
      const item = document.createElement('li');
      const kindLabel = error.lastKind === 'upload' ? uiText('Upload') : uiText('Download');
      const whenText = formatTimestamp(error.lastAt, language);
      const meta = whenText ? `${error.count}× · Last: ${kindLabel} · ${whenText}` : `${error.count}× · ${kindLabel}`;
      item.textContent = `${error.title} (${meta})`;
      if (error.full !== error.title) item.title = error.full;
      return item;
    }));
  }

  // Function = Confirm
  async function confirmClear(message) {
    if (typeof root.confirmAction === 'function') return root.confirmAction(message);
    return root.saveTransfer?.confirm ? await root.saveTransfer.confirm(message) === true : false;
  }

  // Function = History Page
  function wireHistory(api = root.saveTransfer, document = root.document, confirm = confirmClear) {
    const list = document.getElementById('historyList');
    const empty = document.getElementById('historyEmpty');
    const summary = document.getElementById('historySummary');
    const clear = document.getElementById('historyClearBtn');
    if (!api?.history || !list || list.dataset.wired) return false;
    list.dataset.wired = '1';
    const search = document.getElementById('historySearch');
    const kind = document.getElementById('historyKind');
    const noMatch = document.getElementById('historyNoMatch');
    const applyFilter = () => {
      const shown = filterHistory(list, { query: search?.value || '', kind: kind?.value || 'all' });
      if (noMatch) noMatch.hidden = shown > 0 || list.childElementCount === 0;
    };
    search?.addEventListener('input', applyFilter);
    kind?.addEventListener('change', applyFilter);
    const render = entries => {
      list.replaceChildren(...entries.map(entry => historyItem(entry, document)));
      empty.hidden = entries.length > 0;
      clear.disabled = entries.length === 0;
      const saves = entries.filter(entry => entry.outcome === 'done').reduce((sum, entry) => sum + (Number(entry.count) || 0), 0);
      summary.textContent = entries.length ? uiText`${entries.length} transfer(s), ${saves} save(s) moved.` : '';
      renderStats(entries, document);
      applyFilter();
    };
    const show = async () => {
      try {
        const entries = await api.history();
        render(Array.isArray(entries) ? entries : []);
      } catch {
        render([]);
      }
    };
    clear.addEventListener('click', async () => {
      if (!await confirm(uiText('Clear the transfer history? Your saves are not touched.'))) return;
      await api.clearHistory();
      render([]);
    });
    document.querySelector('[data-page="history"]')?.addEventListener('click', () => { void show(); });
    // A transfer that ends while the page is open shows up at once.
    api.onEvent?.(event => {
      if (!['done', 'error', 'status'].includes(event?.type)) return;
      if (!document.getElementById('historyPage')?.hidden) setTimeout(() => { void show(); }, 300);
    });
    void show();
    return true;
  }

  const api = { historyItem, filterHistory, historyStats, wireHistory, readableSize, duration };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root?.document) {
    root.GarlicHistory = api;
    const start = () => wireHistory();
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
