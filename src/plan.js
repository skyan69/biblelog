'use strict';
// 통독 계획 계산 · 통계 · 위클리/아침 리포트 · 완독 처리 · 플랜 제안(규칙 + AI)
const db = require('./db');
const ai = require('./ai');
const { today, addDays, sundayOf, nowIso, str, parseJson } = require('./util');
const {
  TOTAL_CHAPTERS, OT, NT, PRIOR_DATE, ORDERS, bookOf, validChapter,
  quotaOf, orderLabel, idxIn, baseOrder, sequenceFor, chaptersOfBooks, cleanRanges,
} = require('./bible');

const userPlan = user => (user.plan ? parseJson(user.plan, null) : null);
const userCategories = user => { const a = parseJson(user.categories || '[]', []); return Array.isArray(a) ? a.filter(x => typeof x === 'string') : []; };
const sermonOut = s => ({ ...s, passages: parseJson(s.passages, []) });
const sortCh = arr => arr.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const readRows = user => db.all('SELECT book, chapter, read_date, source FROM chapter_reads WHERE user_id = ? AND round = ?', user.id, user.current_round);

// from부터 days일 계획. opts.plan / opts.rows: 플랜 제안 미리보기용 (저장 전 가정)
async function buildPlan(user, from, days, opts = {}) {
  const rows = opts.rows || await readRows(user);
  const readSet = new Set(rows.map(r => r.book * 1000 + r.chapter));
  const byDate = {};
  for (const r of rows) if (r.read_date !== PRIOR_DATE) (byDate[r.read_date] ||= []).push([r.book, r.chapter]);
  const t = today();
  const doneToday = (byDate[t] || []).length;
  const thePlan = 'plan' in opts ? opts.plan : userPlan(user);
  const Q = quotaOf(thePlan);
  const unread = sequenceFor(thePlan).filter(([b, c]) => !readSet.has(b * 1000 + c));
  const plan = [];
  let idx = 0;
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    if (date < t) { plan.push({ date, past: true, read: sortCh(byDate[date] || []), planned: [] }); continue; }
    const quota = date === t ? Math.max(0, Q - doneToday) : Q;
    const planned = unread.slice(idx, idx + quota);
    idx += quota;
    plan.push({ date, today: date === t, read: date === t ? sortCh(byDate[t] || []) : [], planned });
  }
  const remaining = unread.length;
  const daysLeft = Math.ceil(Math.max(0, remaining - Math.max(0, Q - doneToday)) / Q);
  const estFinish = remaining === 0 ? null : addDays(t, daysLeft);
  return { plan, readCount: readSet.size, remaining, estFinish, byDate, doneToday, quota: Q, rows };
}

function stats(byDate, Q) {
  const t = today();
  let streak = 0;
  let d = (byDate[t] || []).length ? t : addDays(t, -1);
  while ((byDate[d] || []).length) { streak++; d = addDays(d, -1); }
  let goalStreak = 0;
  d = (byDate[t] || []).length >= Q ? t : addDays(t, -1);
  while ((byDate[d] || []).length >= Q) { goalStreak++; d = addDays(d, -1); }
  return { streak, goalStreak };
}

// 이번 주(일요일 시작) 플랜 리포트가 없으면 만들어 저장 (매주 일요일 스케줄러 + 접속 시)
async function ensureWeeklyReport(user) {
  const ws = sundayOf(today());
  if (await db.get('SELECT 1 AS x FROM weekly_reports WHERE user_id = ? AND week_start = ?', user.id, ws)) return;
  const { plan, readCount, remaining, estFinish, byDate, quota } = await buildPlan(user, ws, 7);
  const prevStart = addDays(ws, -7);
  const lastWeek = [];
  for (let i = 0; i < 7; i++) { const date = addDays(prevStart, i); lastWeek.push({ date, count: (byDate[date] || []).length }); }
  const sermons = (await db.all('SELECT id, date, service, title, passages FROM sermons WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date',
    user.id, prevStart, addDays(ws, -1))).map(sermonOut);
  const data = {
    weekStart: ws, weekEnd: addDays(ws, 6), generatedAt: nowIso(),
    plan: plan.map(p => ({ date: p.date, planned: p.past ? p.read : [...p.read, ...p.planned] })),
    lastWeek: { start: prevStart, end: addDays(ws, -1), days: lastWeek, total: lastWeek.reduce((s, x) => s + x.count, 0), daysMet: lastWeek.filter(x => x.count >= quota).length },
    quota,
    totals: { read: readCount, remaining, percent: Math.round(readCount / TOTAL_CHAPTERS * 1000) / 10, estFinish },
    sermons,
  };
  await db.run('INSERT INTO weekly_reports (user_id, week_start, data, created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING', user.id, ws, JSON.stringify(data), nowIso());
}

