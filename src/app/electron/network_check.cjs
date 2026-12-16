// "The PS5 is not found?": network check and repair.
//
// The Discord bot's "can't find PS5 trick" asks people to change six Windows
// settings by hand. What actually matters, seen on a PC where it works on a
// Public network: Windows lets the PS5 reach the app's python.exe (it listens
// on TCP 1004/1005 and UDP 1006). A "Cancel" in the Windows firewall window
// leaves a block rule for python.exe that nothing reports, and the portable
// exe unpacks to a new folder at each version, so Windows asks again and the
// old rules pile up. This module looks at the network the same way on every
// system and, on Windows, repairs it with one administrator approval: a rule
// by port (it does not change with the folder), the network set to Private,
// block rules for the app's python.exe removed and rules for folders that no
// longer exist cleaned up. The firewall itself is never turned off.

const childProcess = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');

const VIRTUAL = /(vEthernet|Hyper-V|VirtualBox|VMware|VMnet|WSL|Tailscale|ZeroTier|WireGuard|OpenVPN|NordLynx|ProtonVPN|Mullvad|Hamachi|TAP-|\btap\d|\btun\d|utun|docker|br-|virbr|vboxnet|ham\d)/i;
const RULE_NAME = 'InfamousGTA6 Editor - PS5 Data Transfer';

// Function = IPv4 Number
function ipv4Number(address) {
  return address.split('.').reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
}

// Function = Same Subnet
function sameSubnet(a, b, netmask) {
  const mask = ipv4Number(net.isIPv4(netmask || '') ? netmask : '255.255.255.0');
  return (ipv4Number(a) & mask) === (ipv4Number(b) & mask);
}

// Function = Cards
// The PC's network cards with an IPv4 or IPv6 address, marked virtual when
// their name looks like a VPN, a virtual machine or a container bridge.
function cards(interfaces = os.networkInterfaces()) {
  const list = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const item of addresses || []) {
      if (item.internal) continue;
      if (item.family === 'IPv4' || item.family === 4) {
        list.push({ name, address: item.address, netmask: item.netmask, family: 4, virtual: VIRTUAL.test(name) });
      } else if ((item.family === 'IPv6' || item.family === 6) && !String(item.address).startsWith('fe80')) {
        list.push({ name, address: item.address, family: 6, virtual: VIRTUAL.test(name) });
      }
    }
  }
  return list;
}

// Function = Check
// InfamousGTA6 Editor 0.5.0: texts are marked with t so the interface
// shows them in its language. A template keeps its parts and values
// (`titleText` / `detailText`) for the renderer; `title` / `detail` stay
// plain English for the copied report.
const t = (parts, ...values) => (typeof parts === 'string' ? parts : { parts: [...parts], values });
const english = text => (typeof text === 'string' ? text
  : text.parts.reduce((all, part, index) => all + part + (index < text.values.length ? text.values[index] : ''), ''));
const check = (id, state, title, detail = '', fix = '') => ({
  id, state, title: english(title), detail: english(detail),
  ...(typeof title === 'object' ? { titleText: title } : {}),
  ...(typeof detail === 'object' ? { detailText: detail } : {}),
  ...(fix ? { fix } : {}),
});

// Function = Card Checks
// What the network cards alone tell: no network, only IPv6, a VPN or a
// virtual card, several networks, a Chromebook's Linux container.
function cardChecks(list, { ps5 = '' } = {}) {
  const results = [];
  const v4 = list.filter(card => card.family === 4 && !card.address.startsWith('169.254.'));
  const real = v4.filter(card => !card.virtual);
  if (!v4.length) {
    results.push(list.some(card => card.family === 6)
      ? check('ipv4', 'fail', t('This PC has no IPv4 address'), t('The PS5 is found over IPv4. Connect to your home router (Wi-Fi or cable) so it gives this PC an IPv4 address.'))
      : check('ipv4', 'fail', t('This PC is not on a network'), t('Connect this PC to the same router as the PS5.')));
    return results;
  }
  if (v4.some(card => card.address.startsWith('100.115.92.'))) {
    results.push(check('chromeos', 'fail', t('Linux on a Chromebook cannot see the PS5'),
      t('ChromeOS runs Linux apps behind its own address (100.115.92.x): the search does not reach the home network and the PS5 cannot connect back. Try Settings → Developers → Linux → Port forwarding for TCP 1004, TCP 1005 and UDP 1006; otherwise use a Windows PC or a Mac.')));
  }
  const virtual = v4.filter(card => card.virtual);
  if (virtual.length) {
    results.push(check('virtual', 'warn', t`VPN or virtual network card active: ${virtual.map(card => card.name).join(', ')}`,
      t('A VPN, a virtual machine or WSL card can take the search or the PS5 connection. Turn the VPN off during transfers; virtual machine cards are usually fine if the real card is on the PS5 network.')));
  }
  const subnets = new Set(real.map(card => (ipv4Number(card.address) & ipv4Number(card.netmask || '255.255.255.0')) >>> 0));
  if (subnets.size > 1) {
    results.push(check('cards', 'warn', t('This PC is on several networks at once'),
      t`${real.map(card => `${card.name} (${card.address})`).join(', ')}. Keep only the card on the PS5's router connected (for example, unplug the cable or turn Wi-Fi off).`));
  } else if (real.length) {
    results.push(check('cards', 'ok', t`Network card: ${real[0].name} (${real[0].address})`));
  }
  if (net.isIPv4(ps5)) {
    const card = real.find(item => sameSubnet(item.address, ps5, item.netmask)) || v4.find(item => sameSubnet(item.address, ps5, item.netmask));
    results.push(card
      ? check('subnet', 'ok', t`The PS5 (${ps5}) is on the same network as ${card.name}`)
      : check('subnet', 'fail', t`The PS5 (${ps5}) is on another network than this PC`,
        t('They must use the same router. A guest Wi-Fi, a second router or a mesh in "router" mode puts them on different networks.')));
  }
  return results;
}

