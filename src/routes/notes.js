'use strict';
// 데일리 묵상 · 설교 노트 · 설교 카테고리
const db = require('../db');
const { insertMany } = require('../db/bulk');
const { route, readBody } = require('../http');
const { today, isDate, nowIso, str, httpError, parseJson } = require('../util');
const { cleanRanges, cleanPassages } = require('../bible');
const P = require('../plan');

// ---------- 데일리 묵상 ----------
route('GET', '/api/daily', async (req, res, { user }) => {
  const list = (await db.all('SELECT date, ranges, title, verse, substr(content, 1, 140) AS preview FROM daily_logs WHERE user_id = ? ORDER BY date DESC LIMIT 365', user.id))
    .map(r => ({ ...r, ranges: parseJson(r.ranges, []) }));
  return { list };
});

route('GET', '/api/daily/:date', async (req, res, { user, params }) => {
  if (!isDate(params.date)) throw httpError(400, '날짜 형식 오류');
  const row = await db.get('SELECT * FROM daily_logs WHERE user_id = ? AND date = ?', user.id, params.date);
  const { plan } = await P.buildPlan(user, params.date, 1);
  return { log: row ? { ...row, ranges: parseJson(row.ranges, []) } : null, plan: plan[0] };
});

route('PUT', '/api/daily/:date', async (req, res, { user, params }) => {
  const date = params.date;
  if (!isDate(date)) throw httpError(400, '날짜 형식 오류');
  if (date > today()) throw httpError(400, '미래 날짜에는 기록할 수 없습니다');
  const body = await readBody(req);
  const ranges = cleanRanges(body.ranges);
  await db.tx(async t => {
    await t.run(`INSERT INTO daily_logs (user_id, date, ranges, title, verse, content, updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT (user_id, date) DO UPDATE SET ranges = excluded.ranges, title = excluded.title, verse = excluded.verse, content = excluded.content, updated_at = excluded.updated_at`,
      user.id, date, JSON.stringify(ranges), str(body.title, 200), str(body.verse, 2000), str(body.content, 50000), nowIso());
    // 이 날짜의 데일리 기록에서 온 읽음 표시를 다시 계산 → 실시간 계획 수정
    // (트래킹을 리셋한 날 이전의 노트를 고칠 때는 새 읽기표를 건드리지 않음)
    if (user.round_started && date < user.round_started) return;
    await t.run(`DELETE FROM chapter_reads WHERE user_id = ? AND round = ? AND read_date = ? AND source = 'daily'`, user.id, user.current_round, date);
    const rows = [];
    for (const r of ranges) for (let c = r.from; c <= r.to; c++) rows.push([user.id, user.current_round, r.book, c, date, 'daily']);
    await insertMany(t, 'chapter_reads', ['user_id', 'round', 'book', 'chapter', 'read_date', 'source'], rows, 'ON CONFLICT DO NOTHING');
  });
  return { ok: true, ...await P.checkCompletion(user) };
});

route('DELETE', '/api/daily/:date', async (req, res, { user, params }) => {
  await db.tx(async t => {
    await t.run('DELETE FROM daily_logs WHERE user_id = ? AND date = ?', user.id, params.date);
    await t.run(`DELETE FROM chapter_reads WHERE user_id = ? AND round = ? AND read_date = ? AND source = 'daily'`, user.id, user.current_round, params.date);
  });
  return { ok: true };
});

// ---------- 설교 노트 ----------
route('GET', '/api/sermons', async (req, res, { user }) => ({
  sermons: (await db.all('SELECT * FROM sermons WHERE user_id = ? ORDER BY date DESC, id DESC', user.id)).map(P.sermonOut),
}));

function sermonFields(body, user) {
  if (!isDate(body.date)) throw httpError(400, '날짜를 입력해 주세요');
  const service = P.userCategories(user).includes(body.service) ? body.service : ''; // '' = 분류 없음
  return [body.date, service, str(body.title, 200), str(body.preacher, 100), JSON.stringify(cleanPassages(body.passages)), str(body.notes, 100000)];
}