// 현재 트래킹에서 1189장을 모두 읽으면 통독 1회 기록 (같은 트래킹은 한 번만)
async function checkCompletion(user) {
  const { n } = await db.get('SELECT COUNT(*) AS n FROM chapter_reads WHERE user_id = ? AND round = ?', user.id, user.current_round);
  if (n < TOTAL_CHAPTERS) return { completed: false };
  return db.tx(async t => {
    const ins = await t.run('INSERT INTO completions (user_id, round, completed_at) VALUES (?,?,?) ON CONFLICT DO NOTHING', user.id, user.current_round, today());
    if (!ins.changes) return { completed: false };
    await t.run('UPDATE users SET completed_count = completed_count + 1 WHERE id = ?', user.id);
    const { completed_count: count } = await t.get('SELECT completed_count FROM users WHERE id = ?', user.id);
    return { completed: true, count };
  });
}

// 아침 리포트: 오늘 이전의 가장 최근 설교 날짜 — 다음 설교가 기록될 때까지 계속 보여줌
async function morningReport(user, date) {
  const last = (await db.get('SELECT MAX(date) AS d FROM sermons WHERE user_id = ? AND date < ?', user.id, date))?.d;
  if (!last) return { date: null, sermons: [] };
  return { date: last, sermons: (await db.all('SELECT * FROM sermons WHERE user_id = ? AND date = ? ORDER BY id', user.id, last)).map(sermonOut) };
}

// ---------- 플랜 제안 ----------
const posOf = p => { const b = Number(p?.book), c = Number(p?.chapter); return validChapter(b, c) ? [b, c] : null; };
const refStr = pos => (pos ? `${bookOf(pos[0]).name} ${pos[1]}장` : '');
function compressRanges(chs) {
  const out = [];
  for (const [b, c] of chs) {
    const last = out[out.length - 1];
    if (last && last.book === b && last.to === c - 1) last.to = c;
    else out.push({ book: b, from: c, to: c });
  }
  return out;
}
function cleanBooks(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(Number).filter(id => Number.isInteger(id) && id >= 1 && id <= 66))];
}

// 규칙 기반 플랜 (AI가 없거나 실패해도 항상 동작)
function ruleProposal(a) {
  const order = ORDERS[a.order] ? a.order : 'canonical';
  const status = ['new', 'continue', 'custom'].includes(a.status) ? a.status : 'new';
  const quota = quotaOf(a);
  const books = cleanBooks(a.books);
  // 건너뛴 책: later = 계획 맨 뒤로 미루기 (앞부분 읽음 표시에서도 제외), read = 이미 읽음으로 표시
  const skip = cleanBooks(a.skip);
  const skipMode = a.skipMode === 'read' ? 'read' : 'later';
  const later = order !== 'free' && skipMode === 'later' ? skip : [];
  const skipRead = skipMode === 'read' || order === 'free' ? chaptersOfBooks(skip) : [];
  const notLater = list => (later.length ? list.filter(([b]) => !later.includes(b)) : list);
  let start = null, ntStart = null, prior = [];
  if (order === 'free') return { order, quota, books: [], later: [], start, ntStart, prior: compressRanges(skipRead) };
  const nextIn = (list, pos) => list[(idxIn(list, pos) + 1) % list.length];
  const upTo = (list, pos) => list.slice(0, idxIn(list, pos) + 1);
  if (order === 'parallel') {
    const ot = posOf(a.otPos), nt = posOf(a.ntPos);
    if (status === 'continue') {
      const ol = notLater(OT), nl = notLater(NT);
      if (ot && ot[0] <= 39) { start = nextIn(ol, ot); if (a.markPrior) prior.push(...upTo(ol, ot)); }
      if (nt && nt[0] >= 40) { ntStart = nextIn(nl, nt); if (a.markPrior) prior.push(...upTo(nl, nt)); }
    } else if (status === 'custom') {
      if (ot && ot[0] <= 39) start = ot;
      if (nt && nt[0] >= 40) ntStart = nt;
    }
  } else {
    const pos = posOf(a.pos), base = notLater(baseOrder(order, { books }));
    if (status === 'continue' && pos) { start = nextIn(base, pos); if (a.markPrior) prior = upTo(base, pos); }
    else if (status === 'custom' && pos) start = pos;
  }
  prior.push(...skipRead);
  return { order, quota, books: order === 'custom' ? books : [], later, start, ntStart, prior: compressRanges(prior) };
}

