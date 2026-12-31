'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.resolve(__dirname);
const API_URL = 'https://reliablesmm.com/api/v2';

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function providerRequest(action) {
  const key = process.env.RELIABLESMM_API_KEY;
  if (!key) throw new Error('ReliableSMM API key is not configured on the server.');
  const body = new URLSearchParams({ key, action });
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('The provider API returned HTTP ' + response.status + '.');
  const data = await response.json();
  if (!Array.isArray(data) && (data.error || data.message && !data.services)) {
    throw new Error(String(data.error || data.message).slice(0, 240));
  }
  return data;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return send(res, 200, { ok: true, service: 'TrustBoost GH API', providerKeyConfigured: Boolean(process.env.RELIABLESMM_API_KEY) });
  }
  if (req.method === 'GET' && url.pathname === '/api/smm/balance') {
    try {
      const data = await providerRequest('balance');
      if (!data || typeof data !== 'object' || data.balance === undefined || data.error) {
        return send(res, 502, { error: String(data?.error || 'Unexpected balance response from provider.') });
      }
      return send(res, 200, { balance: String(data.balance), currency: String(data.currency || 'unknown') });
    } catch (error) {
      return send(res, 502, { error: error.message || 'Could not contact the provider.' });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/smm/services') {
    try {
      const data = await providerRequest('services');
      if (!Array.isArray(data)) return send(res, 502, { error: 'Unexpected service catalogue response from provider.' });
      const services = data.map(item => ({
        service: String(item.service ?? ''),
        name: String(item.name ?? ''),
        type: String(item.type ?? ''),
        category: String(item.category ?? ''),
        rate: Number(item.rate),
        min: Number(item.min),
        max: Number(item.max),
        refill: Boolean(item.refill),
        cancel: Boolean(item.cancel)
      })).filter(item => item.service && item.name && Number.isFinite(item.rate));
      return send(res, 200, { services, count: services.length, currency: 'USD' });
    } catch (error) {
      return send(res, 502, { error: error.message || 'Could not contact the provider.' });
    }
  }
  if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'API route not found.' });

  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' });
  const routePath = (url.pathname === '/admin' || url.pathname === '/admin/') ? '/admin.html' : url.pathname;
  let requested = decodeURIComponent(routePath === '/' ? '/index.html' : routePath);
  const file = path.resolve(ROOT, '.' + requested);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 403, { error: 'Forbidden.' });
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    const ext = path.extname(file).toLowerCase();
    const types = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.webp':'image/webp', '.ico':'image/x-icon' };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'x-content-type-options':'nosniff' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', () => console.log('TrustBoost GH listening on ' + PORT));