// Function = Ping
function ping(host, { platform = process.platform, run = childProcess.execFile } = {}) {
  const args = platform === 'win32' ? ['-n', '1', '-w', '1500', host] : ['-c', '1', '-W', '2', host];
  return new Promise(resolve => {
    run(platform === 'win32' ? 'ping.exe' : 'ping', args, { windowsHide: true, timeout: 5000 }, error => resolve(!error));
  });
}

// Function = Reach Checks
// The PS5 answers a ping and the search sent to its own address.
function reachChecks({ ps5, pinged, answered }) {
  if (!net.isIPv4(ps5)) return [];
  if (answered) return [check('reach', 'ok', t('The PS5 answers the search at its address'))];
  if (pinged) {
    return [check('reach', 'fail', t('The PS5 answers a ping but not the app'),
      t('This is the firewall of this PC: allow the app (Repair the network below on Windows), and make sure the PS5 is on its home screen, not in rest mode.'), 'repair')];
  }
  return [check('reach', 'fail', t('The PS5 does not answer at this address'),
    t('Check its IP in PS5 Settings → Network → View Connection Status. On the same network, no answer usually means a guest Wi-Fi or "AP/client isolation" on the router: connect both to the main network, the PS5 by cable if you can.'))];
}

// Function = Windows Firewall Script
// Read only: rules that mention python.exe or the app, with their state.
const WINDOWS_READ = `
$ErrorActionPreference = 'SilentlyContinue'
$rules = @()
foreach ($filter in Get-NetFirewallApplicationFilter | Where-Object { $_.Program -match 'python\\.exe$' -or $_.Program -match 'garlic' }) {
  $rule = $filter | Get-NetFirewallRule
  if ($rule.Direction -ne 'Inbound') { continue }
  $rules += [pscustomobject]@{ program = [string]$filter.Program; action = [string]$rule.Action; enabled = [string]$rule.Enabled; profile = [string]$rule.Profile }
}
$byName = Get-NetFirewallRule -DisplayName '${RULE_NAME}' | Select-Object -First 1
$profiles = Get-NetConnectionProfile | ForEach-Object { [pscustomobject]@{ alias = [string]$_.InterfaceAlias; category = [string]$_.NetworkCategory } }
[pscustomobject]@{ rules = @($rules); portRule = [bool]$byName; profiles = @($profiles) } | ConvertTo-Json -Depth 4 -Compress
`;

// Function = App Program
// Rules for this app's python.exe: any InfamousGTA6 Editor folder (installed,
// portable unpack folders, temporary folders the portable used before).
const isAppPython = program => /(?:infamous|garlic)/i.test(program) && /python\.exe$/i.test(program);

