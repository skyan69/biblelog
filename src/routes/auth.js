'use strict';
// 회원가입 · 로그인 · 로그아웃 · 비밀번호 변경
const config = require('../config');
const db = require('../db');
const { route, readBody } = require('../http');
const { str, httpError } = require('../util');
const A = require('../auth');

route('GET', '/api/config', () => ({ allowSignup: config.ALLOW_SIGNUP }), { auth: false });

route('POST', '/api/auth/signup', async (req, res) => {
  if (!config.ALLOW_SIGNUP) throw httpError(403, '회원가입이 비활성화되어 있습니다');
  const ip = A.clientIp(req);
  if (A.limited('signup:' + ip)) throw httpError(429, '잠시 후 다시 시도해 주세요');
  A.fail('signup:' + ip); // 가입 시도 자체를 제한
  const { username, password } = await readBody(req, 1e4);
  const u = str(username, 40).trim();
  if (!/^[A-Za-z0-9가-힣_.-]{3,30}$/.test(u)) throw httpError(400, '아이디는 3~30자의 한글/영문/숫자/_.- 만 가능합니다');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw httpError(400, '비밀번호는 8자 이상이어야 합니다');
  if (await db.get('SELECT 1 AS x FROM users WHERE lower(username) = lower(?)', u)) throw httpError(409, '이미 사용 중인 아이디입니다');
  let row;
  const recoveryCode = A.newRecoveryCode(); // 가입 때 한 번만 보여 주는 복구 코드
  try { row = await db.get('INSERT INTO users (username, pw_hash, recovery_hash) VALUES (?,?,?) RETURNING id', u, A.hashPassword(password), A.recoveryHash(recoveryCode)); }
  catch (e) { if (/unique|UNIQUE/.test(e.message)) throw httpError(409, '이미 사용 중인 아이디입니다'); throw e; }
  res.setHeader('Set-Cookie', await A.loginCookie(row.id));
  return { ok: true, recoveryCode };
}, { auth: false });

route('POST', '/api/auth/login', async (req, res) => {
  const { username, password } = await readBody(req, 1e4);
  const u = str(username, 40).trim();
  const ip = A.clientIp(req);
  if (A.limited('ip:' + ip) || A.limited('user:' + u.toLowerCase())) throw httpError(429, '로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요');
  const row = await db.get('SELECT id, pw_hash FROM users WHERE lower(username) = lower(?)', u);
  const ok = A.verifyPassword(str(password, 200), row ? row.pw_hash : A.DUMMY_HASH) && !!row;
  if (!ok) { A.fail('ip:' + ip); A.fail('user:' + u.toLowerCase()); throw httpError(401, '아이디 또는 비밀번호가 올바르지 않습니다'); }
  A.clearAttempts('user:' + u.toLowerCase());
  res.setHeader('Set-Cookie', await A.loginCookie(row.id));
  return { ok: true };
}, { auth: false });

route('POST', '/api/auth/logout', async (req, res, { token }) => {
  await db.run('DELETE FROM sessions WHERE token_hash = ?', A.sha256(token));
  res.setHeader('Set-Cookie', A.sessionCookie('', 0));
  return { ok: true };
});

route('POST', '/api/auth/password', async (req, res, { user }) => {
  const { current, next } = await readBody(req, 1e4);
  const row = await db.get('SELECT pw_hash FROM users WHERE id = ?', user.id);
  if (!A.verifyPassword(str(current, 200), row.pw_hash)) throw httpError(400, '현재 비밀번호가 올바르지 않습니다');
  if (typeof next !== 'string' || next.length < 8 || next.length > 200) throw httpError(400, '새 비밀번호는 8자 이상이어야 합니다');
  await db.tx(async t => {
    await t.run('UPDATE users SET pw_hash = ? WHERE id = ?', A.hashPassword(next), user.id);
    await t.run('DELETE FROM sessions WHERE user_id = ?', user.id); // 다른 기기 모두 로그아웃
  });
  res.setHeader('Set-Cookie', await A.loginCookie(user.id));
  return { ok: true };
});

// ---------- 아이디·비밀번호 찾기 (복구 코드) ----------
// 복구 코드로 사용자 찾기 — 틀린 시도는 IP별로 제한 (15분 8회)
async function userByRecoveryCode(req, code) {
  const ip = A.clientIp(req);
  if (A.limited('recover:' + ip)) throw httpError(429, '시도가 너무 많아요. 15분 후 다시 시도해 주세요');
  if (A.normalizeRecoveryCode(code).length !== 16) { A.fail('recover:' + ip); throw httpError(400, '복구 코드는 16자리예요 (예: ABCD-1234-EFGH-5678)'); }
  const row = await db.get('SELECT id, username FROM users WHERE recovery_hash = ?', A.recoveryHash(code));
  if (!row) { A.fail('recover:' + ip); throw httpError(404, '이 복구 코드와 맞는 계정이 없어요'); }
  return row;
}

// 아이디 찾기
route('POST', '/api/auth/recover/find', async req => {
  const { code } = await readBody(req, 1e3);
  const row = await userByRecoveryCode(req, code);
  return { username: row.username };
}, { auth: false });

// 비밀번호 재설정 → 다른 기기 로그아웃, 쓴 복구 코드는 폐기하고 새 코드 발급, 바로 로그인
route('POST', '/api/auth/recover/reset', async (req, res) => {
  const { code, password } = await readBody(req, 1e4);
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw httpError(400, '새 비밀번호는 8자 이상이어야 합니다');
  const row = await userByRecoveryCode(req, code);
  const recoveryCode = A.newRecoveryCode();
  await db.tx(async t => {
    await t.run('UPDATE users SET pw_hash = ?, recovery_hash = ? WHERE id = ?', A.hashPassword(password), A.recoveryHash(recoveryCode), row.id);
    await t.run('DELETE FROM sessions WHERE user_id = ?', row.id);
  });
  A.clearAttempts('user:' + row.username.toLowerCase());
  res.setHeader('Set-Cookie', await A.loginCookie(row.id));
  return { ok: true, username: row.username, recoveryCode };
}, { auth: false });

// 설정: 새 복구 코드 만들기 (현재 비밀번호 확인, 예전 코드는 바로 무효)
route('POST', '/api/auth/recovery-code', async (req, res, { user }) => {
  const { current } = await readBody(req, 1e4);
  const row = await db.get('SELECT pw_hash FROM users WHERE id = ?', user.id);
  if (!A.verifyPassword(str(current, 200), row.pw_hash)) throw httpError(400, '현재 비밀번호가 올바르지 않습니다');
  const recoveryCode = A.newRecoveryCode();
  await db.run('UPDATE users SET recovery_hash = ? WHERE id = ?', A.recoveryHash(recoveryCode), user.id);
  return { recoveryCode };
});
