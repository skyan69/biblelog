'use strict';
// AI 통독 플랜 설계: Gemini(무료 등급) 우선, 없으면 Claude. 둘 다 없으면 null (규칙 기반 설계만 사용)
const config = require('./config');
const { BIBLE, ORDERS } = require('./bible');

const BOOK_LIST = BIBLE.books.map(b => `${b.id} ${b.name}(${b.verses.length}장)`).join(', ');
const SYSTEM = `당신은 한국 교회 성도의 성경 통독 플랜을 설계하는 도우미입니다.
하루에 읽을 장 수는 사용자가 정하며(입력의 '하루 분량') 바꾸지 않습니다. 앱은 순서(order)와 시작 위치, 이미 읽은 범위(prior_read)로 계획을 자동 생성합니다.

순서(order):
- canonical: 창세기 1장 → 요한계시록 22장
- nt_first: 마태복음 → 요한계시록 → 창세기 → 말라기
- parallel: 매일 구약과 신약을 약 2:1로 함께 (구약 시작 위치 start_*, 신약 시작 위치 nt_start_*)
- chronological: 역사 흐름순 (창 → 욥 → 출 … 사건 순서, 서신은 사도행전 흐름)
- custom: book_order에 적은 책을 그 순서대로 먼저 읽고, 나머지 책은 성경 순서대로
- free: 순서 없이 자유롭게 읽고 기록 (start는 0, 0)

규칙:
- start_book/start_chapter: 앞으로 처음 읽을 장. 없으면 0, 0 (순서의 처음부터). parallel이면 반드시 구약(1~39권) 위치.
- nt_start_book/nt_start_chapter: parallel일 때만 신약(40~66권) 시작 위치, 그 외에는 0, 0.
- prior_read: 이 앱을 쓰기 전에 이미 읽은 범위. 같은 권 안의 연속 장 범위로 적고(book, from, to), 권을 넘으면 나눠 적습니다. 읽은 표시를 원하지 않으면 빈 배열.
- 순서는 시작 위치에서 끝까지 간 뒤 처음으로 돌아가 아직 안 읽은 장을 이어 읽습니다.
- 사용자가 고른 선택지를 기본으로 하되, 자유 메모에 있는 사정(예: 시편은 이미 읽었다, 복음서를 먼저 읽고 싶다)을 반영해 조정하세요. 초안(draft)은 선택지를 규칙대로 계산한 결과입니다. draft의 prior_read는 메모가 반대하지 않는 한 그대로 유지하고, 메모에서 이미 읽었다고 한 범위를 더하세요.
- 통독에서 "OO 몇 장까지 읽었다/통독 중이다"는 고른 순서의 처음부터 그 장까지 차례로 읽었다는 뜻입니다. 이때 상황 선택과 상관없이 start는 그 다음 장, prior_read는 순서의 처음부터 그 장까지 전부입니다(예: 성경 순서대로 + "로마서 7장까지" → start 로마서 8장, prior_read 창세기 1장~로마서 7장). "그 책만" 읽었다는 뜻이 분명할 때만 그 책 범위로 한정하세요.
- "OO는 이미 읽었다"는 그 범위를 prior_read에 더하는 것이고 시작 위치는 바꾸지 않습니다.
- 메모에서 특정 책 순서를 원하면(예: "복음서 먼저, 그다음 시편") order는 custom, book_order는 그 책 번호들(예: [40,41,42,43,19]). custom이 아니면 book_order는 빈 배열.
- 순서대로 읽고 싶지 않다고 하면 free를 고려하세요.
- 반드시 지정된 JSON 형식 하나만 출력하세요.
- message: 사용자에게 보여줄 2~3문장의 따뜻하고 간결한 한국어 안내. 어디서부터 어떤 순서로 하루 몇 장씩 읽게 되는지, 메모를 어떻게 반영했는지 말해 주세요. 예상 완독일은 앱이 따로 보여주므로 쓰지 마세요.

책 번호: ${BOOK_LIST}`;
const SCHEMA = {
  type: 'object',
  properties: {
    order: { type: 'string', enum: Object.keys(ORDERS) },
    start_book: { type: 'integer' }, start_chapter: { type: 'integer' },
    nt_start_book: { type: 'integer' }, nt_start_chapter: { type: 'integer' },
    book_order: { type: 'array', items: { type: 'integer' } },
    prior_read: {
      type: 'array',
      items: { type: 'object', properties: { book: { type: 'integer' }, from: { type: 'integer' }, to: { type: 'integer' } }, required: ['book', 'from', 'to'], additionalProperties: false },
    },
    message: { type: 'string' },
  },
  required: ['order', 'start_book', 'start_chapter', 'nt_start_book', 'nt_start_chapter', 'book_order', 'prior_read', 'message'],
  additionalProperties: false,
};

