'use strict';
/*
 * 바이블로그 — 성경 묵상 트래커 서버
 *
 *   src/config.js        환경 설정
 *   src/db/              DB (Supabase Postgres ↔ 로컬 SQLite), 스키마
 *   src/auth.js          비밀번호·세션·시도 제한
 *   src/bible.js         성경 구조·통독 순서·본문
 *   src/plan.js          계획 계산·리포트·완독·플랜 제안
 *   src/ai.js            AI 플랜 설계 (Gemini / Claude, 선택)
 *   src/backup.js        자동 백업
 *   src/http.js          응답·라우터·정적 파일
 *   src/routes/*.js      API
 */
const http = require('node:http');
const config = require('./src/config');
const db = require('./src/db');
const { send, serveStatic, handleApi } = require('./src/http');
const { today, weekday } = require('./src/util');
const { USER_COLUMNS } = require('./src/auth');
const { ensureWeeklyReport } = require('./src/plan');
const { scheduleBackups } = require('./src/backup');

for (const r of ['auth', 'tracking', 'plan', 'reports', 'notes', 'data']) require('./src/routes/' + r);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { 'Content-Type': 'text/plain' });
  serveStatic(req, res, url.pathname);
});

// 10분마다: 만료 세션 정리, 일요일(한국 시간)이면 위클리 플랜 리포트 생성
async function tick() {
  try {
    await db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    if (weekday(today()) === 0) {
      const users = await db.all(`SELECT ${USER_COLUMNS} FROM users u WHERE u.plan IS NOT NULL`);
      for (const u of users) await ensureWeeklyReport(u).catch(e => console.error('[weekly]', e.message));
    }
  } catch (e) { console.error('[tick]', e.message); }
}

async function main() {
  await db.init();
  console.log(`[db] ${db.dialect === 'postgres' ? 'Supabase(Postgres) 연결됨' : 'SQLite: ' + db.file}`);
  scheduleBackups();
  tick();
  setInterval(tick, 10 * 60e3).unref();
  server.listen(config.PORT, () => console.log(`바이블로그: http://localhost:${config.PORT}`));
}

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  if (db.dialect === 'sqlite') await require('./src/backup').backupNow('shutdown');
  await db.close().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch(e => { console.error('시작 실패:', e.message); process.exit(1); });
