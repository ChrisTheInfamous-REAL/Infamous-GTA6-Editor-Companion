// Transfer history, taskbar progress and the end-of-transfer notification.
//
// The main process tells this module when a download or an upload starts and
// passes every transfer event it sends to the window. It keeps:
// - the taskbar progress (Windows taskbar button, Linux launcher, macOS dock);
// - a desktop notification when a transfer ends while the window is not in
//   front, so a long upload can run in the background;
// - a short history of finished transfers in history.json (no IP address,
//   console ID, account ID or file path is written there).
const fs = require('node:fs');
const path = require('node:path');

const HISTORY_LIMIT = 200;
const NAME_LIMIT = 50;
const STOPPED = 'Transfer stopped.';

// Function = Clean Text
function cleanText(value, limit = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, limit);
}

// Function = History Store
function createHistoryStore(file, { fsModule = fs, limit = HISTORY_LIMIT } = {}) {
  function list() {
    try {
      const data = JSON.parse(fsModule.readFileSync(file, 'utf8'));
      return Array.isArray(data?.entries) ? data.entries.filter(entry => entry && typeof entry === 'object') : [];
    } catch {
      return [];
    }
  }
  function write(entries) {
    fsModule.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fsModule.writeFileSync(temporary, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
    fsModule.renameSync(temporary, file);
  }
  function add(entry) {
    const entries = [entry, ...list()].slice(0, limit);
    write(entries);
    return entries;
  }
  function clear() {
    try {
      fsModule.rmSync(file, { force: true });
    } catch {
      write([]);
    }
  }
  return { file, list, add, clear };
}

// Function = Summary Line
// "[summary] upload done: 3 saves, 12.4 MB in 42 s (295 KB/s)" for the log.
function summaryLine(entry) {
  const megabytes = (entry.bytes || 0) / 1048576;
  const size = megabytes >= 0.1 ? `${megabytes.toFixed(1)} MB` : `${Math.round((entry.bytes || 0) / 1024)} KB`;
  const speed = entry.seconds > 0 && entry.bytes > 0 ? ` (${Math.round(entry.bytes / 1024 / entry.seconds)} KB/s)` : '';
  return `[summary] ${entry.kind} ${entry.outcome}: ${entry.count} save(s), ${size} in ${entry.seconds} s${speed}`;
}

// Function = Transfer Watch
// `window()` returns the BrowserWindow (or null); `notify({ title, body })`
// shows a notification; `t(english)` translates a sentence.
function createTransferWatch({ history, window = () => null, notify = () => {}, t = value => value,
  now = () => Date.now(), onError = () => {}, onSummary = () => {}, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let current = null;
  let errorTimer = null;
  const names = new Map();

  function win() {
    const value = window();
    return value && !value.isDestroyed?.() ? value : null;
  }
  function setProgress(value, options) {
    const target = win();
    if (!target?.setProgressBar) return;
    try {
      if (options) target.setProgressBar(value, options);
      else target.setProgressBar(value);
    } catch (error) {
      onError(error);
    }
  }
  function clearProgress() {
    if (errorTimer) clearTimer(errorTimer);
    errorTimer = null;
    setProgress(-1);
  }

  // Function = Begin
  // kind: 'download' | 'upload'. names: save names already known (upload).
  // consoleName / userName: the names shown in the app (no address or ID).
  function begin(kind, { names: saveNames = [], count = 0, consoleName = '', userName = '' } = {}) {
    clearProgress();
    current = { kind, started: now(), count: Math.max(0, Number(count) || 0), bytes: 0,
      names: saveNames.map(name => cleanText(name, 120)).filter(Boolean).slice(0, NAME_LIMIT), fileBytes: new Map(),
      consoleName: cleanText(consoleName, 80), userName: cleanText(userName, 80) };
    if (kind === 'upload') setProgress(2, { mode: 'indeterminate' });
  }

  function record(outcome, message) {
    const session = current;
    current = null;
    const finished = now();
    const entry = {
      kind: session.kind,
      outcome,
      started: new Date(session.started).toISOString(),
      finished: new Date(finished).toISOString(),
      seconds: Math.max(0, Math.round((finished - session.started) / 1000)),
      count: session.count,
      bytes: session.bytes,
      names: session.names,
      message: cleanText(message),
    };
    if (session.consoleName) entry.consoleName = session.consoleName;
    if (session.userName) entry.userName = session.userName;
    try {
      history?.add(entry);
    } catch (error) {
      onError(error);
    }
    return entry;
  }

  function announce(entry) {
    const target = win();
    if (target?.isFocused?.()) return;
    const titles = {
      'download:done': () => t('Download finished'),
      'upload:done': () => t('Upload finished'),
      'download:error': () => t('Download failed'),
      'upload:error': () => t('Upload failed'),
      'download:stopped': () => t('Download stopped'),
      'upload:stopped': () => t('Upload stopped'),
    };
    const title = (titles[`${entry.kind}:${entry.outcome}`] || (() => t('Transfer finished')))();
    const count = String(entry.count);
    const body = entry.outcome !== 'done' ? (entry.message ? t(entry.message) : t('Open InfamousGTA6 Editor to see what happened.'))
      : (entry.kind === 'upload' ? t('Saves sent: {0}.') : t('Saves downloaded: {0}.')).replace('{0}', count);
    try {
      notify({ title, body });
      target?.flashFrame?.(true);
    } catch (error) {
      onError(error);
    }
  }

  function end(outcome, message) {
    if (!current) return null;
    // A download session that only listed the saves, or was closed without
    // downloading anything, is not a transfer: nothing is recorded.
    if (current.kind === 'download' && current.count === 0) {
      current = null;
      clearProgress();
      return null;
    }
    const entry = record(outcome, message);
    if (outcome === 'error') {
      setProgress(1, { mode: 'error' });
      errorTimer = setTimer(() => { errorTimer = null; setProgress(-1); }, 8000);
    } else {
      clearProgress();
    }
    announce(entry);
    try {
      onSummary(entry, summaryLine(entry));
    } catch (error) {
      onError(error);
    }
    return entry;
  }

  // Function = Event
  // Every event the main process sends on 'transfer:event'.
  function event(type, detail = {}) {
    if (type === 'entries') {
      for (const entry of detail.entries || []) {
        if (entry && entry.id !== undefined) names.set(String(entry.id), cleanText(entry.name || entry.title, 120));
      }
      return;
    }
    if (!current) return;
    if (type === 'file-progress') {
      const total = Number(detail.total) || 0;
      const received = Number(detail.received) || 0;
      if (total > 0) {
        current.fileBytes.set(String(detail.path ?? ''), received);
        setProgress(Math.min(1, received / total));
      }
      return;
    }
    if (type === 'status' && detail.progress && current.kind === 'download') {
      const done = Math.max(0, Number(detail.progress.current) - 1);
      const total = Number(detail.progress.total) || 0;
      if (total > 0) setProgress(Math.min(1, done / total));
      return;
    }
    if (type === 'downloaded') {
      const ids = Array.isArray(detail.entryIds) ? detail.entryIds : [];
      current.count += ids.length;
      for (const id of ids) {
        const name = names.get(String(id));
        if (name && current.names.length < NAME_LIMIT && !current.names.includes(name)) current.names.push(name);
      }
      current.bytes += [...current.fileBytes.values()].reduce((sum, value) => sum + value, 0);
      current.fileBytes.clear();
      setProgress(-1);
      return;
    }
    if (type === 'ready') {
      setProgress(-1);
      return;
    }
    if (type === 'done' && !detail.metadataOnly) {
      current.bytes += [...current.fileBytes.values()].reduce((sum, value) => sum + value, 0);
      end('done', detail.message);
      return;
    }
    if (type === 'done' && detail.metadataOnly && current.kind === 'download') {
      end('done', detail.message);
      return;
    }
    if (type === 'error') {
      end('error', detail.message);
      return;
    }
    if (type === 'status' && detail.message === STOPPED) end('stopped', detail.message);
  }

  return { begin, event, end, get current() { return current; } };
}

module.exports = { summaryLine, createHistoryStore, createTransferWatch, cleanText, HISTORY_LIMIT };
