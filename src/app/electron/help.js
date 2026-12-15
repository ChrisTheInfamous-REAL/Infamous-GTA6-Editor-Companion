// Help page: search the questions, "The PS5 is not found?" (network check,
// and a repair on Windows), "A code on the PS5 screen?" (ps5_errors.js, with
// the GarlicSaves error lookup), and Report a problem (a ZIP without personal
// details, a short summary to paste, a new GitHub issue).
(function (root) {
  const uiText = root.GarlicI18n?.t || ((source, ...values) =>
    (Array.isArray(source) ? source.reduce((text, part, index) => text + part + (index < values.length ? values[index] : ''), '') : source));
  const AREAS = new Set(['download', 'upload', 'pairing', 'library', 'garlicsaves', 'other']);
  const hide = text => (root.GarlicPrivateText ? root.GarlicPrivateText.redact(text) : text);

  // Function = Readable Size
  function readableSize(bytes) {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Number(bytes) || 0, unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  }

  // Function = Report Details
  function reportDetails(document = root.document) {
    const value = id => document.getElementById(id);
    const area = value('reportArea')?.value;
    // The last lines of the log that report a failure, at the top of report.txt.
    const errors = String(value('log')?.textContent || '').split('\n')
      .filter(line => /\b(?:error|failed|refused|could not|cannot)\b/i.test(line)).slice(-10)
      .map(line => hide(line.replace(/\s+/g, ' ').trim()).slice(0, 400)).filter(Boolean);
    return {
      area: AREAS.has(area) ? area : 'other',
      text: hide(String(value('reportText')?.value || '').trim()).slice(0, 4000),
      includeLog: value('reportIncludeLog') ? value('reportIncludeLog').checked : true,
      errors,
    };
  }

  // Function = Wire Report
  function wireReport(api = root.saveTransfer, document = root.document) {
    const button = document.getElementById('bugReportBtn');
    const status = document.getElementById('bugReportStatus');
    if (!api?.bugReport || !button || !status || button.dataset.wired) return false;
    button.dataset.wired = '1';
    button.addEventListener('click', async () => {
      const details = reportDetails(document);
      const log = details.includeLog ? hide(document.getElementById('log')?.textContent || '') : '';
      button.disabled = true;
      status.textContent = uiText('Preparing the bug report…');
      try {
        const result = await api.bugReport(log, details);
        status.textContent = result ? uiText`Bug report saved: ${result.name} (${readableSize(result.bytes)}). Attach it to an issue on the project page.` : '';
      } catch (error) {
        status.textContent = uiText`Could not save the bug report: ${error?.message || String(error)}`;
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById('bugSummaryBtn')?.addEventListener('click', async () => {
      try {
        const text = await api.bugSummary(reportDetails(document));
        await root.navigator.clipboard.writeText(text);
        status.textContent = uiText('Summary copied. Paste it in the issue.');
      } catch (error) {
        status.textContent = uiText`Could not copy the summary: ${error?.message || String(error)}`;
      }
    });
    document.getElementById('openIssueBtn')?.addEventListener('click', () => { void api.openIssues?.(); });
    return true;
  }

  // Function = Wire Search
  // Filters the questions as you type and opens the ones that match;
  // clearing the search folds them back.
  function wireSearch(document = root.document) {
    const input = document.getElementById('helpSearch');
    const page = document.getElementById('helpPage');
    const empty = document.getElementById('helpNoResult');
    if (!input || !page || input.dataset.wired) return false;
    input.dataset.wired = '1';
    const fold = text => text.toLocaleLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const opened = new Map();
    const apply = () => {
      const words = fold(input.value).split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const item of page.querySelectorAll('details.faq')) {
        if (!opened.has(item)) opened.set(item, item.open);
        const match = words.every(word => fold(item.textContent || '').includes(word));
        item.hidden = !match;
        if (match) shown++;
        item.open = words.length ? match : opened.get(item);
      }
      let codexShown = 0;
      for (const card of page.querySelectorAll('.inf-codex-card')) {
        const match = words.every(word => fold(card.dataset.search || card.textContent || '').includes(word));
        card.hidden = !match;
        if (match) { shown++; codexShown++; }
      }
      const codexSection = document.getElementById('errorCodexSection');
      if (codexSection) {
        if (!opened.has(codexSection)) opened.set(codexSection, codexSection.open);
        codexSection.hidden = words.length > 0 && codexShown === 0;
        codexSection.open = words.length ? codexShown > 0 : opened.get(codexSection);
      }
      if (!words.length) opened.clear();
      for (const heading of page.querySelectorAll('.help-group:not(#errorCodexHeading)')) {
        let next = heading.nextElementSibling, visible = false;
        while (next && !next.classList.contains('help-group') && next.matches('details.faq')) {
          if (!next.hidden) visible = true;
          next = next.nextElementSibling;
        }
        heading.hidden = !visible;
      }
      if (empty) empty.hidden = !words.length || shown > 0;
    };
    input.addEventListener('input', apply);
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape' && input.value) { input.value = ''; apply(); event.stopPropagation(); }
    });
    return true;
  }

  // Function = Network Check
  // Checks this PC's network cards, the PS5 at its address and the firewall.
  // On Windows, Repair the network asks once for administrator approval.
  function wireNetworkCheck(api = root.saveTransfer, document = root.document, clipboard = root.navigator?.clipboard) {
    const button = document.getElementById('networkCheckBtn');
    const list = document.getElementById('networkCheckResults');
    if (!api?.networkCheck || !button || !list || button.dataset.wired) return false;
    button.dataset.wired = '1';
    const input = document.getElementById('networkCheckPs5');
    const repair = document.getElementById('networkRepairBtn');
    const copy = document.getElementById('networkCopyBtn');
    const status = document.getElementById('networkCheckStatus');
    const marks = { ok: '✓', warn: '!', fail: '✕', info: 'i' };
    let lastText = '';
    // The chosen PS5's address fills the field when it is empty.
    const fillAddress = () => {
      const option = document.getElementById('consoleSelect')?.selectedOptions?.[0];
      const host = option?.value || '';
      if (input && !input.value && /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) input.value = host;
    };
    const shown = (text, raw) => (raw?.parts ? uiText(raw.parts, ...raw.values) : uiText(text));
    const show = report => {
      list.replaceChildren();
      const lines = [];
      for (const item of report.results || []) {
        const row = document.createElement('li');
        row.className = `network-check-item is-${item.state}`;
        const mark = document.createElement('span');
        mark.className = 'network-check-mark';
        mark.textContent = marks[item.state] || '·';
        mark.setAttribute('aria-hidden', 'true');
        const text = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = shown(item.title, item.titleText);
        text.append(title);
        if (item.detail) {
          const detail = document.createElement('p');
          detail.textContent = shown(item.detail, item.detailText);
          text.append(detail);
        }
        row.append(mark, text);
        list.append(row);
        lines.push(`[${item.state}] ${item.title}${item.detail ? ` — ${item.detail}` : ''}`);
      }
      lastText = lines.join('\n');
      if (repair) repair.hidden = !(report.platform === 'win32' && (report.results || []).some(item => item.fix === 'repair'));
      if (copy) copy.hidden = !lines.length;
    };
    const run = async () => {
      fillAddress();
      button.disabled = true;
      status.textContent = uiText('Checking the network…');
      try {
        show(await api.networkCheck(input?.value.trim() || ''));
        status.textContent = '';
      } catch (error) {
        status.textContent = uiText`The check failed: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    };
    button.addEventListener('click', () => { void run(); });
    repair?.addEventListener('click', async () => {
      repair.disabled = true;
      status.textContent = uiText('Windows asks for administrator approval…');
      try {
        await api.networkRepair();
        status.textContent = uiText('Network repaired. Checking again…');
        await run();
        status.textContent = uiText('Network repaired. Click “Find PlayStations” on the Console page.');
      } catch (error) {
        status.textContent = uiText`The repair did not finish: ${error.message}`;
      } finally {
        repair.disabled = false;
      }
    });
    copy?.addEventListener('click', async () => {
      try {
        await clipboard.writeText(hide(lastText));
        status.textContent = uiText('Result copied.');
      } catch {
        status.textContent = uiText('Could not copy the result.');
      }
    });
    return true;
  }

  // Function = PS5 Code & Offline Codex
  // A code the PS5 showed (NW-102264-3, CE-120064-3, 0x11…): checks the verified
  // offline codex first, and populates the searchable codex grid on Help & Support.
  function wirePs5Code(errors = root.GarlicPs5Errors, document = root.document) {
    const button = document.getElementById('ps5CodeBtn');
    const input = document.getElementById('ps5CodeInput');
    const status = document.getElementById('ps5CodeStatus');
    const grid = document.getElementById('errorCodexGrid');
    if (grid && typeof errors?.codexEntries === 'function' && !grid.dataset.populated) {
      grid.dataset.populated = '1';
      grid.replaceChildren();
      for (const entry of errors.codexEntries()) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'inf-codex-card';
        card.dataset.search = `${entry.code} ${entry.category || ''} ${entry.title} ${entry.description} ${(entry.steps || []).join(' ')}`;
        const top = document.createElement('div');
        top.className = 'inf-codex-top';
        const codeEl = document.createElement('span');
        codeEl.className = 'inf-codex-code';
        codeEl.textContent = entry.code;
        const catEl = document.createElement('span');
        catEl.className = 'inf-codex-cat';
        catEl.textContent = entry.category || 'PS5';
        top.append(codeEl, catEl);
        const titleEl = document.createElement('strong');
        titleEl.textContent = entry.title;
        const descEl = document.createElement('span');
        descEl.className = 'inf-codex-desc';
        descEl.textContent = entry.description;
        const srcEl = document.createElement('span');
        srcEl.className = 'inf-codex-src';
        srcEl.textContent = `Verified · ${entry.source || 'PlayStation / InfamousGTA6 Editor'}`;
        card.append(top, titleEl, descEl, srcEl);
        card.addEventListener('click', () => { void errors.show(entry); });
        grid.append(card);
      }
    }
    if (!errors || !button || !input || button.dataset.wired) return false;
    button.dataset.wired = '1';
    const explain = () => {
      const typed = input.value.trim().toUpperCase().replace(/\s+/g, '');
      const validScreen = /^([A-Z][A-Z0-9]-\d{5,6})(?:-\d)?$/.test(typed);
      const validHex = /^(?:0X)?(?:11|17)$/.test(typed);
      if (!validScreen && !validHex) {
        status.textContent = uiText('Type a PS5 error code (e.g. NW-102264-3, CE-120064-3) or Data Transfer result (0x11, 0x17).');
        return;
      }
      status.textContent = '';
      const known = (typeof errors.lookup === 'function' && errors.lookup(typed)) || errors.screenCode(typed);
      void errors.show(known);
    };
    button.addEventListener('click', explain);
    input.addEventListener('keydown', event => { if (event.key === 'Enter') explain(); });
    return true;
  }

  // Function = Windows PS5 Network & Firewall Fixer (.bat)
  function wirePs5NetworkFixer(api = root.saveTransfer, document = root.document) {
    const runBtn = document.getElementById('runPs5FixerBtn');
    const saveBtn = document.getElementById('savePs5FixerBtn');
    const status = document.getElementById('ps5FixerStatus');
    if ((!runBtn && !saveBtn) || runBtn?.dataset.wired) return false;
    if (runBtn) runBtn.dataset.wired = '1';
    const currentPs5Ip = () => {
      const typed = document.getElementById('networkCheckPs5')?.value?.trim() || '';
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(typed)) return typed;
      const selected = document.getElementById('consoleSelect')?.selectedOptions?.[0]?.value || '';
      return /^\d{1,3}(\.\d{1,3}){3}$/.test(selected) ? selected : '';
    };
    runBtn?.addEventListener('click', async () => {
      if (!api?.runPs5NetworkFixer) return;
      runBtn.disabled = true;
      if (status) status.textContent = uiText('Launching Infamous-PS5-Network-Fixer.bat (approve the Windows UAC prompt)…');
      try {
        const res = await api.runPs5NetworkFixer(currentPs5Ip());
        if (status) status.textContent = res?.downloaded
          ? uiText('Downloaded Infamous-PS5-Network-Fixer.bat — double-click it on Windows to run.')
          : uiText('Infamous-PS5-Network-Fixer.bat launched. Follow the prompts in the Windows console window.');
      } catch (error) {
        if (status) status.textContent = uiText`Could not launch fixer: ${error?.message || String(error)}`;
      } finally {
        runBtn.disabled = false;
      }
    });
    saveBtn?.addEventListener('click', async () => {
      if (!api?.savePs5NetworkFixer) return;
      saveBtn.disabled = true;
      try {
        const res = await api.savePs5NetworkFixer();
        if (status && res?.saved) {
          status.textContent = uiText`Saved Infamous-PS5-Network-Fixer.bat${res.path ? ` to ${res.path}` : ''}.`;
        }
      } catch (error) {
        if (status) status.textContent = uiText`Could not save fixer: ${error?.message || String(error)}`;
      } finally {
        saveBtn.disabled = false;
      }
    });
    return true;
  }

  root.GarlicHelp = { wireReport, wireSearch, wireNetworkCheck, wirePs5Code, wirePs5NetworkFixer, reportDetails, readableSize };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GarlicHelp;
  if (root.document && root.saveTransfer) {
    const start = () => { wireSearch(); wireReport(); wireNetworkCheck(); wirePs5Code(); wirePs5NetworkFixer(); };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
