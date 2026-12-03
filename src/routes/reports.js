'use strict';
// 위클리 플랜 리포트 · 아침 리포트
const db = require('../db');
const { route } = require('../http');
const { today, sundayOf } = require('../util');
const P = require('../plan');

route('GET', '/api/reports/weekly', async (req, res, { user }) => {
  if (user.plan) await P.ensureWeeklyReport(user);
  const list = (await db.all('SELECT data FROM weekly_reports WHERE user_id = ? ORDER BY week_start DESC LIMIT 52', user.id)).map(r => JSON.parse(r.data));
  const live = await P.buildPlan(user, sundayOf(today()), 7);
  return { reports: list, live: live.plan };
});

route('GET', '/api/reports/morning', async (req, res, { user }) => {
  // current: 지금 걸려 있는 아침 리포트(가장 최근 설교), history: 지난 설교 날짜별 묶음
  const t = today();
  const current = await P.morningReport(user, t);
  const rows = await db.all('SELECT * FROM sermons WHERE user_id = ? AND date < ? ORDER BY date DESC, id DESC LIMIT 200', user.id, t);
  const map = new Map();
  for (const r of rows) {
    if (r.date === current.date) continue;
    if (!map.has(r.date)) map.set(r.date, []);
    map.get(r.date).push(P.sermonOut(r));
  }
  return { today: t, current, history: [...map].map(([date, sermons]) => ({ date, sermons })) };
});