// 제안 검증 (AI 출력·클라이언트 입력 모두 이 함수를 통과)
function cleanProposal(p) {
  const order = ORDERS[p.order] ? p.order : 'canonical';
  let start = posOf({ book: p.start?.[0], chapter: p.start?.[1] });
  let ntStart = posOf({ book: p.ntStart?.[0], chapter: p.ntStart?.[1] });
  if (order === 'parallel') { if (start && start[0] > 39) start = null; if (ntStart && ntStart[0] < 40) ntStart = null; }
  else ntStart = null;
  if (order === 'free') start = null;
  return {
    order, quota: quotaOf(p), books: order === 'custom' ? cleanBooks(p.books) : [], later: order === 'free' ? [] : cleanBooks(p.later), start, ntStart,
    prior: cleanRanges(p.prior, 400), message: str(p.message, 1500).trim(), source: p.source === 'ai' ? 'ai' : 'rule',
  };
}

async function aiProposal(answers, draft) {
  const statusLabel = { new: '처음부터 시작', continue: '통독 중 (이어서)', custom: '원하는 곳부터 시작' }[answers.status] || '처음부터 시작';
  const input = [
    `통독 상황: ${statusLabel}`,
    `원하는 순서: ${ORDERS[draft.order]}${draft.books?.length ? ' — ' + draft.books.map(id => bookOf(id).name).join(' → ') : ''}`,
    `하루 분량: ${draft.quota}장`,
    answers.order === 'parallel'
      ? `구약 위치: ${refStr(posOf(answers.otPos)) || '없음'} / 신약 위치: ${refStr(posOf(answers.ntPos)) || '없음'}`
      : `위치: ${refStr(posOf(answers.pos)) || '없음'}`,
    answers.status === 'continue' ? `앞부분 읽음 표시: ${answers.markPrior ? '예' : '아니오'}` : '',
    `자유 메모: ${str(answers.note, 1000).trim() || '(없음)'}`,
    `draft: ${JSON.stringify({ order: draft.order, start: draft.start, nt_start: draft.ntStart, book_order: draft.books, prior_read: draft.prior })}`,
  ].filter(Boolean).join('\n');
  const o = await ai.askPlan(input);
  return cleanProposal({
    order: o.order,
    start: o.start_book ? [o.start_book, o.start_chapter || 1] : null,
    ntStart: o.nt_start_book ? [o.nt_start_book, o.nt_start_chapter || 1] : null,
    prior: o.prior_read, message: o.message, source: 'ai',
    books: o.book_order, quota: draft.quota, later: draft.later, // 분량·나중에 읽을 책은 사용자가 정한 값 유지
  });
}

function templateMessage(p, firstDay) {
  const first = firstDay ? firstDay.map(([b, c]) => `${bookOf(b).abbr} ${c}`).join(', ') : '';
  const priorN = p.prior.reduce((s, r) => s + r.to - r.from + 1, 0);
  return [
    p.order === 'free' ? `순서 없이 자유롭게 하루 ${p.quota}장씩 읽고 기록해요. 읽은 장은 읽기표에서 누르거나 데일리 묵상에서 기록하면 돼요.` : `${orderLabel(p)} 플랜으로 읽어요.`,
    priorN ? `이전에 읽은 ${priorN}장은 읽기표에 채워 두었어요.` : '',
    p.later?.length ? `${p.later.map(id => bookOf(id).name).join(', ')}은(는) 다른 책을 다 읽은 뒤 맨 마지막에 읽도록 미뤄 두었어요.` : '',
    first && p.order !== 'free' ? `오늘 첫 분량은 ${first}장이에요.` : '',
  ].filter(Boolean).join(' ');
}

// 제안 미리보기 (reset: 새로 시작하면 지금 읽기표 없이 계산)
async function previewFor(user, p, reset = false) {
  const rows = reset ? [] : (await readRows(user)).filter(r => r.source !== 'prior');
  for (const r of p.prior) for (let c = r.from; c <= r.to; c++) rows.push({ book: r.book, chapter: c, read_date: PRIOR_DATE, source: 'prior' });
  return buildPlan(user, today(), 7, { plan: p, rows });
}

module.exports = {
  userPlan, userCategories, sermonOut, readRows, buildPlan, stats, ensureWeeklyReport, checkCompletion, morningReport,
  ruleProposal, cleanProposal, aiProposal, templateMessage, previewFor,
};