route('POST', '/api/sermons', async (req, res, { user }) => {
  const f = sermonFields(await readBody(req), user);
  const now = nowIso();
  const row = await db.get('INSERT INTO sermons (user_id, date, service, title, preacher, passages, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id', user.id, ...f, now, now);
  return { ok: true, id: row.id };
});

route('PUT', '/api/sermons/:id', async (req, res, { user, params }) => {
  const f = sermonFields(await readBody(req), user);
  const r = await db.run('UPDATE sermons SET date = ?, service = ?, title = ?, preacher = ?, passages = ?, notes = ?, updated_at = ? WHERE id = ? AND user_id = ?', ...f, nowIso(), Number(params.id), user.id);
  if (!r.changes) throw httpError(404, '없는 설교 노트');
  return { ok: true };
});

route('PUT', '/api/sermons/:id/review', async (req, res, { user, params }) => {
  const body = await readBody(req);
  const r = await db.run('UPDATE sermons SET review_note = ?, reviewed_at = ? WHERE id = ? AND user_id = ?', str(body.review_note, 50000), nowIso(), Number(params.id), user.id);
  if (!r.changes) throw httpError(404, '없는 설교 노트');
  return { ok: true };
});

route('DELETE', '/api/sermons/:id', async (req, res, { user, params }) => {
  await db.run('DELETE FROM sermons WHERE id = ? AND user_id = ?', Number(params.id), user.id);
  return { ok: true };
});

// ---------- 설교 노트 카테고리 (추가·이름 변경·삭제·순서) ----------
function cleanCategoryName(v) {
  const n = str(v, 40).replace(/\s+/g, ' ').trim();
  if (!n || n.length > 20) throw httpError(400, '카테고리 이름은 1~20자로 입력해 주세요');
  if (n === '전체') throw httpError(400, '"전체"는 카테고리 이름으로 쓸 수 없어요');
  return n;
}
const saveCategories = (q, user, list) => q.run('UPDATE users SET categories = ? WHERE id = ?', JSON.stringify(list), user.id);

route('GET', '/api/categories', (req, res, { user }) => ({ categories: P.userCategories(user) }));

route('POST', '/api/categories', async (req, res, { user }) => {
  const list = P.userCategories(user);
  const name = cleanCategoryName((await readBody(req, 1e3)).name);
  if (list.includes(name)) throw httpError(409, '이미 있는 카테고리예요');
  if (list.length >= 30) throw httpError(400, '카테고리는 30개까지 만들 수 있어요');
  await saveCategories(db, user, [...list, name]);
  return { categories: [...list, name] };
});

route('PUT', '/api/categories', async (req, res, { user }) => {
  const body = await readBody(req, 1e4);
  let list = P.userCategories(user);
  if (body.rename) {
    const from = str(body.rename.from, 40), to = cleanCategoryName(body.rename.to);
    if (!list.includes(from)) throw httpError(404, '없는 카테고리예요');
    if (from !== to && list.includes(to)) throw httpError(409, '이미 있는 카테고리예요');
    list = list.map(x => (x === from ? to : x));
    await db.tx(async t => {
      await saveCategories(t, user, list);
      await t.run('UPDATE sermons SET service = ? WHERE user_id = ? AND service = ?', to, user.id, from);
    });
  } else if (Array.isArray(body.order)) {
    const order = body.order.filter(x => list.includes(x));
    if (order.length !== list.length) throw httpError(400, '순서 정보가 올바르지 않아요');
    list = order;
    await saveCategories(db, user, list);
  }
  return { categories: list };
});

route('DELETE', '/api/categories', async (req, res, { user }) => {
  const name = str((await readBody(req, 1e3)).name, 40);
  const list = P.userCategories(user).filter(x => x !== name);
  // 그 카테고리의 노트는 지우지 않고 "분류 없음"으로
  await db.tx(async t => {
    await saveCategories(t, user, list);
    await t.run("UPDATE sermons SET service = '' WHERE user_id = ? AND service = ?", user.id, name);
  });
  return { categories: list };
});