// 응답 텍스트에서 JSON 객체만 꺼내기 (앞뒤 설명·코드블록이 붙어도 동작)
function parseJsonLoose(text) {
  if (typeof text !== 'string') throw new Error('AI 응답에 텍스트가 없습니다');
  try { return JSON.parse(text); } catch {}
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('AI 응답이 JSON이 아닙니다');
  return JSON.parse(text.slice(a, b + 1));
}

// ----- Gemini (Interactions API) -----
function geminiText(j) {
  if (typeof j.output_text === 'string') return j.output_text;
  const steps = Array.isArray(j.steps) ? j.steps : Array.isArray(j.outputs) ? j.outputs : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const parts = Array.isArray(steps[i].content) ? steps[i].content : [steps[i]];
    for (let k = parts.length - 1; k >= 0; k--) if (typeof parts[k]?.text === 'string') return parts[k].text;
  }
  return j.candidates?.[0]?.content?.parts?.find(p => typeof p.text === 'string')?.text;
}
async function callGeminiModel(model, input) {
  const res = await fetch(config.GEMINI_BASE_URL + '/v1beta/interactions', {
    method: 'POST',
    headers: { 'x-goog-api-key': config.GEMINI_API_KEY, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({ model, system_instruction: SYSTEM, input, store: false, response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA } }),
    signal: AbortSignal.timeout(60000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error?.message || 'Gemini HTTP ' + res.status), { status: res.status });
  return parseJsonLoose(geminiText(j));
}
async function callGemini(input) {
  let lastErr;
  for (const model of config.GEMINI_MODELS) { // 혼잡(503)·한도(429) 시 다음 무료 모델로
    try { return await callGeminiModel(model, input); }
    catch (e) { lastErr = e; if (![429, 500, 503].includes(e.status)) throw e; console.warn(`[ai] ${model} 사용 불가(${e.status}), 다음 모델 시도`); }
  }
  throw lastErr;
}

// ----- Claude (선택, 유료) -----
let anthropic = null;
if (!config.GEMINI_API_KEY && config.ANTHROPIC_API_KEY) {
  try {
    const mod = require('@anthropic-ai/sdk');
    const Anthropic = mod.default || mod.Anthropic || mod;
    anthropic = new Anthropic();
  } catch (e) { console.error('[ai] @anthropic-ai/sdk 로드 실패:', e.message); }
}
async function callClaude(input) {
  const resp = await anthropic.beta.messages.create({
    model: config.AI_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: input }],
  }, { timeout: 60000, maxRetries: 1 });
  if (resp.stop_reason !== 'end_turn') throw new Error('AI 응답 중단: ' + resp.stop_reason);
  return parseJsonLoose(resp.content.find(b => b.type === 'text')?.text);
}

let provider = config.GEMINI_API_KEY ? 'gemini' : anthropic ? 'claude' : null;
if (provider === 'gemini') console.log(`[ai] Gemini 연결됨 (${config.GEMINI_MODELS.join(' → ')}) — AI 플랜 설계 사용`);
if (provider === 'claude') console.log('[ai] Claude API 연결됨 — AI 플랜 설계 사용');

// 입력 문장 → AI 원본 결과(JSON). 검증은 호출하는 쪽(plan.cleanProposal)에서.
async function askPlan(input) {
  try { return await (provider === 'gemini' ? callGemini(input) : callClaude(input)); }
  catch (e) {
    // 서버 위치(지역) 때문에 막힌 경우는 다시 시도해도 안 되므로 이번 실행 동안 AI를 끔
    if (/location is not supported/i.test(e.message)) { provider = null; console.warn('[ai] 이 서버 지역에서는 Gemini를 쓸 수 없어 AI 플랜 설계를 끕니다 (선택지 기반 설계로 동작)'); }
    throw e;
  }
}

module.exports = { get provider() { return provider; }, askPlan };
