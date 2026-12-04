const http = require('node:http');
const https = require('node:https');
const { randomInt } = require('node:crypto');

const targets = Object.fromEntries(Object.entries({
  monolith: 'MONOLITH_URL', movies: 'MOVIES_SERVICE_URL', events: 'EVENTS_SERVICE_URL'
}).map(([service, variable]) => [service, new URL(process.env[variable])]));
const gradual = process.env.GRADUAL_MIGRATION ?? 'true';
const percent = Number(process.env.MOVIES_MIGRATION_PERCENT ?? 0);
if (!['true', 'false'].includes(gradual) || !Number.isInteger(percent) || percent < 0 || percent > 100) {
  throw new Error('Invalid migration settings');
}

function endToEnd(headers) {
  const result = { ...headers };
  for (const name of ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer',
    'proxy-authorization', 'proxy-authenticate', ...(headers.connection ?? '').split(',')]) {
    delete result[name.trim().toLowerCase()];
  }
  return result;
}

http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/health') return res.end('Strangler Fig Proxy is healthy');
  let service = 'monolith';
  if (/^\/api\/events(?:\/|$)/.test(path)) service = 'events';
  if (path === '/api/movies/health') service = 'movies';
  else if (/^\/api\/movies(?:\/|$)/.test(path) && (gradual === 'false' || randomInt(100) < percent)) service = 'movies';
  const target = targets[service];
  const transport = target.protocol === 'https:' ? https : http;
  const upstream = transport.request(target, {
    method: req.method, path: req.url, headers: { ...endToEnd(req.headers), host: target.host }
  }, reply => {
    res.writeHead(reply.statusCode, { ...endToEnd(reply.headers), 'x-cinemaabyss-upstream': service });
    reply.on('error', () => res.destroy());
    reply.pipe(res);
  });
  upstream.setTimeout(10000, () => upstream.destroy(new Error('Upstream timeout')));
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502).end('Upstream unavailable');
  });
  res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
  req.pipe(upstream);
}).listen(Number(process.env.PORT ?? 8000));
