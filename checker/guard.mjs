// URL guard for the store checker: a visitor-supplied address must point at a public website, never at this server's own
// network (loopback, private ranges, cloud metadata). Used on the first URL, on every request the page makes, on the final
// URL after redirects, and on every hop of the server-side fetches (robots.txt, Shopify's agent endpoint).
import { lookup } from 'node:dns/promises';
import net from 'node:net';

export class GuardError extends Error {}

// Accepts what a person types: "mystore.com", "www.mystore.com/products", "https://…".
export function normalizeInput(raw, opts = {}) {
  let s = String(raw ?? '').trim();
  if (!s) throw new GuardError('Enter your store’s web address.');
  if (s.length > 2048) throw new GuardError('That address is too long.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { throw new GuardError('That doesn’t look like a web address.'); }
  checkShape(u, opts);
  u.hash = '';
  return u;
}

function checkShape(u, opts = {}) {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new GuardError('Only http and https addresses can be checked.');
  if (u.username || u.password) throw new GuardError('Addresses with a username or password can’t be checked.');
  if (opts.allowPrivate) return; // local tests only
  if (u.port && u.port !== '80' && u.port !== '443') throw new GuardError('Only the standard web ports (80 and 443) can be checked.');
  const host = bare(u.hostname);
  if (!host.includes('.') && !net.isIP(host)) throw new GuardError('Enter a full address, like mystore.com.');
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/i.test(host)) throw new GuardError('That address isn’t on the public internet.');
}

const bare = h => h.replace(/^\[|\]$/g, '').toLowerCase();

const v4 = ip => ip.split('.').map(Number);
const inV4 = (ip, base, bits) => {
  const a = v4(ip).reduce((n, o) => (n << 8) + o, 0) >>> 0, b = v4(base).reduce((n, o) => (n << 8) + o, 0) >>> 0;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
};
const PRIVATE_V4 = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]];

// Expand an IPv6 address to 8 groups of numbers.
function v6groups(ip) {
  let s = ip;
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) { const [a, b, c, d] = v4(tail[1]); s = s.slice(0, -tail[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`; }
  const [head, rest] = s.split('::');
  const h = head ? head.split(':') : [], r = rest !== undefined ? (rest ? rest.split(':') : []) : null;
  const groups = r === null ? h : [...h, ...Array(8 - h.length - r.length).fill('0'), ...r];
  return groups.map(g => parseInt(g || '0', 16));
}

export function isPrivateIP(ip) {
  ip = bare(ip);
  if (net.isIPv4(ip)) return PRIVATE_V4.some(([b, n]) => inV4(ip, b, n));
  if (!net.isIPv6(ip)) return true; // not an IP we understand: refuse
  const g = v6groups(ip);
  const embeddedV4 = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (g.every(x => x === 0)) return true;                                   // ::
  if (g.slice(0, 7).every(x => x === 0) && g[7] === 1) return true;         // ::1
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return isPrivateIP(embeddedV4()); // ::ffff:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateIP(embeddedV4());    // 64:ff9b::/96 (NAT64)
  if ((g[0] & 0xfe00) === 0xfc00) return true;                              // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true;                              // fe80::/10 link local
  if ((g[0] & 0xff00) === 0xff00) return true;                              // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;                      // documentation
  return false;
}

// opts.resolve(host) → [{address}] (defaults to DNS); opts.allowPrivate is for local tests only.
export async function checkHost(hostname, opts = {}) {
  const host = bare(hostname);
  if (opts.allowPrivate) return;
  if (net.isIP(host)) { if (isPrivateIP(host)) throw new GuardError('That address isn’t on the public internet.'); return; }
  const resolve = opts.resolve ?? (h => lookup(h, { all: true, verbatim: true }));
  let addrs;
  try { addrs = await resolve(host); } catch { throw new GuardError(`We couldn’t find ${host}. Check the spelling?`); }
  if (!addrs?.length || addrs.some(a => isPrivateIP(a.address))) throw new GuardError('That address isn’t on the public internet.');
}

export async function guardUrl(u, opts = {}) {
  const url = typeof u === 'string' ? new URL(u) : u;
  checkShape(url, opts);
  await checkHost(url.hostname, opts);
  return url;
}

// Per-scan cache so a page's many requests to the same host cost one DNS lookup.
export function hostGate(opts = {}) {
  const seen = new Map();
  return url => {
    const u = new URL(url);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return Promise.resolve(true);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return Promise.resolve(false);
    if (u.port && u.port !== '80' && u.port !== '443' && !opts.allowPrivate) return Promise.resolve(false);
    if (!seen.has(u.hostname)) seen.set(u.hostname, checkHost(u.hostname, opts).then(() => true, () => false));
    return seen.get(u.hostname);
  };
}

// fetch() that re-checks every redirect hop and caps time and size.
export async function guardedFetch(url, init = {}, opts = {}) {
  const { fetchImpl = fetch, maxRedirects = 3, timeoutMs = 5000, maxBytes = 512 * 1024 } = opts;
  let current = new URL(url);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await guardUrl(current, opts);
    const res = await fetchImpl(current, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current);
      if (init.method && init.method !== 'GET') return { status: res.status, url: current.href, text: '' };
      continue;
    }
    const reader = res.body?.getReader();
    let text = '', bytes = 0;
    if (reader) {
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > maxBytes) { reader.cancel(); break; }
        text += dec.decode(value, { stream: true });
      }
    }
    return { status: res.status, url: current.href, contentType: res.headers.get('content-type') ?? '', text };
  }
  throw new GuardError('Too many redirects.');
}
