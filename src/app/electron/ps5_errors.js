// PS5 errors: when a transfer stops because of the PS5, the activity log and a
// window show the error code and what it means, in English, the way the PS5
// writes its own error codes. Nothing is shown while everything works.
//
// The PS5 never sends the code it shows on its screen (CE-…, NW-…) through
// Data Transfer. What the app sees is the Data Transfer result code of its
// requests, or the PS5 closing the connection at a given step. Each entry
// below names that code and, when it is known, the code the PS5 shows.
(function (root, build) {
  const api = build(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.GarlicPs5Errors = api;
})(typeof window !== 'undefined' ? window : null, function (root) {
  // Data Transfer results of the power request (cmd 0x91), as shellcore names them.
  const RESULTS = {
    0x11: {
      title: 'PS5 user not found',
      description: 'The PS5 answered "Request User is not exist": none of its users matches the PSN account ID or the pairing that was sent.',
      steps: [
        'Enter the decimal PSN account ID of a user signed in on this PS5, or pair this PS5 again.',
        'If you used a saved pairing, it may belong to another PSN user of this PS5.',
      ],
    },
    0x17: {
      title: 'Hardware mismatch',
      description: 'The PS5 refused the client hardware ID of the request.',
      steps: ['In Settings → Advanced connection settings, set Client hardware ID to 1, 2 or 3, then try again.'],
    },
  };
  // Codes a person may read on the PS5 screen, with the PS5's own words.
  const SCREEN = /\b((?:CE|NW|WS|SU|NP|E1|WC|WV)-\d{5,6}-\d)\b/;

  const hex = value => `0x${Number(value).toString(16)}`;

  // Function = Lookup Link
  // GarlicSaves keeps a lookup of the codes the PS5 shows (CE-…, NW-…), with
  // what each one means. Only for those codes, not for Data Transfer results.
  const LOOKUP = /^[A-Z][A-Z0-9]-\d{5,6}(?:-\d)?$/;
  function lookupUrl(code) {
    const value = String(code || '').trim().toUpperCase();
    return LOOKUP.test(value) ? `https://garlicsaves.com/tools/error-lookup?q=${encodeURIComponent(value)}&platform=all` : '';
  }

  // Verified offline PS5 & GTA VI Data Transfer Error Codex.
  // Every entry below is backed by official PlayStation 5 Support docs,
  // InfamousGTA6 Editor (NotHGM/save-garage) transfer diagnostics, or InfamousGTA6 Editor protocol results.
  const CODEX = [
    {
      code: 'CE-112025-1',
      prefixes: ['CE-112025'],
      category: 'Pairing & LAN',
      source: 'InfamousGTA6 Editor · Network Guide',
      title: 'PS5 cannot find this PC for Data Transfer / pairing',
      onPs5: 'Cannot find the other console (CE-112025-1)',
      description: 'The PS5 broadcast on UDP 1006 or connection on TCP 1004–1005 could not reach this PC.',
      steps: [
        'Keep both the PS5 and PC on the same home router (no guest Wi-Fi, VPN, or AP/client isolation).',
        'On Windows, set your active network profile to Private and allow InfamousGTA6 Editor / python.exe through Windows Firewall (TCP 1004–1005, UDP 1006).',
        'On macOS, allow incoming connections in Firewall and enable Local Network permission for the app.',
        'Start pairing in the app first, then open Data Transfer on the PS5 within 5 minutes.',
      ],
    },
    {
      code: 'CE-112069-9',
      prefixes: ['CE-112069'],
      category: 'Transfer Network',
      source: 'PlayStation Support',
      title: 'Network error occurred during Data Transfer',
      onPs5: 'An error occurred on data transfer via a network (CE-112069-9)',
      description: 'The PS5 lost its local network link or encountered packet drops during Data Transfer.',
      steps: [
        'Connect the PS5 (and PC if possible) to your router with wired Ethernet cables instead of Wi-Fi.',
        'Restart your router and PS5, return the PS5 to its home screen, and retry the transfer.',
      ],
    },
    {
      code: 'CE-120064-3',
      prefixes: ['CE-120064'],
      category: 'Return / Upload',
      source: 'InfamousGTA6 Editor · Send-Back Guide',
      title: 'There is nothing to transfer (existing save still on PS5)',
      onPs5: 'There’s nothing to transfer (CE-120064-3)',
      description: 'PS5 Data Transfer never overwrites an existing save — it skips it. If a GTA VI or target game save is still on console storage, the PS5 reports nothing to transfer.',
      steps: [
        'Keep a verified backup in your Save Vault first.',
        'On the PS5, go to Settings → Saved Data and Game/App Settings → Saved Data (PS5) → Console Storage and delete the existing save for that game.',
        'Disable PS Plus Auto-Sync for that game so the cloud does not restore the old save before upload.',
        'Open Data Transfer again and retry Return Saves.',
      ],
    },
    {
      code: 'CE-100028-1',
      prefixes: ['CE-100028'],
      category: 'Storage & Cloud',
      source: 'PlayStation Support · InfamousGTA6 Editor · GTA VI Engine',
      title: 'Not enough free space on SSD (or PS Plus cloud block mismatch)',
      onPs5: 'There is not enough free space on the SSD (CE-100028-1)',
      description: 'Either PS5 console storage is full, or an edited GTA VI save synced to PS Plus cloud has a PFS block allocation / param.sfo declared-size mismatch when downloading back from cloud storage.',
      steps: [
        'Check Settings → Storage → Console Storage on the PS5 and free up space if storage is low.',
        'If this happens when downloading an edited GTA VI save from PS Plus Cloud, send the save directly via local Data Transfer (Return Saves) instead of cloud sync.',
        'Keep the original save folder and param.sfo intact when re-encrypting so PFS block counts match the declared size.',
      ],
    },
    {
      code: 'CE-118851-4',
      prefixes: ['CE-118851'],
      category: 'Storage & Cloud',
      source: 'PlayStation Support',
      title: 'PS5 cannot sync save data with Cloud Storage',
      onPs5: 'Your PS5 console can’t sync your save data with Cloud Storage (CE-118851-4)',
      description: 'PS Plus Cloud Storage failed to sync a save — often triggered when Auto-Sync conflicts with a locally transferred or edited save.',
      steps: [
        'Turn off Enable Auto-Sync for that game under Settings → Saved Data and Game/App Settings → Saved Data (PS5) → Sync Saved Data.',
        'If you want cloud sync back later, resolve the conflict manually by choosing Console Storage or Cloud Storage on the Sync Status screen.',
      ],
    },
    {
      code: 'CE-108262-9',
      prefixes: ['CE-108262'],
      category: 'Game & Save Load',
      source: 'PlayStation Support',
      title: 'Error reading system software or application data',
      onPs5: 'An error occurred while reading the system software or application data (CE-108262-9)',
      description: 'The PS5 failed to read system or game data. If it started right after returning an edited save, the modified slot may be unreadable by the game.',
      steps: [
        'Restart your PS5 and check that system software is up to date.',
        'If it occurs when opening an edited game save, delete that slot on console and restore your clean backup from Save Vault.',
      ],
    },
    {
      code: 'CE-109506-1',
      prefixes: ['CE-109506'],
      category: 'PSN & Network',
      source: 'PlayStation Support',
      title: 'Error occurred while connecting to PlayStation',
      onPs5: 'An error occurred while connecting to PlayStation (CE-109506-1)',
      description: 'The PS5 could not reach PlayStation services over the internet.',
      steps: [
        'Check status.playstation.com for PSN outages or maintenance.',
        'Run Settings → Network → Connection Status → Test Internet Connection on the PS5 and restart your router.',
      ],
    },
    {
      code: 'CE-100006-7',
      prefixes: ['CE-100006'],
      category: 'USB Storage (PS4)',
      source: 'PlayStation Support',
      title: 'External USB storage drive cannot be recognized',
      onPs5: 'The external storage drive cannot be recognized (CE-100006-7)',
      description: 'The PS5 could not mount the connected USB drive (commonly needed when exporting or importing PS4 saves such as GTA V).',
      steps: [
        'Unplug the USB drive and plug it directly into a PS5 USB port (do not use a USB hub).',
        'Verify the drive is formatted as exFAT or FAT32 for PS4 save transfers.',
      ],
    },
    {
      code: 'CE-30028-3',
      prefixes: ['CE-30028'],
      category: 'PS4 Save Data',
      source: 'PlayStation Support',
      title: 'Error reading PS4 system storage or saved data',
      onPs5: 'An error occurred while reading system storage or saved data (CE-30028-3)',
      description: 'A PS4 save (such as GTA V CUSA00419) could not be read or is corrupted after editing or packaging.',
      steps: [
        'Restart the console and test with a fresh unedited save slot to confirm the game works.',
        'Delete the corrupted save slot and restore your clean original backup from Save Vault before editing again.',
      ],
    },
    {
      code: 'CE-107863-5',
      prefixes: ['CE-107863'],
      category: 'Transfer Network',
      source: 'PlayStation Support',
      title: 'PS5 network connection error',
      onPs5: 'A network connection error has occurred (CE-107863-5)',
      description: 'The PS5 encountered a general network error while establishing or holding a connection.',
      steps: [
        'Restart your PS5 console and verify Settings → Network → Connection Status shows an active LAN IPv4 address.',
        'Ensure no VPN, proxy, or secondary network adapter is intercepting local traffic on your PC.',
      ],
    },
    {
      code: 'CE-108255-1',
      prefixes: ['CE-108255'],
      category: 'Game & Save Load',
      source: 'PlayStation Support & InfamousGTA6 Editor',
      title: 'Game or application error on PS5',
      onPs5: 'Something went wrong with this game or app (CE-108255-1)',
      description: 'The game crashed on launch or when loading a slot. If this started right after returning an edited save, the game rejected one of the edits in that slot.',
      steps: [
        'Delete the edited save from PS5 Console Storage.',
        'Restore your clean unedited backup from Save Vault and confirm the game loads normally.',
        'Re-apply edits in smaller batches (avoid editing Autosave slots; use a manual story save).',
      ],
    },
    {
      code: 'NW-102264-3',
      prefixes: ['NW-102264'],
      category: 'Return / Upload',
      source: 'InfamousGTA6 Editor & InfamousGTA6 Editor',
      title: 'PS5 stopped Data Transfer right after the power button step',
      onPs5: 'Can’t transfer data. (NW-102264-3 / NW-102264-5)',
      description: 'The PS5 accepted the power button step, then closed the command connection before requesting any save (0/24 bytes) or failed to reach TCP port 1005 on this PC.',
      steps: [
        'Allow InfamousGTA6 Editor and python.exe through Windows Firewall (TCP 1004–1005, UDP 1006) and set the PC network to Private.',
        'Turn off VPNs/proxies, keep both devices on the same home router, and ensure IPv6 is enabled on your PC network adapter.',
        'Confirm the save is resigned for the destination PS5 user’s 16-character Account ID (Save Library → Resign).',
        'On the PS5, press OK, return to the home screen, open Data Transfer again, and retry.',
      ],
    },
    {
      code: 'NW-102248-7',
      prefixes: ['NW-102248'],
      category: 'Return / Upload',
      source: 'InfamousGTA6 Editor · Send-Back Guide',
      title: 'PS5 send-back connection could not reach this PC',
      onPs5: 'Can’t transfer data. (NW-102248-7)',
      description: 'The PS5 attempted to connect back to this PC on TCP 1005 during Return Saves, but the connection was blocked or dropped.',
      steps: [
        'Disable any VPN or proxy on your PC and verify both devices are on the same home network (no guest Wi-Fi).',
        'Set Windows Network Profile to Private and allow Python / InfamousGTA6 Editor in Windows Firewall and any third-party antivirus suite.',
        'Verify IPv6 is enabled on the network adapter your PC uses to reach the PS5.',
      ],
    },
    {
      code: 'NW-102254-4',
      prefixes: ['NW-102254'],
      category: 'Transfer Network',
      source: 'PlayStation Support & InfamousGTA6 Editor',
      title: 'Connection error while communicating with PS5 / PlayStation',
      onPs5: 'An error has occurred while connecting (NW-102254-4)',
      description: 'Network communication failed during send-back or while the PS5 attempted to contact PlayStation services.',
      steps: [
        'Disable VPNs/proxies and confirm your PC and PS5 are on the same home router.',
        'Allow TCP 1004–1005 and UDP 1006 through your PC firewall.',
        'Restart your router and PS5, then retry the transfer.',
      ],
    },
    {
      code: 'NW-102265-6',
      prefixes: ['NW-102265'],
      category: 'Transfer Network',
      source: 'PlayStation Support · InfamousGTA6 Editor #19',
      title: 'Unable to connect to server / transfer listener',
      onPs5: 'Unable to connect to the server (NW-102265-6)',
      description: 'The PS5 could not establish a connection to the transfer listener on this PC (also reported on PS5 firmware 14.23 when upload closes right after the 0x91 power signal).',
      steps: [
        'Ensure both PC and PS5 are on the same local network with no guest isolation or VPN.',
        'Allow InfamousGTA6 Editor / python.exe through your firewall on TCP 1004–1005 and UDP 1006.',
        'Enable IPv6 on your PC network adapter and retry from the PS5 home screen.',
        'If on PS5 firmware 14.23 and upload closes immediately after the power signal, export a bug report with the activity log.',
      ],
    },
    {
      code: 'NW-102232-0',
      prefixes: ['NW-102232'],
      category: 'Return / Upload',
      source: 'InfamousGTA6 Editor · Firmware 14.40 Note',
      title: 'Send-back timed out after Echo request (Firmware 14.40)',
      onPs5: 'Can’t transfer data. (NW-102232-0)',
      description: 'Seen on PS5 system software 14.40 when the console sends an Echo request and hangs waiting for transfer completion until it times out.',
      steps: [
        'Do not modify or strip save files trying to force the transfer.',
        'Return the PS5 to the home screen, use a wired Ethernet connection if available, and retry.',
        'If it repeats on 14.40, export a bug report with the activity log and firmware version.',
      ],
    },
    {
      code: 'NW-102315-2',
      prefixes: ['NW-102315', 'NW-102314'],
      category: 'PSN & Network',
      source: 'PlayStation Support',
      title: 'PlayStation Network communication error',
      onPs5: 'A communication error has occurred (NW-102315-2 / NW-102314-1)',
      description: 'The PS5 encountered a communication error while talking to PlayStation Network.',
      steps: [
        'Check status.playstation.com for any PSN outage or maintenance.',
        'Restart your PS5 and router, and switch to a wired Ethernet connection if possible.',
      ],
    },
    {
      code: 'NP-102937-2',
      prefixes: ['NP-102937'],
      category: 'PSN Account',
      source: 'PlayStation Support',
      title: 'Signed out of PlayStation Network',
      onPs5: 'You are signed out (NP-102937-2)',
      description: 'The active PS5 profile is signed out of PlayStation Network, which blocks PSN account matching during pairing or transfer.',
      steps: [
        'Sign back into PlayStation Network on the target PS5 user profile.',
        'Return to the PS5 home screen and retry pairing or transfer.',
      ],
    },
    {
      code: '0x11',
      prefixes: ['0X11'],
      category: 'Data Transfer Result',
      source: 'InfamousGTA6 Editor Protocol',
      title: RESULTS[0x11].title,
      onPs5: 'Data Transfer result 0x11',
      description: RESULTS[0x11].description,
      steps: RESULTS[0x11].steps,
    },
    {
      code: '0x17',
      prefixes: ['0X17'],
      category: 'Data Transfer Result',
      source: 'InfamousGTA6 Editor Protocol',
      title: RESULTS[0x17].title,
      onPs5: 'Data Transfer result 0x17',
      description: RESULTS[0x17].description,
      steps: RESULTS[0x17].steps,
    },
  ];

  // Function = Lookup Offline Codex
  function lookup(rawCode) {
    const typed = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!typed) return null;
    const hexMatch = /^(?:0X)?(11|17)$/.exec(typed);
    if (hexMatch) {
      const target = `0X${hexMatch[1]}`;
      return CODEX.find(entry => entry.prefixes.includes(target)) || null;
    }
    const screenMatch = /^([A-Z][A-Z0-9]-\d{5,6})(?:-\d)?$/.exec(typed);
    if (!screenMatch) return null;
    const prefix = screenMatch[1];
    const hit = CODEX.find(entry => entry.prefixes.includes(prefix));
    return hit ? { ...hit, code: typed } : null;
  }

  function codexEntries() {
    return CODEX.map(entry => ({ ...entry, steps: [...entry.steps] }));
  }

  // Function = Result Error
  function resultError(value) {
    const known = RESULTS[value];
    return {
      code: `Data Transfer result ${hex(value)}`,
      title: known?.title || 'Data Transfer refused',
      onPs5: '',
      description: known?.description || `The PS5 refused the Data Transfer request with result ${hex(value)}.`,
      steps: known?.steps || ['Return the PS5 to its home screen, then try again.', 'If it keeps failing, report it with the activity log.'],
    };
  }

  // Function = Closed After The Power Step
  function closedAfterPower() {
    return lookup('NW-102264-3');
  }

  // Function = Screen Code
  function screenCode(code) {
    const hit = lookup(code);
    if (hit) return hit;
    return {
      code,
      title: 'Unlisted PS5 screen code',
      onPs5: code,
      description: `${code} is not in the verified offline codex yet. InfamousGTA6 Editor does not guess fixes for unlisted codes.`,
      steps: ['Look the code up on GarlicSaves (button below) or PlayStation Support.', 'Report it with the activity log if it happened during a transfer.'],
    };
  }

  // Function = Tracker
  // Fed with every log line and the final error of one transfer; returns an
  // error to show (once per code) or null.
  function tracker() {
    let kind = '';
    let powerDone = false;
    let dataStarted = false;
    let closedEarly = false;
    const shown = new Set();
    const once = error => {
      if (!error || shown.has(error.code)) return null;
      shown.add(error.code);
      return error;
    };
    return {
      start(transferKind) {
        kind = String(transferKind || '');
        powerDone = false;
        dataStarted = false;
        closedEarly = false;
        shown.clear();
      },
      line(text) {
        const message = String(text || '');
        if (/\[dt\] power-button simulation signalled/.test(message)) powerDone = true;
        if (/\[data\] connection from|\[data\] completion:/.test(message)) dataStarted = true;
        if (kind === 'upload' && powerDone && !dataStarted && /\[cmd\] session ended: connection closed after 0\/24 bytes/.test(message)) {
          closedEarly = true;
        }
        return null;
      },
      error(text) {
        const message = String(text || '');
        const result = /(?:client rejected Data Transfer with result|power request failed with result) (0x[0-9a-f]+)/i.exec(message)
          || /hardware mismatch \((0x17)\)/i.exec(message);
        if (result) return once(resultError(Number.parseInt(result[1], 16)));
        if (closedEarly || /ended Data Transfer right after the power button step/i.test(message)) return once(closedAfterPower());
        const screen = SCREEN.exec(message);
        if (screen) return once(screenCode(screen[1]));
        return null;
      },
    };
  }

  // Function = Text
  // The error as plain text (log line, Copy button).
  function text(error) {
    const url = lookupUrl(error.code);
    return [
      `PS5 error ${error.code}: ${error.title}`,
      error.onPs5 ? `On the PS5: ${error.onPs5}` : '',
      error.description,
      ...error.steps.map(step => `- ${step}`),
      url ? `Lookup: ${url}` : '',
    ].filter(Boolean).join('\n');
  }

  // Function = Show
  // A window with the code, what the PS5 shows, what it means and what to do.
  // Resolves when it closes. English only, like the PS5's codes.
  function show(error, options = {}) {
    const document = options.document || root?.document;
    if (!document?.body || typeof document.createElement('dialog').showModal !== 'function') return Promise.resolve(false);
    const el = (tag, className, content) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (content !== undefined) node.textContent = content;
      return node;
    };
    return new Promise(resolve => {
      const dialog = el('dialog', 'modal ps5-error-dialog');
      dialog.setAttribute('aria-labelledby', 'ps5ErrorTitle');
      const heading = el('h2', '', 'PS5 error');
      heading.id = 'ps5ErrorTitle';
      const code = el('p', 'ps5-error-code', error.code);
      const title = el('p', 'ps5-error-title', error.title);
      dialog.append(heading, code, title);
      if (error.onPs5) {
        const screen = el('p', 'ps5-error-screen');
        screen.append(el('span', '', 'On the PS5: '), el('strong', '', error.onPs5));
        dialog.append(screen);
      }
      dialog.append(el('p', 'ps5-error-description', error.description));
      const steps = el('ol', 'ps5-error-steps');
      for (const step of error.steps) steps.append(el('li', '', step));
      dialog.append(el('p', 'ps5-error-subtitle', 'What to do'), steps);
      const actions = el('div', 'modal-actions');
      const copy = el('button', '', 'Copy');
      copy.type = 'button';
      const ok = el('button', 'btn-primary', 'OK');
      ok.type = 'button';
      const url = lookupUrl(error.code);
      if (url) {
        const lookup = el('button', 'ps5-error-lookup', 'Look up on GarlicSaves');
        lookup.type = 'button';
        lookup.title = url;
        lookup.addEventListener('click', () => {
          const open = options.openLink || (() => root?.saveTransfer?.openErrorLookup?.(error.code));
          Promise.resolve(open(url)).catch(() => {});
        });
        actions.append(lookup);
      }
      actions.append(copy, ok);
      dialog.append(actions);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (dialog.open) dialog.close();
        dialog.remove();
        resolve(true);
      };
      copy.addEventListener('click', async () => {
        try {
          await (options.copy || (value => root.navigator.clipboard.writeText(value)))(text(error));
          copy.textContent = 'Copied';
        } catch {
          copy.textContent = 'Copy failed';
        }
      });
      ok.addEventListener('click', finish);
      dialog.addEventListener('close', finish);
      document.body.append(dialog);
      dialog.showModal();
      ok.focus();
    });
  }

  return { tracker, show, text, resultError, closedAfterPower, screenCode, lookup, codexEntries, lookupUrl, RESULTS, CODEX };
});
