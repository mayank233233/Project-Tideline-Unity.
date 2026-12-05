import http from 'node:http';
import { attachMultiplayer } from './multiplayer.js';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_ROOT = path.resolve(ROOT, 'public');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number.parseInt(process.env.PORT || '8080', 10);
const VENDOR_FILES = new Map([
  ['/vendor/babylon.js', path.resolve(ROOT, 'node_modules/babylonjs/babylon.js')],
  ['/vendor/babylonjs.loaders.js', path.resolve(ROOT, 'node_modules/babylonjs-loaders/babylonjs.loaders.min.js')]
]);
const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.gltf', 'model/gltf+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon']
]);

function sendText(res, status, message) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(message);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(res, 405, 'Method not allowed');
  }

  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return sendText(res, 400, 'Bad request');
  }

  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, project: 'ZERO HOUR', mode: 'authoritative-multiplayer-test', renderer: 'Babylon.js WebGL 1' }));
  }

  if (urlPath === '/') urlPath = '/index.html';
  const vendorPath = VENDOR_FILES.get(urlPath);
  const filePath = vendorPath || path.resolve(PUBLIC_ROOT, '.' + urlPath);
  if (!vendorPath && !filePath.startsWith(PUBLIC_ROOT + path.sep) && filePath !== path.join(PUBLIC_ROOT, 'index.html')) {
    return sendText(res, 403, 'Forbidden');
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    return sendText(res, vendorPath ? 503 : 404, vendorPath
      ? 'Babylon.js dependencies are not installed. Run npm install in the zero-hour directory.'
      : 'Not found');
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': TYPES.get(ext) || 'application/octet-stream',
    'Cache-Control': vendorPath ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).on('error', () => {
    if (!res.headersSent) sendText(res, 500, 'File read failed');
    else res.destroy();
  }).pipe(res);
});

const multiplayer = attachMultiplayer(server);

server.listen(PORT, HOST, () => {
  console.log('ZERO HOUR local build: http://' + HOST + ':' + PORT);
  console.log('Babylon.js WebGL 1 renderer; authoritative multiplayer test sessions enabled.');
});

function shutdown() {
  multiplayer.close();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);