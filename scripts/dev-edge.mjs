#!/usr/bin/env node
// Quad — local stand-in for the production edge (deploy/Caddyfile). One port for every host:
// /api/* (including the WebSocket upgrade) goes to the API, everything else to the web app, and the
// Host header is passed through untouched so host-based routing behaves exactly as in production.
//
//   node scripts/dev-edge.mjs                      # :8088 -> api :3001, web :3002
//   open http://afterclass.localhost:8088          # the platform
//   open http://quad.afterclass.localhost:8088     # Quad (needs QUAD_TENANT_HOSTS, see docs/DEVELOPMENT.md)
//
// The iPhone app speaks https only. With EDGE_CERT and EDGE_KEY (files) this port answers in https:
// scripts/ios/pictures.sh makes a throwaway pair the simulator is told to trust.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const PORT = Number(process.env.EDGE_PORT ?? 8088);
const API = new URL(process.env.EDGE_API ?? 'http://127.0.0.1:3001');
const WEB = new URL(process.env.EDGE_WEB ?? 'http://127.0.0.1:3002');

const upstreamFor = (url = '/') => (url === '/api' || url.startsWith('/api/') ? API : WEB);

const TLS = process.env.EDGE_CERT && process.env.EDGE_KEY ? { cert: readFileSync(process.env.EDGE_CERT), key: readFileSync(process.env.EDGE_KEY) } : null;
const PROTO = TLS ? 'https' : 'http';

const answer = (req, res) => {
  if (process.env.EDGE_VERBOSE) process.stdout.write(`${req.method} ${req.url?.split('?')[0]} ${req.headers['user-agent'] ?? ''}\n`);
  const upstream = upstreamFor(req.url);
  const proxied = http.request(
    {
      host: upstream.hostname,
      port: upstream.port,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, 'x-forwarded-proto': PROTO, 'x-forwarded-for': req.socket.remoteAddress ?? '' },
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  proxied.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end('upstream unavailable');
  });
  // A browser that hangs up is hung up on upstream too, as Caddy does: a live stream ends when its page is left.
  res.on('close', () => proxied.destroy());
  req.pipe(proxied);
};
const server = TLS ? https.createServer(TLS, answer) : http.createServer(answer);

// WebSocket (and Next dev HMR) upgrades: replay the handshake to the upstream and splice the sockets.
server.on('upgrade', (req, socket, head) => {
  const upstream = upstreamFor(req.url);
  const up = net.connect(Number(upstream.port), upstream.hostname, () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  const close = () => {
    up.destroy();
    socket.destroy();
  };
  up.on('error', close);
  socket.on('error', close);
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`edge on ${PROTO}://127.0.0.1:${PORT}  (api ${API.host}, web ${WEB.host})\n`);
});
