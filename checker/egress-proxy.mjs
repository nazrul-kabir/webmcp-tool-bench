// A tiny forward proxy that every scan's browser traffic goes through. For each connection it resolves the host itself,
// refuses non-public addresses, and connects to the address it vetted. That covers what request interception can't:
// redirect hops, and DNS answers that change between the check and the connection (DNS rebinding).
// Chromium is pointed at it with a per-context proxy and bypass "<-loopback>", so loopback goes through it too.
import http from 'node:http';
import net from 'node:net';
import { lookup } from 'node:dns/promises';
import { isPrivateIP } from './guard.mjs';

// opts: { allowPrivate, resolve(host) → [{address}], connectTo: { host: 'ip:port' } (tests only) }
export async function startEgressProxy(opts = {}) {
  const stats = { allowed: 0, refused: 0, refusedHosts: new Set() };
  const vet = async (host, port) => {
    host = host.replace(/^\[|\]$/g, '').toLowerCase();
    const override = opts.connectTo?.[host];
    if (!opts.allowPrivate && port !== 80 && port !== 443) return null;
    let address;
    if (net.isIP(host)) address = host;
    else {
      try {
        const addrs = await (opts.resolve ?? (h => lookup(h, { all: true, verbatim: true })))(host);
        if (!addrs?.length || (!opts.allowPrivate && addrs.some(a => isPrivateIP(a.address)))) return null;
        address = addrs[0].address;
      } catch { return null; }
    }
    if (!opts.allowPrivate && isPrivateIP(address)) return null;
    if (override) { const [h, p] = override.split(':'); return { address: h, port: Number(p) }; }
    return { address, port };
  };
  const refuse = host => { stats.refused++; stats.refusedHosts.add(host); };
  // Every socket, both sides. server.close() waits for all connections to end, and a CONNECT tunnel that a store keeps busy
  // (analytics, chat, event streams) never ends by itself, so close() destroys them all.
  const sockets = new Set();
  const track = sock => { if (!sockets.has(sock)) { sockets.add(sock); sock.once('close', () => sockets.delete(sock)); } return sock; };

  const server = http.createServer(async (req, res) => {           // plain http: absolute-URI requests
    let u; try { u = new URL(req.url); } catch { res.writeHead(400).end(); return; }
    const target = await vet(u.hostname, Number(u.port || 80));
    if (!target) { refuse(u.hostname); res.writeHead(403).end('blocked by checker'); return; }
    stats.allowed++;
    const up = http.request({ host: target.address, port: target.port, method: req.method, path: u.pathname + u.search,
      headers: { ...req.headers, host: u.host }, timeout: 15000 }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('socket', track).on('error', () => res.destroy()).on('timeout', () => up.destroy());
    req.pipe(up);
  });
  server.on('connect', async (req, client, head) => {             // https: CONNECT host:port
    const [host, portStr] = req.url.startsWith('[') ? [req.url.slice(1, req.url.indexOf(']')), req.url.split(']:')[1]] : req.url.split(':');
    const target = await vet(host, Number(portStr || 443));
    if (!target) { refuse(host); client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    stats.allowed++;
    const up = track(net.connect(target.port, target.address, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) up.write(head);
      up.pipe(client); client.pipe(up);
    }));
    up.setTimeout(20000, () => up.destroy());
    up.on('error', () => client.destroy()); client.on('error', () => up.destroy());
  });
  server.on('connection', track);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server: `http://127.0.0.1:${server.address().port}`, stats,
    close: () => new Promise(r => { server.close(() => r()); for (const sock of sockets) sock.destroy(); }) };
}
