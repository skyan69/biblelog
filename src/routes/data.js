'use strict';
// 성경 본문 · 내 데이터 내보내기/복원 · 상태 확인
const db = require('../db');
const { insertMany } = require('../db/bulk');
const { route, readBody, send } = require('../http');
const { today, isDate, nowIso, str, httpError, parseJson } = require('../util');
const { validChapter, cleanRanges, cleanPassages, translations, defaultTr, getChapter } = require('../bible');
const P = require('../plan');
const { backupNow } = require('../backup');

route('GET', '/api/bible/translations', () => ({ translations: translations(), default: defaultTr() }));
route('GET', '/api/bible/:tr/:book/:chapter', async (req, res, { params }) => {
  const b = Number(params.book), c = Number(params.chapter);
  if (!validChapter(b, c)) throw httpError(400, '잘못된 장');
  try { return { verses: await getChapter(params.tr.toUpperCase(), b, c) }; }
  catch (e) { if (e.status) throw e; throw httpError(502, '성경 본문을 불러오지 못했습니다 (' + e.message + ')'); }
});

// ---------- 내 데이터 내보내기 / 복원 (사용자 단위) ----------
route('GET', '/api/export', async (req, res, { user }) => {
  const data = {
    app: 'bible-tracker', version: 1, exportedAt: nowIso(), username: user.username, round: user.current_round,
    plan: user.plan, categories: P.userCategories(user), completedCount: user.completed_count,
    reads: await db.all('SELECT round, book, chapter, read_date, source FROM chapter_reads WHERE user_id = ?', user.id),
    daily: await db.all('SELECT date, ranges, title, verse, content, updated_at FROM daily_logs WHERE user_id = ?', user.id),
    sermons: await db.all('SELECT date, service, title, preacher, passages, notes, review_note, reviewed_at, created_at, updated_at FROM sermons WHERE user_id = ?', user.id),
    weekly: await db.all('SELECT week_start, data, created_at FROM weekly_reports WHERE user_id = ?', user.id),
    completions: await db.all('SELECT round, completed_at FROM completions WHERE user_id = ?', user.id),
  };
  send(res, 200, JSON.stringify(data, null, 1), {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="bibleblog-${today()}.json"`,
  });
});

route('POST', '/api/import', async (req, res, { user }) => {
  const d = await readBody(req, 50e6);
  if (d.app !== 'bible-tracker' || !Array.isArray(d.reads)) throw httpError(400, '올바른 백업 파일이 아닙니다');
  await backupNow('before-import');
  const now = nowIso();
  await db.tx(async t => {
    for (const tb of ['chapter_reads', 'daily_logs', 'sermons', 'weekly_reports', 'completions']) await t.run(`DELETE FROM ${tb} WHERE user_id = ?`, user.id);
    await insertMany(t, 'chapter_reads', ['user_id', 'round', 'book', 'chapter', 'read_date', 'source'],
      d.reads.filter(x => validChapter(Number(x.book), Number(x.chapter)) && isDate(x.read_date))
        .map(x => [user.id, Number(x.round) || 1, Number(x.book), Number(x.chapter), x.read_date, ['daily', 'prior'].includes(x.source) ? x.source : 'manual']),
      'ON CONFLICT DO NOTHING');
    await insertMany(t, 'daily_logs', ['user_id', 'date', 'ranges', 'title', 'verse', 'content', 'updated_at'],
      [...new Map((d.daily || []).filter(x => isDate(x.date)).map(x => [x.date, x])).values()]
        .map(x => [user.id, x.date, JSON.stringify(cleanRanges(parseJson(x.ranges || '[]', []))), str(x.title, 200), str(x.verse, 2000), str(x.content, 50000), str(x.updated_at, 40) || now]));
    await insertMany(t, 'sermons', ['user_id', 'date', 'service', 'title', 'preacher', 'passages', 'notes', 'review_note', 'reviewed_at', 'created_at', 'updated_at'],
      (d.sermons || []).filter(x => isDate(x.date))
        .map(x => [user.id, x.date, str(x.service, 40), str(x.title, 200), str(x.preacher, 100), JSON.stringify(cleanPassages(parseJson(x.passages || '[]', []))), str(x.notes, 100000), str(x.review_note, 50000), x.reviewed_at || null, str(x.created_at, 40) || now, str(x.updated_at, 40) || now]));
    await insertMany(t, 'weekly_reports', ['user_id', 'week_start', 'data', 'created_at'],
      (d.weekly || []).filter(x => isDate(x.week_start)).map(x => [user.id, x.week_start, str(x.data, 1e6), str(x.created_at, 40) || now]), 'ON CONFLICT DO NOTHING');
    await insertMany(t, 'completions', ['user_id', 'round', 'completed_at'],
      (d.completions || []).filter(x => Number.isInteger(x.round) && isDate(x.completed_at)).map(x => [user.id, x.round, x.completed_at]), 'ON CONFLICT DO NOTHING');
    let plan = null;
    if (d.plan) { const pp = parseJson(d.plan, null); if (pp) plan = JSON.stringify(P.cleanProposal(pp)); }
    const cats = Array.isArray(d.categories) ? [...new Set(d.categories.filter(x => typeof x === 'string').map(x => x.trim().slice(0, 20)).filter(x => x && x !== '전체'))].slice(0, 30) : null;
    const count = Number.isInteger(d.completedCount) && d.completedCount >= 0 ? Math.min(999, d.completedCount) : null;
    await t.run('UPDATE users SET current_round = ?, plan = COALESCE(?, plan), categories = COALESCE(?, categories), completed_count = COALESCE(?, completed_count) WHERE id = ?',
      Math.max(1, Number(d.round) || 1), plan, cats && JSON.stringify(cats), count, user.id);
  });
  return { ok: true };
});