// Function = Windows Checks
function windowsChecks(data, { exists = fs.existsSync } = {}) {
  const results = [];
  const rules = Array.isArray(data?.rules) ? data.rules : [];
  const appRules = rules.filter(rule => isAppPython(rule.program));
  const blocked = appRules.filter(rule => rule.action === 'Block' && rule.enabled === 'True');
  const stale = appRules.filter(rule => !exists(rule.program));
  const profiles = Array.isArray(data?.profiles) ? data.profiles : [];
  const publicNets = profiles.filter(profile => profile.category === 'Public');
  if (blocked.length) {
    results.push(check('blocked', 'fail', t`Windows blocks the app (block rules: ${blocked.length})`,
      t('Someone clicked Cancel in the Windows firewall window: the PS5 cannot reach the app. Repair the network removes these block rules.'), 'repair'));
  }
  if (data?.portRule) {
    results.push(check('firewall', 'ok', t('The app\'s firewall rule is in place (TCP 1004-1005, UDP 1006)')));
  } else if (appRules.some(rule => rule.action === 'Allow' && rule.enabled === 'True' && exists(rule.program))) {
    results.push(check('firewall', 'ok', t('Windows allows this copy of the app')));
  } else {
    results.push(check('firewall', 'warn', t('No firewall rule lets the PS5 reach this copy of the app'),
      t('Windows asks once per folder, and a portable exe unpacks to a new folder at every version. Repair the network adds one rule by port that stays valid.'), 'repair'));
  }
  if (stale.length) {
    results.push(check('stale', 'info', t`Old firewall rules for folders that no longer exist: ${stale.length}`,
      t('Left by earlier portable versions. Repair the network removes them.'), 'repair'));
  }
  if (publicNets.length) {
    results.push(check('profile', 'warn', t`Network "${publicNets.map(profile => profile.alias).join(', ')}" is set to Public`,
      t('Works when the app is allowed on Public networks, but Private is the usual choice at home. Repair the network sets it to Private.'), 'repair'));
  } else if (profiles.length) {
    results.push(check('profile', 'ok', t('The network is set to Private')));
  }
  return results;
}

// Function = Windows Repair Script
// Runs elevated (one administrator approval): port rule, Private network,
// block rules of the app's python.exe and rules of missing folders removed.
function windowsRepairScript(ports = {}) {
  const tcp = [Number(ports.sourcePort) || 1004, Number(ports.dataPort) || 1005].filter(port => port > 0 && port < 65536).join(',');
  const udp = Number(ports.discoveryPort) || 1006;
  return `
$ErrorActionPreference = 'Stop'
Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' } | ForEach-Object { Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Private }
Get-NetFirewallRule -DisplayName '${RULE_NAME}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName '${RULE_NAME}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${tcp} -Profile Private,Public | Out-Null
New-NetFirewallRule -DisplayName '${RULE_NAME}' -Direction Inbound -Action Allow -Protocol UDP -LocalPort ${udp} -Profile Private,Public | Out-Null
foreach ($filter in Get-NetFirewallApplicationFilter | Where-Object { $_.Program -match 'garlic' -and $_.Program -match 'python\\.exe$' }) {
  $rule = $filter | Get-NetFirewallRule
  if ($rule.Action -eq 'Block' -or -not (Test-Path -LiteralPath $filter.Program)) { $rule | Remove-NetFirewallRule }
}
exit 0
`;
}

// Function = macOS Checks
function macChecks({ globalState = '' } = {}) {
  const on = /enabled|State = 1|State = 2/i.test(globalState);
  return [
    check('mac-local', 'info', t('macOS 15 and later: allow Local Network'),
      t('System Settings → Privacy & Security → Local Network → turn InfamousGTA6 Editor on. Without it macOS hides the PS5 from the app.')),
    on ? check('mac-firewall', 'info', t('The macOS firewall is on'),
      t('If macOS asked whether to accept incoming connections for InfamousGTA6 Editor or python3, answer Allow. System Settings → Network → Firewall → Options shows the choice.'))
      : check('mac-firewall', 'ok', t('The macOS firewall is off')),
  ];
}

// Function = Linux Checks
function linuxChecks({ ufw = false, firewalld = false } = {}) {
  if (ufw) return [check('linux-firewall', 'warn', t('The ufw firewall is active'), t('Open the app\'s ports: sudo ufw allow 1004:1005/tcp && sudo ufw allow 1006/udp'))];
  if (firewalld) {
    return [check('linux-firewall', 'warn', t('The firewalld firewall is active'),
      t('Open the app\'s ports: sudo firewall-cmd --add-port=1004-1005/tcp --add-port=1006/udp --permanent && sudo firewall-cmd --reload'))];
  }
  return [check('linux-firewall', 'ok', t('No ufw or firewalld firewall is active'))];
}

// Function = Is Active
function serviceActive(name, run = childProcess.execFile) {
  return new Promise(resolve => {
    run('systemctl', ['is-active', name], { timeout: 4000 }, (error, stdout) => resolve(!error && String(stdout).trim() === 'active'));
  });
}

module.exports = {
  cards, cardChecks, reachChecks, windowsChecks, windowsRepairScript, macChecks, linuxChecks, ping, serviceActive,
  sameSubnet, isAppPython, WINDOWS_READ, RULE_NAME,
};
