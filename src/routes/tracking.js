'use strict';
// 내 정보 · 대시보드 · 읽음 표시 · 프로필(통독 횟수)
const db = require('../db');
const { route, readBody } = require('../http');
const { today, httpError, isDate } = require('../util');
const { TOTAL_CHAPTERS, PRIOR_DATE, validChapter, quotaOf, orderLabel, translations, defaultTr } = require('../bible');
const P = require('../plan');

route('GET', '/api/me', (req, res, { user }) => ({
  username: user.username, round: user.current_round,
  translation: translations().some(t => t.code === user.translation) ? user.translation : defaultTr(),
  today: today(), quota: quotaOf(P.userPlan(user)), categories: P.userCategories(user), completedCount: user.completed_count,
}));

route('PUT', '/api/me/translation', async (req, res, { user }) => {
  const { translation } = await readBody(req, 1e3);
  if (!translations().some(t => t.code === translation)) throw httpError(400, '지원하지 않는 번역본');
  await db.run('UPDATE users SET translation = ? WHERE id = ?', translation, user.id);
  return { ok: true };
});

route('GET', '/api/dashboard', async (req, res, { user }) => {
  if (user.plan) await P.ensureWeeklyReport(user);
  const t = today();
  const { plan, readCount, remaining, estFinish, byDate, doneToday, quota, rows } = await P.buildPlan(user, t, 7);
  const reads = {}, prior = {};
  for (const r of rows) {
    (reads[r.book] ||= []).push(r.chapter);
    if (r.source === 'prior') (prior[r.book] ||= []).push(r.chapter);
  }
  const up = P.userPlan(user);
  const [wr, morning, logged, dayRows, logRows] = await Promise.all([
    db.get('SELECT data FROM weekly_reports WHERE user_id = ? ORDER BY week_start DESC LIMIT 1', user.id),
    P.morningReport(user, t),
    db.get('SELECT 1 AS x FROM daily_logs WHERE user_id = ? AND date = ?', user.id, t),
    // 모든 트래킹(회독)에 걸친 날짜별 읽은 장 수 — 플랜을 새로 시작해도 달력 기록은 남음
    db.all('SELECT read_date AS d, COUNT(*) AS n FROM chapter_reads WHERE user_id = ? AND read_date <> ? GROUP BY read_date', user.id, PRIOR_DATE),
    db.all('SELECT date FROM daily_logs WHERE user_id = ?', user.id),
  ]);
  return {
    today: t, quota, doneToday, plan, reads, prior, round: user.current_round, completedCount: user.completed_count,
    planInfo: up ? { order: up.order, label: orderLabel(up), message: up.message, free: up.order === 'free' } : null,
    finished: readCount >= TOTAL_CHAPTERS,
    totals: { read: readCount, remaining, total: TOTAL_CHAPTERS, percent: Math.round(readCount / TOTAL_CHAPTERS * 1000) / 10, estFinish },
    stats: P.stats(byDate, quota),
    weekly: wr ? JSON.parse(wr.data) : null,
    morning,
    dailyLogged: !!logged,
    calendar: { counts: Object.fromEntries(dayRows.map(r => [r.d, r.n])), logs: logRows.map(r => r.date) },
  };
});

route('POST', '/api/reads', async (req, res, { user }) => {
  const { book, chapter, read, date } = await readBody(req, 1e3);
  const b = Number(book), c = Number(chapter);
  if (!validChapter(b, c)) throw httpError(400, '잘못된 장');
  if (read) {
    await db.run(`INSERT INTO chapter_reads (user_id, round, book, chapter, read_date, source) VALUES (?,?,?,?,?, 'manual') ON CONFLICT DO NOTHING`,
      user.id, user.current_round, b, c, isDate(date) ? date : today());
  } else {
    await db.run('DELETE FROM chapter_reads WHERE user_id = ? AND round = ? AND book = ? AND chapter = ?', user.id, user.current_round, b, c);
  }
  return { ok: true, ...(read ? await P.checkCompletion(user) : {}) };
});

// (예전 화면 호환) 새 회독 — 지금은 플랜 바꾸기의 "새로 시작"을 사용
route('POST', '/api/round/new', async (req, res, { user }) => {
  await db.run('UPDATE users SET current_round = current_round + 1, plan = NULL, round_started = ? WHERE id = ?', today(), user.id);
  return { ok: true, round: user.current_round + 1 };
});

// 프로필: 통독 횟수 (사이트 이전 통독 포함해 직접 수정 가능) · 이 사이트에서 완독한 기록
route('GET', '/api/profile', async (req, res, { user }) => ({
  username: user.username, completedCount: user.completed_count,
  hasRecoveryCode: !!(await db.get('SELECT recovery_hash FROM users WHERE id = ?', user.id))?.recovery_hash,
  completions: await db.all('SELECT round, completed_at FROM completions WHERE user_id = ? ORDER BY completed_at DESC', user.id),
  trackingSince: user.round_started,
}));
route('PUT', '/api/profile', async (req, res, { user }) => {
  const n = Number((await readBody(req, 1e3)).completedCount);
  if (!Number.isInteger(n) || n < 0 || n > 999) throw httpError(400, '통독 횟수는 0~999 사이 숫자로 입력해 주세요');
  await db.run('UPDATE users SET completed_count = ? WHERE id = ?', n, user.id);
  return { completedCount: n };
});
