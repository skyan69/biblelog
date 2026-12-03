'use strict';
// 통독 플랜 설계: 질문 → 제안(규칙 + AI) → 적용 (이어서 유지 / 새로 시작)
const db = require('../db');
const { insertMany } = require('../db/bulk');
const ai = require('../ai');
const { route, readBody } = require('../http');
const { today, sundayOf, str } = require('../util');
const { TOTAL_CHAPTERS, PRIOR_DATE, ORDERS, orderLabel } = require('../bible');
const A = require('../auth');
const P = require('../plan');

route('GET', '/api/plan', async (req, res, { user }) => {
  const plan = P.userPlan(user);
  const { n } = await db.get('SELECT COUNT(*) AS n FROM chapter_reads WHERE user_id = ? AND round = ?', user.id, user.current_round);
  return { plan, label: orderLabel(plan), orders: ORDERS, ai: !!ai.provider, finished: n >= TOTAL_CHAPTERS, readCount: n, total: TOTAL_CHAPTERS };
});

route('POST', '/api/plan/propose', async (req, res, { user }) => {
  const answers = await readBody(req, 1e4);
  const draft = P.ruleProposal(answers);
  let proposal = P.cleanProposal({ ...draft, source: 'rule' }), aiError = null;
  const note = str(answers.note, 1000).trim();
  if (ai.provider) {
    if (A.limited('ai:' + user.id)) aiError = 'AI 요청이 많아 기본 설계로 만들었어요. 잠시 후 다시 시도해 주세요.';
    else {
      A.fail('ai:' + user.id);
      try { proposal = await P.aiProposal(answers, draft); }
      catch (e) { console.error('[ai] 플랜 설계 실패:', e.status || '', e.message); aiError = 'AI 연결에 실패해 기본 설계로 만들었어요.'; }
    }
  }
  const pv = await P.previewFor(user, proposal, answers.tracking === 'reset' && !!user.plan);
  if (!proposal.message) proposal.message = P.templateMessage(proposal, pv.plan[0]?.planned);
  return {
    proposal, aiError, noteIgnored: !!note && proposal.source !== 'ai',
    label: orderLabel(proposal), preview: pv.plan, estFinish: pv.estFinish, readCount: pv.readCount, remaining: pv.remaining,
  };
});

route('POST', '/api/plan/apply', async (req, res, { user }) => {
  const body = await readBody(req, 1e5);
  const p = P.cleanProposal(body);
  const stored = { order: p.order, quota: p.quota, books: p.books, later: p.later, start: p.start, ntStart: p.ntStart, message: p.message, source: p.source, createdAt: new Date().toISOString() };
  // reset: 지금까지의 읽기표는 보관만 하고 새 트래킹 시작 (묵상·설교 노트는 그대로)
  const reset = body.reset === true && !!user.plan;
  await db.tx(async t => {
    let round = user.current_round;
    if (reset) {
      round += 1;
      await t.run('UPDATE users SET current_round = ?, round_started = ? WHERE id = ?', round, today(), user.id);
    }
    await t.run(`DELETE FROM chapter_reads WHERE user_id = ? AND round = ? AND source = 'prior'`, user.id, round);
    const rows = [];
    for (const r of p.prior) for (let c = r.from; c <= r.to; c++) rows.push([user.id, round, r.book, c, PRIOR_DATE, 'prior']);
    await insertMany(t, 'chapter_reads', ['user_id', 'round', 'book', 'chapter', 'read_date', 'source'], rows, 'ON CONFLICT DO NOTHING');
    await t.run('UPDATE users SET plan = ? WHERE id = ?', JSON.stringify(stored), user.id);
    // 이번 주 위클리 리포트를 새 플랜으로 다시 만들도록 삭제
    await t.run('DELETE FROM weekly_reports WHERE user_id = ? AND week_start = ?', user.id, sundayOf(today()));
  });
  return { ok: true };
});
