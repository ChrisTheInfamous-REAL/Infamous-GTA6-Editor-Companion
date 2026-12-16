const net = require('node:net');
const os = require('node:os');

function ipv4Number(address) {
  return address.split('.').reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
}

function ipv4String(value) {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join('.');
}

function broadcastAddress(address, netmask) {
  const network = ipv4Number(address) & ipv4Number(netmask);
  return ipv4String((network | ~ipv4Number(netmask)) >>> 0);
}

const VIRTUAL_ADAPTER_RE = /(wsl|vethernet|hyper-?v|vmware|vmnet|virtualbox|vbox|tailscale|wireguard|nordlynx|openvpn|vpn|tap-?windows|wintun|zerotier|hamachi|docker|podman|loopback|radmin)/i;

function isVirtualAdapterName(name) {
  return VIRTUAL_ADAPTER_RE.test(String(name || ''));
}

function discoveryRoutes(interfaces = os.networkInterfaces()) {
  const physical = [];
  const fallback = [];
  const seen = new Set();
  const add = (list, bind, target) => {
    const key = `${bind}/${target}`;
    if (!seen.has(key)) {
      seen.add(key);
      list.push({ bind, target });
    }
  };

  for (const [name, addresses] of Object.entries(interfaces)) {
    const targetList = isVirtualAdapterName(name) ? fallback : physical;
    for (const item of addresses || []) {
      if (item.internal || item.family !== 'IPv4' || !net.isIPv4(item.address)) continue;
      if (item.address.startsWith('169.254.')) continue;
      const netmask = net.isIPv4(item.netmask || '') ? item.netmask : '255.255.255.0';
      add(targetList, item.address, broadcastAddress(item.address, netmask));
    }
  }

  const routes = physical.length ? [...physical, ...fallback] : fallback;
  if (!routes.length) routes.push({ bind: '', target: '255.255.255.255' });
  return routes;
}

module.exports = { broadcastAddress, discoveryRoutes, isVirtualAdapterName };
