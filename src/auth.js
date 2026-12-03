'use strict';
// 비밀번호(scrypt) · 세션(랜덤 토큰, DB엔 해시만) · 로그인 시도 제한
const crypto = require('node:crypto');
const config = require('./config');
const db = require('./db');

const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  const [alg, s, k] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = Buffer.from(k, 'base64');
  const test = crypto.scryptSync(pw, Buffer.from(s, 'base64'), key.length, SCRYPT);
  return crypto.timingSafeEqual(key, test);
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex')); // 없는 아이디도 같은 시간이 걸리게

// 복구 코드: 헷갈리는 글자를 뺀 32자(0-9, A-Z 중 I L O U 제외) × 16자리 = 80비트, XXXX-XXXX-XXXX-XXXX
const RC_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function newRecoveryCode() {
  const bytes = crypto.randomBytes(16);
  const chars = [...bytes].map(b => RC_ALPHABET[b % 32]).join('');
  return chars.match(/.{4}/g).join('-');
}
// 입력을 표준 형태로 (소문자·공백·하이픈 무시, O→0, I/L→1)
const normalizeRecoveryCode = s => String(s || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
const recoveryHash = code => crypto.createHash('sha256').update('bibleblog-recovery:' + normalizeRecoveryCode(code)).digest('hex');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

const USER_COLUMNS = 'u.id, u.username, u.current_round, u.translation, u.plan, u.categories, u.completed_count, u.round_started';

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await db.run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)',
    sha256(token), userId, now, now + config.SESSION_DAYS * 864e5);
  return token;
}
const sessionCookie = (token, maxAge) =>
  `sid=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${config.COOKIE_SECURE ? '; Secure' : ''}`;
const loginCookie = async userId => sessionCookie(await createSession(userId), config.SESSION_DAYS * 86400);
const tokenOf = req => (req.headers.cookie || '').match(/(?:^|;\s*)sid=([A-Za-z0-9_-]+)/)?.[1] || null;
async function getUser(req) {
  const token = tokenOf(req);
  if (!token) return null;
  const row = await db.get(`SELECT ${USER_COLUMNS}, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, sha256(token));
  if (!row || row.expires_at < Date.now()) return null;
  return row;
}

// 실패 시도 제한: 15분에 8회 (IP·아이디·AI 요청 각각)
const attempts = new Map();
function limited(key) {
  const a = attempts.get(key);
  return !!a && a.count >= 8 && Date.now() - a.first < 15 * 60e3;
}
function fail(key) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > 15 * 60e3) attempts.set(key, { count: 1, first: Date.now() });
  else a.count++;
}
const clearAttempts = key => attempts.delete(key);
setInterval(() => { for (const [k, a] of attempts) if (Date.now() - a.first > 15 * 60e3) attempts.delete(k); }, 30 * 60e3).unref();

// 프록시(Render는 Cloudflare 경유) 뒤에서는 프록시가 넣어 주는 실제 접속 IP 헤더 사용
function clientIp(req) {
  if (config.TRUST_PROXY) {
    const h = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0];
    if (h && h.trim()) return h.trim();
  }
  return req.socket.remoteAddress;
}

module.exports = { newRecoveryCode, normalizeRecoveryCode, recoveryHash, hashPassword, verifyPassword, DUMMY_HASH, sha256, USER_COLUMNS, createSession, sessionCookie, loginCookie, tokenOf, getUser, limited, fail, clearAttempts, clientIp };
