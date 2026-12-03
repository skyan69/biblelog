'use strict';
// 응답·요청 본문·정적 파일·라우터
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { httpError } = require('./util');
const { getUser, tokenOf } = require('./auth');

const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  ...(config.COOKIE_SECURE ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};

function send(res, status, body, headers = {}) {
  const raw = Buffer.isBuffer(body) || typeof body === 'string';
  res.writeHead(status, { ...SEC_HEADERS, ...(raw ? {} : { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }), ...headers });
  res.end(raw ? body : JSON.stringify(body));
}

function readBody(req, limit = 5e6) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(httpError(413, '요청이 너무 큽니다')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(httpError(400, '잘못된 JSON')); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
function serveStatic(req, res, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return send(res, 400, 'Bad request', { 'Content-Type': 'text/plain' }); }
  if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.normalize(path.join(config.PUBLIC_DIR, p));
  if (!file.startsWith(config.PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden', { 'Content-Type': 'text/plain' });
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    send(res, 200, data, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  });
}

// ---------- 라우터 ----------
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler, auth: opts.auth !== false });
}

async function handleApi(req, res, url) {
  try {
    // CSRF 방어: 상태 변경 요청은 커스텀 헤더 + 동일 출처 필수 (쿠키는 SameSite=Strict)
    if (req.method !== 'GET') {
      if (req.headers['x-requested-with'] !== 'fetch') throw httpError(403, '잘못된 요청');
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) throw httpError(403, '잘못된 출처');
    }
    const r = routes.find(x => x.method === req.method && x.re.test(url.pathname));
    if (!r) throw httpError(404, '없는 API');
    const m = url.pathname.match(r.re);
    const ctx = { params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])), query: Object.fromEntries(url.searchParams) };
    if (r.auth) {
      ctx.user = await getUser(req);
      if (!ctx.user) throw httpError(401, '로그인이 필요합니다');
      ctx.token = tokenOf(req);
    }
    const out = await r.handler(req, res, ctx);
    if (!res.headersSent) send(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : '서버 오류가 발생했습니다' });
  }
}

module.exports = { send, readBody, serveStatic, route, handleApi };
