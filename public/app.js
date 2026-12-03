'use strict';
/* 바이블로그 프론트엔드 (바닐라 JS) */
const BOOKS = BIBLE.books;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');

// ---------- 아이콘 ----------
const ICON = {
  // 귀여운 연필 (노랑 몸통 + 분홍 지우개)
  pencil: `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(40 12 12)">
    <rect x="9" y="3.2" width="6" height="12.8" rx="1" fill="#f2c14e"/><rect x="11.2" y="3.2" width="1.6" height="12.8" fill="#e5ad33"/>
    <rect x="9" y="1" width="6" height="3.2" rx="1.6" fill="#ec8fa0"/><rect x="9" y="3.6" width="6" height="1.5" fill="#c9b8a6"/>
    <path d="M9 16h6l-3 5.6z" fill="#f3dcb5"/><path d="M11 19.7h2l-1 1.9z" fill="#4a3530"/></g>
    <path d="M19.5 3.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z" fill="#c69a5b"/></svg>`,
  // 펼친 책 + 하트 (기록 완료)
  book: `<svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2.5 6.5c3.2-1.6 6.3-1.3 9.5.8v12.2c-3.2-2-6.3-2.4-9.5-.9z" fill="#fff3e6" stroke="#a8743f" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M21.5 6.5c-3.2-1.6-6.3-1.3-9.5.8v12.2c3.2-2 6.3-2.4 9.5-.9z" fill="#fbe6d6" stroke="#a8743f" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M12 5.2c-.6-1.1-2.3-1-2.3.4 0 1 1.2 1.8 2.3 2.6 1.1-.8 2.3-1.6 2.3-2.6 0-1.4-1.7-1.5-2.3-.4z" fill="#b23a4e"/></svg>`,
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.5M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>',
};

// 비밀번호 보기 / 숨기기
document.querySelectorAll('.pw-eye').forEach(btn => {
  const input = btn.previousElementSibling;
  const draw = () => {
    const shown = input.type === 'text';
    btn.innerHTML = shown ? ICON.eyeOff : ICON.eye;
    btn.setAttribute('aria-label', shown ? '비밀번호 숨기기' : '비밀번호 보기');
    btn.setAttribute('aria-pressed', String(shown));
  };
  btn.addEventListener('click', e => { e.preventDefault(); input.type = input.type === 'password' ? 'text' : 'password'; draw(); input.focus(); });
  btn._draw = draw;
  draw();
});
let ME = null;
let PLAN_SET = false, PLAN_META = null;
let TRANSLATIONS = [];

// ---------- API ----------
async function api(method, url, body) {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/api/auth')) { showAuth(); throw new Error(j.error || '로그인이 필요합니다'); }
  if (!r.ok) throw new Error(j.error || `오류 (${r.status})`);
  return j;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2400);
}

// ---------- 형식 ----------
const WD = ['일', '월', '화', '수', '목', '금', '토'];
function fmtDate(d, withYear = false) {
  const [y, m, day] = d.split('-').map(Number);
  const wd = WD[new Date(d + 'T00:00:00Z').getUTCDay()];
  return `${withYear ? y + '년 ' : ''}${m}월 ${day}일 (${wd})`;
}
const shortDate = d => { const [, m, day] = d.split('-').map(Number); return `${m}/${day}`; };
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const book = id => BOOKS[id - 1];
// [[b,c],...] → "창 4-6, 출 1"
function compress(chs) {
  const out = []; let cur = null;
  for (const [b, c] of chs) {
    if (cur && cur.b === b && cur.to === c - 1) cur.to = c;
    else { cur = { b, from: c, to: c }; out.push(cur); }
  }
  return out.map(r => `${book(r.b).abbr} ${r.from}${r.to > r.from ? '-' + r.to : ''}`).join(', ');
}
function fmtRange(r) { return `${book(r.book).abbr} ${r.from}${r.to > r.from ? '-' + r.to : ''}장`; }
function fmtPassage(p) {
  const a = book(p.book).abbr;
  let s = `${a} ${p.sc}${p.sv ? ':' + p.sv : ''}`;
  if (p.ec !== p.sc) s += `-${p.ec}${p.ev ? ':' + p.ev : ''}`;
  else if (p.ev && p.ev !== p.sv) s += p.sv ? `-${p.ev}` : `:1-${p.ev}`;
  return s;
}
function verseIn(p, c, v) {
  if (c < p.sc || c > p.ec) return false;
  const start = c === p.sc && p.sv ? p.sv : 1;
  let end = Infinity;
  if (c === p.ec) end = p.ev ? p.ev : (p.sc === p.ec && p.sv ? p.sv : Infinity);
  return v >= start && v <= end;
}
const bookOptions = sel => BOOKS.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${b.name}</option>`).join('');
const numOptions = (n, sel, blank) => (blank ? `<option value="">${blank}</option>` : '') + Array.from({ length: n }, (_, i) => `<option ${i + 1 === sel ? 'selected' : ''}>${i + 1}</option>`).join('');

// ---------- 인증 ----------
let signupMode = false;
function showAuth() {
  document.querySelectorAll('.pw-eye').forEach(b => { b.previousElementSibling.type = 'password'; b._draw && b._draw(); });
  $('#app').hidden = true; $('#auth').hidden = false; closeModal();
}
async function initAuth() {
  const cfg = await api('GET', '/api/config').catch(() => ({ allowSignup: true }));
  $('#authToggle').hidden = !cfg.allowSignup;
  $('#authToggle').onclick = () => {
    signupMode = !signupMode;
    $('#pw2Wrap').hidden = !signupMode;
    $('#authSubmit').textContent = signupMode ? '회원가입' : '로그인';
    $('#authToggle').textContent = signupMode ? '이미 계정이 있어요 · 로그인' : '처음이신가요? 회원가입';
    $('[name=password]').autocomplete = signupMode ? 'new-password' : 'current-password';
    $('#authError').textContent = '';
  };
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    $('#authError').textContent = '';
    if (signupMode && f.get('password') !== f.get('password2')) { $('#authError').textContent = '비밀번호가 서로 다릅니다'; return; }
    try {
      const r = await api('POST', signupMode ? '/api/auth/signup' : '/api/auth/login', { username: f.get('username'), password: f.get('password') });
      e.target.reset();
      await boot();
      if (r.recoveryCode) showRecoveryCode(r.recoveryCode, { first: true });
    } catch (err) { $('#authError').textContent = err.message; }
  };
  // 아이디 · 비밀번호 찾기 (복구 코드)
  const showRecover = on => {
    $('#authForm').hidden = on; $('.auth-links').hidden = on; $('#recoverForm').hidden = !on;
    $('#recoverError').textContent = ''; $('#recoverResult').hidden = true;
    if (on) $('#recoverForm [name=code]').focus();
  };
  $('#recoverToggle').onclick = () => showRecover(true);
  $('#recoverBack').onclick = () => showRecover(false);
  $('#recoverFind').onclick = async () => {
    const code = $('#recoverForm [name=code]').value;
    $('#recoverError').textContent = ''; $('#recoverResult').hidden = true;
    try {
      const r = await api('POST', '/api/auth/recover/find', { code });
      const out = $('#recoverResult');
      out.textContent = `아이디는 “${r.username}” 이에요.`;
      out.hidden = false;
      $('#authForm [name=username]').value = r.username;
    } catch (err) { $('#recoverError').textContent = err.message; }
  };
  $('#recoverForm').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    $('#recoverError').textContent = '';
    try {
      const r = await api('POST', '/api/auth/recover/reset', { code: f.get('code'), password: f.get('newPassword') });
      e.target.reset(); showRecover(false);
      await boot();
      showRecoveryCode(r.recoveryCode, { reset: true, username: r.username });
    } catch (err) { $('#recoverError').textContent = err.message; }
  };
}

// 복구 코드 안내 (가입 직후 · 비밀번호 재설정 후 · 설정에서 새로 만들 때 한 번만 보여 줌)
function showRecoveryCode(code, { first, reset, username } = {}) {
  $('#modal').dataset.locked = '1'; // 저장 확인 전에는 바깥 클릭·Esc로 닫히지 않게
  openModal(`<div class="rc">
    <h2>${reset ? `비밀번호를 바꿨어요${username ? ` · ${esc(username)}` : ''}` : first ? '가입을 환영해요! 복구 코드를 보관해 주세요' : '새 복구 코드'}</h2>
    <p class="small muted">아이디나 비밀번호를 잊었을 때 이 코드로 찾을 수 있어요. <b>이 화면을 닫으면 다시 볼 수 없어요.</b>${reset ? ' 방금 쓴 코드는 더 이상 쓸 수 없어서 새 코드를 만들었어요.' : ''}${!first && !reset ? ' 예전 코드는 이제 쓸 수 없어요.' : ''}</p>
    <div class="rc-code" id="rcCode">${esc(code)}</div>
    <div class="row" style="justify-content:center"><button class="btn" id="rcCopy">복사하기</button></div>
    <label class="check" style="justify-content:center"><input type="checkbox" id="rcSaved"> 메모장이나 사진 등 안전한 곳에 저장했어요</label>
    <div class="row" style="justify-content:center;margin-top:8px"><button class="btn primary" id="rcDone" disabled>확인</button></div>
  </div>`);
  $('#rcCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); toast('복구 코드를 복사했어요'); }
    catch { const r = document.createRange(); r.selectNodeContents($('#rcCode')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast('코드를 선택했어요. 복사해 주세요'); }
  };
  $('#rcSaved').onchange = e => ($('#rcDone').disabled = !e.target.checked);
  $('#rcDone').onclick = () => { delete $('#modal').dataset.locked; closeModal(); };
}

// ---------- 모달 / 본문 보기 ----------
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; document.body.style.overflow = 'hidden'; }
function closeModal() { $('#modal').hidden = true; document.body.style.overflow = ''; $('#modalBody').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if ($('#modal').dataset.locked) return; if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden && !$('#modal').dataset.locked) closeModal(); });

// 대한성서공회 성경읽기 페이지 (개역개정·새번역 무료 열람) 연결용 책 코드
const BSK_CODES = 'gen exo lev num deu jos jdg rut 1sa 2sa 1ki 2ki 1ch 2ch ezr neh est job psa pro ecc sng isa jer lam ezk dan hos jol amo oba jnh mic nam hab zep hag zec mal mat mrk luk jhn act rom 1co 2co gal eph php col 1th 2th 1ti 2ti tit phm heb jas 1pe 2pe 1jn 2jn 3jn jud rev'.split(' ');
function bskUrl(version, b, c, v) {
  return `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=${version}&book=${BSK_CODES[b - 1]}&chap=${c}${v ? '&sec=' + v : ''}`;
}

let readsCache = null; // {book: Set}
async function openReader(b, c, opts = {}) {
  const tr = opts.tr || ME.translation;
  const isRead = readsCache && readsCache[b]?.has(c);
  // 하이라이트 본문이 이 장에서 시작하는 절 (외부 링크에서 그 절로 이동)
  const startVerse = opts.verse || (opts.passages || []).filter(p => p.book === b && p.sc <= c && c <= p.ec)
    .map(p => (p.sc === c && p.sv ? p.sv : 1)).sort((x, y) => x - y)[0];
  openModal(`
    <div class="reader-head">
      <h2>${esc(book(b).name)} ${c}장</h2>
      <span class="spacer"></span>
      <select id="trSel" aria-label="번역본">${TRANSLATIONS.map(t => `<option value="${t.code}" ${t.code === tr ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    </div>
    ${opts.label ? `<p class="small muted">${esc(opts.label)}</p>` : ''}
    <div class="row ext-links">
      <a class="btn sm" href="${bskUrl('GAE', b, c, startVerse)}" target="_blank" rel="noopener noreferrer">개역개정으로 보기 ↗</a>
      <a class="btn sm ghost" href="${bskUrl('SAENEW', b, c, startVerse)}" target="_blank" rel="noopener noreferrer">새번역 ↗</a>
      <span class="small muted">대한성서공회 사이트에서 열려요</span>
    </div>
    <div class="verses" id="verses"><div class="loading">말씀을 불러오는 중…</div></div>
    <div class="reader-foot row">
      <button class="btn sm" id="prevCh" ${b === 1 && c === 1 ? 'disabled' : ''}>‹ 이전 장</button>
      <button class="btn sm" id="nextCh" ${b === 66 && c === 22 ? 'disabled' : ''}>다음 장 ›</button>
      <span class="spacer"></span>
      ${readsCache ? `<button class="btn sm ${isRead ? '' : 'primary'}" id="toggleRead">${isRead ? '✓ 읽음 · 취소' : '이 장 읽음 표시'}</button>` : ''}
    </div>`);
  $('#trSel').onchange = e => openReader(b, c, { ...opts, tr: e.target.value });
  $('#prevCh').onclick = () => { const [nb, nc] = c > 1 ? [b, c - 1] : [b - 1, book(b - 1).verses.length]; openReader(nb, nc, { tr }); };
  $('#nextCh').onclick = () => { const [nb, nc] = c < book(b).verses.length ? [b, c + 1] : [b + 1, 1]; openReader(nb, nc, { tr }); };
  const tg = $('#toggleRead');
  if (tg) tg.onclick = async () => {
    const r = await api('POST', '/api/reads', { book: b, chapter: c, read: !isRead });
    closeModal(); await route();
    if (r.completed) celebrate(r.count);
    else toast(isRead ? '읽음 표시를 취소했어요' : `${book(b).abbr} ${c}장 읽음 · 계획이 갱신됐어요`);
  };
  try {
    const { verses } = await api('GET', `/api/bible/${tr}/${b}/${c}`);
    const el = $('#verses'); if (!el) return;
    if (!verses.length) { el.innerHTML = '<div class="loading">본문이 없습니다.</div>'; return; }
    const hl = opts.passages || [];
    el.innerHTML = verses.map(v => `<p id="v${v.verse}" class="${hl.some(p => p.book === b && verseIn(p, c, v.verse)) ? 'hl' : ''}"><sup>${v.verse}</sup>${esc(v.text)}</p>`).join('');
    const first = el.querySelector('p.hl') || (opts.verse && el.querySelector('#v' + opts.verse));
    if (first) first.scrollIntoView({ block: 'center' });
  } catch (err) { const el = $('#verses'); if (el) el.innerHTML = `<div class="loading">${esc(err.message)}</div>`; }
}

// ---------- 라우팅 ----------
const routes = { setup: renderSetup, home: renderHome, daily: renderDaily, sermons: renderSermons, reports: renderReports, settings: renderSettings };
async function route() {
  const [, tab = 'home', ...rest] = (location.hash || '#/home').split('/');
  if (!PLAN_SET && tab !== 'setup' && tab !== 'settings') { location.hash = '#/setup'; return; }
  if (tab !== 'setup') renderSetup.fresh = null;
  const fn = routes[tab] || renderHome;
  $$('[data-tab]').forEach(a => a.classList.toggle('active', a.dataset.tab === (routes[tab] ? tab : 'home')));
  try { await fn(...rest); } catch (e) { if (!$('#app').hidden) view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });

// ---------- 홈 ----------
async function renderHome() {
  const d = await api('GET', '/api/dashboard');
  readsCache = {};
  for (const [b, chs] of Object.entries(d.reads)) readsCache[b] = new Set(chs);
  const priorCache = {};
  for (const [b, chs] of Object.entries(d.prior || {})) priorCache[b] = new Set(chs);
  const todayP = d.plan[0];
  const free = !!d.planInfo?.free;
  const planSet = new Set(free ? [] : todayP.planned.map(([b, c]) => b * 1000 + c));
  const todayChips = [
    ...todayP.read.map(([b, c]) => `<button class="chip done" data-b="${b}" data-c="${c}">✓ ${book(b).abbr} ${c}장</button>`),
    ...(free ? [] : todayP.planned).map(([b, c]) => `<button class="chip plan" data-b="${b}" data-c="${c}">${book(b).abbr} ${c}장</button>`),
  ].join('');
  const goalMet = d.doneToday >= d.quota;
  HOME_CAL = { cal: d.calendar, quota: d.quota, today: d.today };

  view.innerHTML = `
    <div class="page-head">
      <div><p class="muted small">${fmtDate(d.today, true)}${d.completedCount ? ` · 통독 ${d.completedCount}회 완료` : ''}</p><h1>오늘도 말씀 앞에</h1></div>
      ${d.planInfo ? `<div class="plan-pill"><span>${esc(d.planInfo.label)}</span><a href="#/setup" class="link small">플랜 변경</a></div>` : ''}
    </div>
    <div class="grid">
      ${d.morning.sermons.length ? morningCard(d.morning) : ''}
      <div class="card">
        <div class="card-head">
          <h2>오늘의 묵상 <span class="badge ${goalMet ? 'accent' : ''}">${Math.min(d.doneToday, d.quota)} / ${d.quota}장</span></h2>
          <a class="btn cta ${d.dailyLogged ? '' : 'primary'}" href="#/daily/${d.today}"><span class="ico">${d.dailyLogged ? ICON.book : ICON.pencil}</span>${d.dailyLogged ? '묵상 노트 보기' : '읽은 범위 기록 · 묵상 쓰기'}</a>
        </div>
        ${d.finished ? `<div class="finish-banner"><b>이번 통독을 모두 마쳤어요 🎉</b><span>새 통독 플랜을 만들어 다시 걸어가 볼까요?</span><a class="btn primary" href="#/setup/new">새 통독 시작</a></div>`
          : free ? `${todayChips ? `<div class="today-chapters">${todayChips}</div>` : ''}<p class="free-note">오늘은 <b>자유롭게 ${d.quota}장</b> · 아래 읽기표에서 읽은 장을 누르거나, 데일리 묵상에서 범위를 기록해 주세요.</p>`
          : `<div class="today-chapters">${todayChips}</div>`}
        ${d.finished ? '' : `<p class="small muted" style="margin:10px 0 0">${goalMet ? '오늘 분량을 채웠어요. 내일 계획이 자동으로 이어집니다.' : free ? '순서는 자유, 분량만 채우면 돼요. 남은 장 수로 완독일을 계산해 드려요.' : '장을 눌러 말씀을 읽고, 다 읽으면 기록해 주세요. 남은 계획은 실시간으로 다시 짜여요.'}</p>`}
      </div>
      ${monthCardHtml()}
      <div class="stats">
        <div class="stat"><div class="v">${d.totals.percent}%</div><div class="l">전체 진행률</div><div class="bar" style="margin-top:8px"><i style="width:${d.totals.percent}%"></i></div></div>
        <div class="stat"><div class="v">${d.totals.read}<span class="muted small"> / ${d.totals.total}</span></div><div class="l">읽은 장</div></div>
        <div class="stat"><div class="v">${d.stats.streak}일</div><div class="l">연속 묵상 (${d.quota}장 달성 ${d.stats.goalStreak}일)</div></div>
        <div class="stat"><div class="v">${d.totals.estFinish ? shortDate(d.totals.estFinish) : '완독'}</div><div class="l">${d.totals.estFinish ? `예상 완독일 · ${d.totals.estFinish.slice(0, 4)}년` : '축하합니다'}</div></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>앞으로 7일 계획</h2><a class="link small" href="#/reports">위클리 리포트 →</a></div>
        <div class="week">${d.plan.map(p => dayBox(p, free && d.quota)).join('')}</div>
      </div>
      <div class="card">
        <div class="card-head">
          <h2>성경 전체 읽기표</h2>
          <div class="legend"><span><i class="lr"></i>읽음</span>${Object.keys(priorCache).length ? '<span><i class="lpr"></i>이전에 읽음</span>' : ''}<span><i class="lp"></i>오늘 계획</span><span><i></i>안 읽음</span></div>
        </div>
        ${bibleTable(readsCache, planSet, priorCache)}
      </div>
    </div>`;
  $$('.chip[data-b], .cell[data-b]').forEach(el => el.onclick = () => openReader(+el.dataset.b, +el.dataset.c));
  bindMorning();
  bindMonth();
}

// ---------- 먼슬리 트래커 (읽은 날 색칠) ----------
let HOME_CAL = null, CAL_MONTH = null;
function monthCardHtml() {
  const { cal, quota, today } = HOME_CAL;
  if (!CAL_MONTH) CAL_MONTH = today.slice(0, 7);
  const [y, m] = CAL_MONTH.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const logs = new Set(cal.logs);
  let readDays = 0, metDays = 0, chapters = 0;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="mday blank"></span>');
  for (let dd = 1; dd <= days; dd++) {
    const date = `${CAL_MONTH}-${String(dd).padStart(2, '0')}`;
    const n = cal.counts[date] || 0;
    if (n) { readDays++; chapters += n; if (n >= quota) metDays++; }
    const cls = [n >= quota ? 'full' : n ? 'part' : '', date === today ? 'today' : '', date > today ? 'future' : ''].join(' ');
    const tip = `${m}월 ${dd}일 · ${n ? n + '장 읽음' : '기록 없음'}${logs.has(date) ? ' · 묵상 노트' : ''}`;
    cells.push(`<button class="mday ${cls}" data-date="${date}" title="${tip}" aria-label="${tip}" ${date > today ? 'disabled' : ''}>${dd}${logs.has(date) ? '<i></i>' : ''}</button>`);
  }
  const isThisMonth = CAL_MONTH === today.slice(0, 7);
  return `<div class="card month" id="monthCard">
    <div class="card-head">
      <h2>${y}년 ${m}월 묵상</h2>
      <div class="row" style="gap:4px"><button class="btn sm ghost" id="mPrev" aria-label="이전 달">‹</button>${isThisMonth ? '' : '<button class="btn sm ghost" id="mToday">이번 달</button>'}<button class="btn sm ghost" id="mNext" aria-label="다음 달" ${isThisMonth ? 'disabled' : ''}>›</button></div>
    </div>
    <div class="mgrid">${['일', '월', '화', '수', '목', '금', '토'].map(w => `<span class="mw">${w}</span>`).join('')}${cells.join('')}</div>
    <div class="month-foot">
      <span class="small"><b>${readDays}일</b> 읽음 · 목표 ${quota}장 달성 <b>${metDays}일</b> · 총 ${chapters}장</span>
      <span class="legend"><span><i class="lfull"></i>목표 달성</span><span><i class="lpart"></i>조금 읽음</span><span><i class="ldot"></i>묵상 노트</span></span>
    </div>
  </div>`;
}
function bindMonth() {
  const card = $('#monthCard'); if (!card) return;
  const shift = n => { const [y, m] = CAL_MONTH.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); CAL_MONTH = d.toISOString().slice(0, 7); redraw(); };
  const redraw = () => { card.outerHTML = monthCardHtml(); bindMonth(); };
  $('#mPrev', card).onclick = () => shift(-1);
  $('#mNext', card).onclick = () => shift(1);
  const t = $('#mToday', card); if (t) t.onclick = () => { CAL_MONTH = HOME_CAL.today.slice(0, 7); redraw(); };
  $$('.mday[data-date]', card).forEach(el => el.onclick = () => { location.hash = '#/daily/' + el.dataset.date; });
}
function dayBox(p, freeQuota) {
  const all = [...p.read, ...p.planned];
  let c;
  if (freeQuota && !p.past) c = p.read.length ? `<span class="ok">✓ ${p.read.length}장</span>${p.read.length < freeQuota ? ` · ${freeQuota - p.read.length}장 남음` : ''}` : `자유 ${freeQuota}장`;
  else if (p.past) c = p.read.length ? `<span class="ok">✓ ${compress(p.read)}</span>` : '<span class="miss">기록 없음</span>';
  else if (p.today && !p.planned.length && p.read.length) c = `<span class="ok">✓ ${compress(p.read)}</span>`;
  else c = all.length ? compress(all) : '—';
  return `<div class="day ${p.today ? 'today' : ''} ${p.past ? 'past' : ''}"><div class="d">${p.today ? '오늘' : shortDate(p.date)} · ${WD[new Date(p.date + 'T00:00:00Z').getUTCDay()]}</div><div class="c">${c}</div></div>`;
}
function bibleTable(reads, planSet, prior = {}) {
  const part = (title, from, to) => `
    <div class="testament"><h3>${title}</h3><div class="btable">
    ${BOOKS.slice(from, to).map(b => {
      const n = b.verses.length, r = reads[b.id]?.size || 0;
      const cells = Array.from({ length: n }, (_, i) => {
        const c = i + 1, isR = reads[b.id]?.has(c), isP = planSet.has(b.id * 1000 + c), isPr = prior[b.id]?.has(c);
        return `<button class="cell ${isR ? 'r' : ''} ${isPr ? 'pr' : ''} ${isP ? 'p' : ''}" data-b="${b.id}" data-c="${c}" title="${b.name} ${c}장">${c}</button>`;
      }).join('');
      return `<div class="brow"><div class="bname ${r === n ? 'complete' : ''}">${b.name}<small>${r}/${n}</small></div><div class="cells">${cells}</div></div>`;
    }).join('')}
    </div></div>`;
  return part('구약 · 39권 929장', 0, 39) + part('신약 · 27권 260장', 39, 66);
}

const svcBadge = s => (s.service ? `<span class="badge gold">${esc(s.service)}</span>` : '');
// 아침 리포트: 가장 최근 설교 말씀을 다음 설교가 기록될 때까지 다시 묵상
function morningCard(m) {
  return `<div class="card morning">
    <div class="card-head" style="margin-bottom:4px"><h2>☀︎ 아침 리포트 · 최근 설교 말씀, 한 번 더</h2></div>
    <p class="small muted" style="margin:0 0 12px">${fmtDate(m.date, true)} 설교 · 다음 설교를 기록할 때까지 이 말씀이 여기 머물러요</p>
    <div class="stack">${m.sermons.map(s => `
      <div class="sermon">
        <div class="row">${svcBadge(s)}<b>${esc(s.title || '제목 없음')}</b>${s.preacher ? `<span class="muted small">${esc(s.preacher)}</span>` : ''}</div>
        <div class="refs">${s.passages.map((p, i) => `<button class="ref" data-sid="${s.id}" data-pi="${i}">${esc(fmtPassage(p))}</button>`).join('') || '<span class="muted small">본문 미입력</span>'}</div>
        ${s.notes ? `<div class="notes clamp muted">${esc(s.notes)}</div>` : ''}
        <label>다시 묵상하며 떠오른 것<textarea class="review" data-sid="${s.id}" placeholder="말씀을 다시 읽고 마음에 남은 것을 적어 보세요">${esc(s.review_note)}</textarea></label>
        <div class="row"><button class="btn sm primary save-review" data-sid="${s.id}">저장</button>${s.reviewed_at ? `<span class="small muted">저장됨</span>` : ''}</div>
      </div>`).join('<hr>')}</div>
  </div>`;
}
let SERMON_INDEX = {};
function bindMorning(list) {
  $$('.ref[data-sid]').forEach(el => el.onclick = async () => {
    const s = SERMON_INDEX[el.dataset.sid] || (await loadSermons(), SERMON_INDEX[el.dataset.sid]);
    const p = s.passages[+el.dataset.pi];
    openReader(p.book, p.sc, { passages: s.passages, label: `${s.date} ${s.service} · ${fmtPassage(p)}` });
  });
  $$('.save-review').forEach(el => el.onclick = async () => {
    const ta = $(`.review[data-sid="${el.dataset.sid}"]`);
    await api('PUT', `/api/sermons/${el.dataset.sid}/review`, { review_note: ta.value });
    toast('묵상을 저장했어요');
  });
}
async function loadSermons() {
  const { sermons } = await api('GET', '/api/sermons');
  SERMON_INDEX = Object.fromEntries(sermons.map(s => [s.id, s]));
  return sermons;
}

// ---------- 데일리 묵상 ----------
async function renderDaily(date) {
  date = date || ME.today;
  if (date > ME.today) date = ME.today;
  const [{ log, plan }, { list }] = await Promise.all([api('GET', `/api/daily/${date}`), api('GET', '/api/daily')]);
  const ranges = log ? log.ranges : [];
  const planned = [...plan.read.filter(() => !log), ...plan.planned];
  view.innerHTML = `
    <div class="page-head">
      <div><p class="muted small">데일리 묵상</p><h1>${fmtDate(date, true)}</h1></div>
      <div class="row"><input type="date" id="dateSel" value="${date}" max="${ME.today}" style="width:auto"><a class="btn sm" href="#/daily/${ME.today}">오늘</a></div>
    </div>
    <div class="grid cols-2">
      <form class="card stack" id="dailyForm">
        <div>
          <div class="card-head"><h2>읽은 범위</h2>${planned.length ? `<button type="button" class="btn sm" id="fillPlan">계획대로 채우기 · ${esc(compress(planned))}</button>` : ''}</div>
          <div class="stack" id="ranges"></div>
          <button type="button" class="link small" id="addRange">+ 범위 추가</button>
          <p class="small muted" style="margin:4px 0 0">기록한 장은 성경 읽기표에 바로 채워지고, 남은 계획이 하루 ${ME.quota}장으로 다시 계산돼요.</p>
        </div>
        <label>제목<input name="title" maxlength="200" value="${esc(log?.title)}" placeholder="오늘 묵상의 한 줄 제목"></label>
        <label>마음에 남은 구절<textarea name="verse" rows="2" style="min-height:64px" placeholder="예) 창 1:27 하나님이 자기 형상 곧…">${esc(log?.verse)}</textarea></label>
        <label>자유 묵상<textarea name="content" rows="12" style="min-height:260px" placeholder="깨달은 것, 적용할 것, 기도… 자유롭게 정리해 보세요">${esc(log?.content)}</textarea></label>
        <div class="row">
          <button class="btn primary">저장</button>
          ${log ? '<button type="button" class="btn danger ghost" id="delLog">삭제</button>' : ''}
          <span class="spacer"></span>
          ${log ? `<span class="small muted">마지막 저장 ${esc(log.updated_at.replace('T', ' ').slice(0, 16))} UTC</span>` : ''}
        </div>
      </form>
      <div class="card">
        <div class="card-head"><h2>지난 묵상</h2><span class="muted small">${list.length}개</span></div>
        ${list.length ? list.map(e => `
          <a class="entry" href="#/daily/${e.date}">
            <div class="row"><span class="small muted">${fmtDate(e.date)}</span>${e.ranges.map(r => `<span class="badge">${esc(fmtRange(r))}</span>`).join('')}</div>
            <div class="entry-title">${esc(e.title || '(제목 없음)')}</div>
            ${e.verse ? `<div class="preview serif">${esc(e.verse)}</div>` : ''}
            ${e.preview ? `<div class="preview">${esc(e.preview)}</div>` : ''}
          </a>`).join('') : '<div class="empty">아직 기록이 없어요.<br>오늘의 묵상부터 시작해 보세요.</div>'}
      </div>
    </div>`;
  const box = $('#ranges');
  const addRow = (r = { book: 1, from: 1, to: 1 }) => {
    const row = document.createElement('div');
    row.className = 'range-row';
    const draw = () => {
      const n = book(+row.querySelector('.rbook')?.value || r.book).verses.length;
      return n;
    };
    row.innerHTML = `<select class="rbook" aria-label="책">${bookOptions(r.book)}</select>
      <select class="rfrom" aria-label="시작 장">${numOptions(book(r.book).verses.length, r.from)}</select><span class="sep">~</span>
      <select class="rto" aria-label="끝 장">${numOptions(book(r.book).verses.length, r.to)}</select>
      <button type="button" class="btn sm ghost rm" aria-label="삭제">×</button>`;
    row.querySelector('.rbook').onchange = e => {
      const n = book(+e.target.value).verses.length;
      row.querySelector('.rfrom').innerHTML = numOptions(n, 1);
      row.querySelector('.rto').innerHTML = numOptions(n, 1);
    };
    row.querySelector('.rfrom').onchange = e => { const to = row.querySelector('.rto'); if (+to.value < +e.target.value) to.value = e.target.value; };
    row.querySelector('.rm').onclick = () => row.remove();
    draw();
    box.appendChild(row);
  };
  ranges.forEach(addRow);
  if (!ranges.length && planned.length) toRanges(planned).forEach(addRow);
  $('#addRange').onclick = () => {
    const last = $$('.range-row', box).pop();
    if (last) {
      const b = +last.querySelector('.rbook').value, to = +last.querySelector('.rto').value;
      const n = book(b).verses.length;
      addRow(to < n ? { book: b, from: to + 1, to: Math.min(n, to + 1) } : { book: Math.min(66, b + 1), from: 1, to: 1 });
    } else addRow();
  };
  const fp = $('#fillPlan');
  if (fp) fp.onclick = () => { box.innerHTML = ''; toRanges(planned).forEach(addRow); };
  $('#dateSel').onchange = e => { if (e.target.value) location.hash = `#/daily/${e.target.value}`; };
  $('#dailyForm').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const rs = $$('.range-row', box).map(r => ({ book: +r.querySelector('.rbook').value, from: +r.querySelector('.rfrom').value, to: +r.querySelector('.rto').value }));
    const r = await api('PUT', `/api/daily/${date}`, { ranges: rs, title: f.get('title'), verse: f.get('verse'), content: f.get('content') });
    await renderDaily(date);
    if (r.completed) celebrate(r.count); else toast('저장했어요 · 계획이 갱신됐어요');
  };
  const del = $('#delLog');
  if (del) del.onclick = async () => {
    if (!confirm('이 날의 묵상 기록을 삭제할까요? (이 기록으로 표시한 읽음도 함께 취소됩니다)')) return;
    await api('DELETE', `/api/daily/${date}`);
    toast('삭제했어요'); renderDaily(date);
  };
}
function toRanges(chs) {
  const out = []; let cur = null;
  for (const [b, c] of chs) {
    if (cur && cur.book === b && cur.to === c - 1) cur.to = c;
    else { cur = { book: b, from: c, to: c }; out.push(cur); }
  }
  return out;
}

// ---------- 설교 노트 ----------
let sermonFilter = '전체';
async function renderSermons(sub) {
  const sermons = await loadSermons();
  const head = `
    <div class="page-head">
      <div><p class="muted small">설교 노트</p><h1>${sub === 'table' ? '본문 말씀 표' : '들은 말씀 기록'}</h1></div>
      <div class="row">
        <nav class="subtabs"><a href="#/sermons" class="${sub !== 'table' ? 'active' : ''}">노트</a><a href="#/sermons/table" class="${sub === 'table' ? 'active' : ''}">본문 표 (절 단위)</a></nav>
        <button class="btn" id="manageCats">＋ 카테고리</button>
        <button class="btn primary" id="newSermon">+ 새 설교 노트</button>
      </div>
    </div>`;
  if (sub === 'table') { view.innerHTML = head + verseTable(sermons); bindVerseTable(sermons); }
  else {
    const NONE = '분류 없음';
    const types = ['전체', ...new Set([...ME.categories, ...sermons.map(s => s.service).filter(Boolean)])];
    if (sermons.some(s => !s.service) && types.length > 1) types.push(NONE);
    if (!types.includes(sermonFilter)) sermonFilter = '전체';
    const match = (s, t) => t === '전체' || (t === NONE ? !s.service : s.service === t);
    const list = sermons.filter(s => match(s, sermonFilter));
    view.innerHTML = head + `
      <div class="filters">${types.map(t => `<button class="${t === sermonFilter ? 'on' : ''}" data-f="${esc(t)}">${esc(t)} ${sermons.filter(s => match(s, t)).length}</button>`).join('')}</div>
      <div class="grid">${list.length ? list.map(sermonCard).join('') : `<div class="card empty">${sermons.length ? '이 카테고리에는 아직 노트가 없어요.' : '아직 설교 노트가 없어요.<br>들은 말씀을 기록해 보세요. ‘＋ 카테고리’로 예배별 분류도 만들 수 있어요.'}</div>`}</div>`;
    $$('.filters button').forEach(b => b.onclick = () => { sermonFilter = b.dataset.f; renderSermons(); });
    $$('.edit-sermon').forEach(b => b.onclick = () => sermonForm(SERMON_INDEX[b.dataset.id]));
    $$('.del-sermon').forEach(b => b.onclick = async () => {
      if (!confirm('이 설교 노트를 삭제할까요?')) return;
      await api('DELETE', `/api/sermons/${b.dataset.id}`); toast('삭제했어요'); renderSermons();
    });
    $$('.more').forEach(b => b.onclick = () => { b.previousElementSibling.classList.toggle('clamp'); b.textContent = b.previousElementSibling.classList.contains('clamp') ? '더보기' : '접기'; });
    bindMorning();
  }
  $('#newSermon').onclick = () => sermonForm();
  $('#manageCats').onclick = () => categoryManager();
}
function sermonCard(s) {
  return `<div class="card sermon">
    <div class="row">${svcBadge(s)}<span class="small muted">${fmtDate(s.date, true)}</span><span class="spacer"></span>
      <button class="btn sm ghost edit-sermon" data-id="${s.id}">수정</button><button class="btn sm ghost danger del-sermon" data-id="${s.id}">삭제</button></div>
    <h2>${esc(s.title || '제목 없음')} ${s.preacher ? `<span class="muted small" style="font-weight:400">· ${esc(s.preacher)}</span>` : ''}</h2>
    <div class="refs">${s.passages.map((p, i) => `<button class="ref" data-sid="${s.id}" data-pi="${i}">${esc(fmtPassage(p))}</button>`).join('') || '<span class="muted small">본문 미입력</span>'}</div>
    ${s.notes ? `<div class="notes clamp">${esc(s.notes)}</div>${s.notes.split('\n').length > 4 || s.notes.length > 220 ? '<button class="link small more">더보기</button>' : ''}` : ''}
    ${s.review_note ? `<div class="verse-quote small"><b>다음 날 다시 묵상</b>\n${esc(s.review_note)}</div>` : ''}
  </div>`;
}
function sermonForm(s) {
  const isNew = !s;
  s = s || { date: ME.today, service: ME.categories.includes(sermonFilter) ? sermonFilter : '', title: '', preacher: '', passages: [], notes: '' };
  openModal(`
    <h2 style="margin-bottom:14px">${isNew ? '새 설교 노트' : '설교 노트 수정'}</h2>
    <form id="sForm" class="stack">
      <div class="row" style="align-items:end">
        <label style="flex:1;min-width:140px">날짜<input type="date" name="date" value="${s.date}" required></label>
        <label style="flex:1.4;min-width:160px">카테고리<select name="service"><option value="">분류 없음</option>${ME.categories.map(x => `<option ${x === s.service ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      </div>
      <label>설교 제목<input name="title" value="${esc(s.title)}" maxlength="200"></label>
      <label>설교자<input name="preacher" value="${esc(s.preacher)}" maxlength="100"></label>
      <div>
        <div class="row" style="justify-content:space-between"><span class="small muted">본문 말씀 (절은 비워 두면 장 전체)</span><button type="button" class="link small" id="addP">+ 본문 추가</button></div>
        <div class="stack" id="plist" style="margin-top:6px"></div>
      </div>
      <label>설교 메모 · 묵상<textarea name="notes" rows="10" placeholder="핵심 메시지, 마음에 남은 말씀, 적용…">${esc(s.notes)}</textarea></label>
      <p class="error" id="sErr"></p>
      <div class="row"><button class="btn primary">저장</button><button type="button" class="btn ghost" data-close>취소</button></div>
    </form>`);
  const plist = $('#plist');
  const addP = (p = { book: 1, sc: 1, sv: null, ec: 1, ev: null }) => {
    const row = document.createElement('div');
    row.className = 'passage-row';
    const vcount = (b, c) => book(b).verses[c - 1];
    row.innerHTML = `<select class="pbook" aria-label="책">${bookOptions(p.book)}</select>
      <select class="psc" aria-label="시작 장">${numOptions(book(p.book).verses.length, p.sc)}</select>
      <select class="psv" aria-label="시작 절">${numOptions(vcount(p.book, p.sc), p.sv, '절')}</select>
      <span class="sep">~</span>
      <select class="pec" aria-label="끝 장">${numOptions(book(p.book).verses.length, p.ec)}</select>
      <select class="pev" aria-label="끝 절">${numOptions(vcount(p.book, p.ec), p.ev, '절')}</select>
      <button type="button" class="btn sm ghost rm" aria-label="삭제">×</button>`;
    const q = c => row.querySelector(c);
    q('.pbook').onchange = () => { const n = book(+q('.pbook').value).verses.length; q('.psc').innerHTML = numOptions(n, 1); q('.pec').innerHTML = numOptions(n, 1); q('.psv').innerHTML = numOptions(vcount(+q('.pbook').value, 1), null, '절'); q('.pev').innerHTML = numOptions(vcount(+q('.pbook').value, 1), null, '절'); };
    q('.psc').onchange = () => { const b = +q('.pbook').value; q('.psv').innerHTML = numOptions(vcount(b, +q('.psc').value), null, '절'); if (+q('.pec').value < +q('.psc').value) { q('.pec').value = q('.psc').value; q('.pec').onchange(); } };
    q('.pec').onchange = () => { q('.pev').innerHTML = numOptions(vcount(+q('.pbook').value, +q('.pec').value), null, '절'); };
    q('.rm').onclick = () => row.remove();
    plist.appendChild(row);
  };
  (s.passages.length ? s.passages : [undefined]).forEach(p => addP(p));
  $('#addP').onclick = () => addP();
  $('#sForm').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const passages = $$('.passage-row', plist).map(r => ({
      book: +r.querySelector('.pbook').value, sc: +r.querySelector('.psc').value, sv: +r.querySelector('.psv').value || null,
      ec: +r.querySelector('.pec').value, ev: +r.querySelector('.pev').value || null,
    }));
    const body = { date: f.get('date'), service: f.get('service'), title: f.get('title'), preacher: f.get('preacher'), passages, notes: f.get('notes') };
    try {
      await api(isNew ? 'POST' : 'PUT', isNew ? '/api/sermons' : `/api/sermons/${s.id}`, body);
      closeModal(); toast('설교 노트를 저장했어요 · 다음 날 아침 리포트에 나와요'); route();
    } catch (err) { $('#sErr').textContent = err.message; }
  };
}
// 카테고리 관리 (추가·이름 변경·순서·삭제)
function categoryManager() {
  const cats = ME.categories;
  openModal(`
    <h2 style="margin-bottom:6px">설교 노트 카테고리</h2>
    <p class="small muted" style="margin:0 0 14px">예배나 모임별로 노트를 나눠 보세요. 예) 주일설교, 수요예배, 금요철야</p>
    <form id="catAdd" class="row" style="flex-wrap:nowrap"><input name="name" maxlength="20" placeholder="새 카테고리 이름" required><button class="btn primary">추가</button></form>
    <p class="error" id="catErr"></p>
    <div class="cat-list">${cats.length ? cats.map((c, i) => `
      <div class="cat-row" data-i="${i}">
        <input class="cat-name" value="${esc(c)}" maxlength="20" aria-label="카테고리 이름">
        <button class="btn sm ghost cat-up" ${i === 0 ? 'disabled' : ''} aria-label="위로">↑</button>
        <button class="btn sm ghost cat-down" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="아래로">↓</button>
        <button class="btn sm ghost danger cat-del">삭제</button>
      </div>`).join('') : '<div class="empty small">아직 카테고리가 없어요. 지금은 “전체”만 보여요.</div>'}</div>
    <p class="small muted" style="margin:12px 0 0">이름을 고치면 그 카테고리의 노트에도 바로 반영돼요. 삭제해도 노트는 지워지지 않고 “분류 없음”이 돼요.</p>`);
  const done = async (p, msg) => {
    try {
      const r = await p; ME.categories = r.categories; if (msg) toast(msg);
      categoryManager(); renderSermons(location.hash.includes('table') ? 'table' : undefined);
    } catch (e) { $('#catErr').textContent = e.message; }
  };
  $('#catAdd').onsubmit = e => { e.preventDefault(); done(api('POST', '/api/categories', { name: new FormData(e.target).get('name') }), '카테고리를 추가했어요'); };
  $$('.cat-row').forEach(row => {
    const i = +row.dataset.i, name = cats[i], inp = $('.cat-name', row);
    const rename = () => { const to = inp.value.trim(); if (to && to !== name) done(api('PUT', '/api/categories', { rename: { from: name, to } }), '이름을 바꿨어요'); else inp.value = name; };
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
    inp.onblur = rename;
    const move = d => { const o = [...cats]; [o[i], o[i + d]] = [o[i + d], o[i]]; done(api('PUT', '/api/categories', { order: o })); };
    $('.cat-up', row).onclick = () => move(-1);
    $('.cat-down', row).onclick = () => move(1);
    $('.cat-del', row).onclick = () => { if (confirm(`“${name}” 카테고리를 삭제할까요? 노트는 “분류 없음”으로 남아요.`)) done(api('DELETE', '/api/categories', { name }), '삭제했어요'); };
  });
}
function verseTable(sermons) {
  const byBook = {};
  for (const s of sermons) for (const p of s.passages) (byBook[p.book] ||= []).push({ p, s });
  const part = (title, from, to) => `<div class="card" style="margin-top:16px"><div class="card-head"><h2>${title}</h2>${from === 0 ? `<div class="row"><button class="btn sm" id="openHas">본문 있는 권 펼치기</button><button class="btn sm ghost" id="closeAll">모두 접기</button></div>` : ''}</div>
    ${BOOKS.slice(from, to).map(b => {
      const items = byBook[b.id] || [];
      let count = 0;
      if (items.length) b.verses.forEach((n, ci) => { for (let v = 1; v <= n; v++) if (items.some(({ p }) => verseIn(p, ci + 1, v))) count++; });
      return `<details class="vbook ${items.length ? 'has' : ''}" data-b="${b.id}"><summary><span class="nm">${b.name}</span>${items.length ? `<span class="badge gold">${count}절 · 설교 ${new Set(items.map(x => x.s.id)).size}편</span>` : `<span class="small muted">${b.verses.length}장</span>`}</summary><div class="vbody"></div></details>`;
    }).join('')}</div>`;
  return `<div class="legend"><span><i class="lh"></i>설교 본문</span><span><i></i>그 외 절</span><span>· 권을 눌러 펼치고, 절을 누르면 말씀이 열려요</span></div>`
    + part('구약', 0, 39) + part('신약', 39, 66);
}
function bindVerseTable(sermons) {
  const byBook = {};
  for (const s of sermons) for (const p of s.passages) (byBook[p.book] ||= []).push({ p, s });
  $$('.vbook').forEach(d => d.addEventListener('toggle', () => {
    const body = $('.vbody', d);
    if (!d.open || body.dataset.done) return;
    const b = book(+d.dataset.b), items = byBook[b.id] || [];
    body.innerHTML = b.verses.map((n, ci) => {
      const c = ci + 1;
      let has = false;
      const cells = Array.from({ length: n }, (_, vi) => {
        const v = vi + 1, hits = items.filter(({ p }) => verseIn(p, c, v));
        if (hits.length) has = true;
        const tip = hits.length ? ' — ' + hits.map(h => `${h.s.date} ${h.s.service} ${h.s.title}`).join(' / ') : '';
        return `<button class="vcell ${hits.length ? 'h' : ''}" data-c="${c}" data-v="${v}" title="${esc(`${b.abbr} ${c}:${v}${tip}`)}">${v}</button>`;
      }).join('');
      return `<div class="vch ${has ? 'has' : ''}"><div class="vch-label">${c}장</div><div class="vcells">${cells}</div></div>`;
    }).join('');
    body.dataset.done = 1;
    $$('.vcell', body).forEach(el => el.onclick = () => {
      const c = +el.dataset.c, v = +el.dataset.v;
      const hits = items.filter(({ p }) => verseIn(p, c, v));
      openReader(b.id, c, { passages: items.map(x => x.p), verse: v, label: hits.length ? hits.map(h => `${h.s.date} ${h.s.service} · ${h.s.title || ''} (${fmtPassage(h.p)})`).join('\n') : '' });
    });
  }));
  $('#openHas').onclick = () => $$('.vbook.has').forEach(d => (d.open = true));
  $('#closeAll').onclick = () => $$('.vbook').forEach(d => (d.open = false));
}

// ---------- 리포트 ----------
async function renderReports() {
  const [{ reports, live }, morning] = await Promise.all([api('GET', '/api/reports/weekly'), api('GET', '/api/reports/morning')]);
  await loadSermons();
  const cur = reports[0];
  view.innerHTML = `
    <div class="page-head"><div><p class="muted small">리포트</p><h1>아침 리포트 · 위클리 플랜</h1></div></div>
    <div class="stack">
      ${morning.current.sermons.length ? morningCard(morning.current) : '<div class="card morning empty">설교 노트를 기록하면 다음 날 아침부터 여기에 아침 리포트가 걸려요.<br>다음 설교를 기록할 때까지 같은 말씀을 계속 다시 묵상할 수 있어요.</div>'}
      ${morning.history.length ? `<details class="card"><summary><b>지난 아침 리포트</b> <span class="muted small">${morning.history.length}개</span></summary>
        ${morning.history.map(r => `<div style="padding:12px 0;border-top:1px solid var(--line);margin-top:10px">
          <b class="small">${fmtDate(r.date, true)} 설교</b>
          ${r.sermons.map(s => `<div class="stack" style="gap:6px;margin-top:8px">
            <div class="row small">${svcBadge(s)}${esc(s.title || '제목 없음')}</div>
            <div class="refs">${s.passages.map((p, i) => `<button class="ref" data-sid="${s.id}" data-pi="${i}">${esc(fmtPassage(p))}</button>`).join('')}</div>
            ${s.review_note ? `<div class="verse-quote small">${esc(s.review_note)}</div>` : '<span class="small muted">다시 묵상 메모 없음</span>'}
          </div>`).join('')}
        </div>`).join('')}</details>` : ''}
      ${cur ? weeklyCard(cur, live, true) : '<div class="card empty">아직 위클리 리포트가 없어요.</div>'}
      ${reports.slice(1).map(r => `<details class="card"><summary><b>${fmtDate(r.weekStart)} ~ ${fmtDate(r.weekEnd)}</b> <span class="muted small">위클리 리포트</span></summary><div style="margin-top:12px">${weeklyCard(r, null, false)}</div></details>`).join('')}
    </div>`;
  bindMorning();
}
function weeklyCard(r, live, isCurrent) {
  const Q = r.quota || 3;
  const liveMap = live ? Object.fromEntries(live.map(p => [p.date, p])) : {};
  const max = Math.max(3, ...r.lastWeek.days.map(d => d.count));
  const rows = r.plan.map(p => {
    const l = liveMap[p.date];
    let status = '', now = '';
    if (l) {
      if (l.past && !l.read.length && !p.planned.length) status = '<span class="st-wait">—</span>';
      else if (l.past) status = l.read.length >= Q ? '<span class="st-ok">✓ 완료</span>' : l.read.length ? `<span class="st-miss">${l.read.length}장</span>` : '<span class="st-miss">미완료</span>';
      else if (l.today) status = l.read.length >= Q ? '<span class="st-ok">✓ 완료</span>' : `<span class="st-wait">${l.read.length}/${Q}</span>`;
      else status = '<span class="st-wait">예정</span>';
      const actual = l.past ? l.read : [...l.read, ...l.planned];
      now = actual.length ? compress(actual) : '—';
    }
    return `<tr class="${l?.today ? 'today' : ''}"><td>${shortDate(p.date)} ${WD[new Date(p.date + 'T00:00:00Z').getUTCDay()]}</td><td>${p.planned.length ? esc(compress(p.planned)) : '—'}</td>${live ? `<td>${esc(now)}</td><td>${status}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="${isCurrent ? 'card' : ''} report">
    ${isCurrent ? `<div class="card-head" style="margin:0"><h2>📅 이번 주 플랜 리포트</h2><span class="small muted">${fmtDate(r.weekStart)} ~ ${fmtDate(r.weekEnd)}</span></div>` : ''}
    <div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="stat"><div class="v">${r.totals.percent}%</div><div class="l">리포트 시점 진행률</div></div>
      <div class="stat"><div class="v">${r.lastWeek.total}장</div><div class="l">지난주 읽은 장</div></div>
      <div class="stat"><div class="v">${r.lastWeek.daysMet}/7</div><div class="l">지난주 ${Q}장 달성일</div></div>
    </div>
    <div><p class="small muted" style="margin:0 0 6px">지난주 (${shortDate(r.lastWeek.start)}~${shortDate(r.lastWeek.end)}) 일별</p>
      <div class="minibars">${r.lastWeek.days.map(d => `<div><span>${d.count || ''}</span><i class="${d.count ? '' : 'low'}" style="height:${Math.max(4, d.count / max * 60)}px"></i>${WD[new Date(d.date + 'T00:00:00Z').getUTCDay()]}</div>`).join('')}</div></div>
    <div style="overflow-x:auto"><table class="plan-table"><thead><tr><th>날짜</th><th>${live ? '처음 계획' : '계획'}</th>${live ? '<th>현재 (실시간 수정)</th><th>상태</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>
    ${r.totals.estFinish ? `<p class="small muted" style="margin:0">리포트 시점 예상 완독일: ${fmtDate(r.totals.estFinish, true)} · 남은 ${r.totals.remaining}장</p>` : ''}
    ${r.sermons?.length ? `<div><p class="small muted" style="margin:0 0 6px">지난주 설교 본문</p><div class="refs">${r.sermons.map(s => s.passages.map(p => `<span class="badge gold">${s.service ? esc(s.service) + ' · ' : ''}${esc(fmtPassage(p))}</span>`).join(' ')).join(' ')}</div></div>` : ''}
  </div>`;
}

// ---------- 설정 ----------
async function renderSettings() {
  const [prof, pl] = await Promise.all([api('GET', '/api/profile'), api('GET', '/api/plan')]);
  PLAN_META = pl;
  view.innerHTML = `
    <div class="page-head"><div><p class="muted small">설정</p><h1>${esc(ME.username)} 님</h1></div></div>
    <div class="grid cols-2">
      <div class="stack">
        <div class="card stack profile">
          <div class="card-head" style="margin:0"><h2>내 프로필</h2></div>
          <div class="profile-count">
            <div><span class="big">${prof.completedCount}</span><span class="unit">회독</span></div>
            <p class="small muted" style="margin:0">지금까지 성경을 처음부터 끝까지 읽은 횟수예요.<br>이 사이트를 쓰기 전에 하신 통독도 직접 넣을 수 있어요.</p>
          </div>
          <form id="countForm" class="row" style="flex-wrap:nowrap">
            <label style="flex:1">통독 횟수 수정<input type="number" name="n" min="0" max="999" value="${prof.completedCount}" inputmode="numeric" required></label>
            <button class="btn" style="align-self:end">저장</button>
          </form>
          ${prof.completions.length ? `<div><p class="small muted" style="margin:0 0 6px">바이블로그에서 완독한 날</p><div class="row">${prof.completions.map(c => `<span class="badge gold">✦ ${fmtDate(c.completed_at, true)}</span>`).join('')}</div></div>` : ''}
        </div>
        <div class="card stack">
          <h2>통독 플랜</h2>
          <p style="margin:0">${pl.plan ? esc(pl.label) : '아직 플랜이 없어요'}</p>
          <p class="small muted" style="margin:0">읽는 순서·하루 분량·시작 위치를 처음부터 다시 정할 수 있어요. 바꿀 때 지금까지의 읽기표를 이어갈지 새로 시작할지도 고를 수 있어요.</p>
          <div><a class="btn primary" href="#/setup">플랜 바꾸기</a></div>
        </div>
        <div class="card stack">
          <h2>성경 번역본</h2>
          <label>기본 번역본<select id="trDefault">${TRANSLATIONS.map(t => `<option value="${t.code}" ${t.code === ME.translation ? 'selected' : ''}>${esc(t.name)}${t.local ? ' (로컬)' : ''}</option>`).join('')}</select></label>
          ${TRANSLATIONS.some(t => t.code === 'NKRV') ? '' : '<p class="small muted" style="margin:0">개역개정은 대한성서공회 저작권 본문이라 공개 API가 없어요. 본문 창의 “개역개정으로 보기” 버튼으로 대한성서공회 사이트에서 볼 수 있어요.</p>'}
        </div>
      </div>
      <div class="stack">
        <div class="card stack">
          <h2>아이디 · 비밀번호 찾기용 복구 코드</h2>
          <p class="small muted" style="margin:0">${prof.hasRecoveryCode
            ? '복구 코드가 있어요. 잃어버렸다면 새로 만들어 주세요 (예전 코드는 바로 못 쓰게 돼요).'
            : '<b style="color:var(--accent)">아직 복구 코드가 없어요.</b> 만들어 두면 아이디나 비밀번호를 잊어도 로그인 화면의 “아이디 · 비밀번호 찾기”로 되찾을 수 있어요.'}</p>
          <form id="rcForm" class="row" style="flex-wrap:nowrap;align-items:end">
            <input type="text" name="username" value="${esc(ME.username)}" autocomplete="username" hidden>
            <label style="flex:1">현재 비밀번호<input type="password" name="current" autocomplete="current-password" required></label>
            <button class="btn ${prof.hasRecoveryCode ? '' : 'primary'}">${prof.hasRecoveryCode ? '새로 만들기' : '복구 코드 만들기'}</button>
          </form>
          <p class="error" id="rcErr"></p>
        </div>
        <div class="card stack">
          <h2>비밀번호 변경</h2>
          <form id="pwForm" class="stack">
            <input type="text" name="username" value="${esc(ME.username)}" autocomplete="username" hidden>
            <label>현재 비밀번호<input type="password" name="current" autocomplete="current-password" required></label>
            <label>새 비밀번호 (8자 이상)<input type="password" name="next" autocomplete="new-password" minlength="8" required></label>
            <p class="error" id="pwErr"></p>
            <div><button class="btn primary">변경</button></div>
          </form>
          <p class="small muted" style="margin:0">변경하면 다른 기기의 로그인은 모두 해제돼요.</p>
        </div>
        <div class="card stack">
          <h2>백업</h2>
          <p class="small muted" style="margin:0">서버가 데이터베이스 전체를 주기적으로 자동 백업해요. 내 기록만 파일로 받아 따로 보관할 수도 있어요.</p>
          <div class="row"><a class="btn" href="/api/export" download>내 데이터 내려받기 (JSON)</a>
            <label class="btn" style="display:inline-flex;color:var(--ink);font-size:15px">백업 파일로 복원<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
        </div>
        <div class="card row"><span class="muted">로그아웃</span><span class="spacer"></span><button class="btn" id="logout">로그아웃</button></div>
      </div>
    </div>`;
  $('#countForm').onsubmit = async e => {
    e.preventDefault();
    try { const r = await api('PUT', '/api/profile', { completedCount: Number(new FormData(e.target).get('n')) }); ME.completedCount = r.completedCount; toast('통독 횟수를 저장했어요'); renderSettings(); }
    catch (err) { toast(err.message); }
  };
  $('#rcForm').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await api('POST', '/api/auth/recovery-code', { current: new FormData(e.target).get('current') });
      e.target.reset(); $('#rcErr').textContent = '';
      await renderSettings();
      showRecoveryCode(r.recoveryCode);
    } catch (err) { $('#rcErr').textContent = err.message; }
  };
  $('#trDefault').onchange = async e => { await api('PUT', '/api/me/translation', { translation: e.target.value }); ME.translation = e.target.value; toast('기본 번역본을 바꿨어요'); };
  $('#pwForm').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    try { await api('POST', '/api/auth/password', { current: f.get('current'), next: f.get('next') }); e.target.reset(); $('#pwErr').textContent = ''; toast('비밀번호를 변경했어요'); }
    catch (err) { $('#pwErr').textContent = err.message; }
  };
  $('#importFile').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    if (!confirm('백업 파일로 복원하면 현재 내 기록이 파일 내용으로 바뀝니다. 계속할까요? (복원 직전 서버 백업이 자동으로 만들어져요)')) { e.target.value = ''; return; }
    try { await api('POST', '/api/import', JSON.parse(await file.text())); toast('복원했어요'); await boot(); }
    catch (err) { alert('복원 실패: ' + err.message); }
  };
  $('#logout').onclick = async () => { await api('POST', '/api/auth/logout'); ME = null; showAuth(); };
}

// ---------- 통독 플랜 설계 (처음 시작 / 플랜 바꾸기) ----------
const SETUP_DEFAULT = () => ({ tracking: 'keep', status: 'new', order: 'canonical', quota: 3, books: [], skip: [], skipMode: 'later', pos: { book: 1, chapter: 1 }, otPos: { book: 0, chapter: 1 }, ntPos: { book: 0, chapter: 1 }, markPrior: true, note: '' });
let SETUP = SETUP_DEFAULT();
let lastProposal = null;
const QUOTA_PRESETS = [1, 2, 3, 4, 5, 7, 10];
function posPicker(key, from, to, allowNone) {
  const p = SETUP[key];
  const books = BOOKS.slice(from, to);
  const n = p.book ? book(p.book).verses.length : 0;
  return `<div class="pos-picker">
    <select data-pos="${key}" data-k="book" aria-label="책">${allowNone ? `<option value="0" ${!p.book ? 'selected' : ''}>아직 시작 전</option>` : ''}${books.map(b => `<option value="${b.id}" ${b.id === p.book ? 'selected' : ''}>${b.name}</option>`).join('')}</select>
    ${p.book ? `<select data-pos="${key}" data-k="chapter" aria-label="장">${numOptions(n, p.chapter)}</select><span class="muted">장</span>` : ''}
  </div>`;
}
const choice = (name, value, title, desc) => `
  <label class="choice ${SETUP[name] === value ? 'on' : ''}"><input type="radio" name="${name}" value="${value}" ${SETUP[name] === value ? 'checked' : ''}>
    <b>${title}</b><span>${desc}</span></label>`;
function quotaHint(q) {
  const days = Math.ceil(1189 / q);
  return days > 60 ? `하루 ${q}장이면 약 ${days}일 · ${(days / 30.4).toFixed(days > 600 ? 0 : 1)}개월에 성경 전체를 읽어요` : `하루 ${q}장이면 약 ${days}일에 성경 전체를 읽어요`;
}
async function renderSetup(arg) {
  if (!PLAN_META || renderSetup.stale) PLAN_META = await api('GET', '/api/plan');
  renderSetup.stale = false;
  const changing = PLAN_SET;
  if (renderSetup.fresh !== location.hash) {
    // 화면에 처음 들어올 때만 기본값 설정 (선택을 바꿀 때마다 다시 그려도 유지)
    renderSetup.fresh = location.hash;
    SETUP = SETUP_DEFAULT();
    if (PLAN_META.plan) { SETUP.order = PLAN_META.plan.order; SETUP.quota = PLAN_META.plan.quota || 3; SETUP.books = PLAN_META.plan.books || []; SETUP.skip = [...(PLAN_META.plan.later || [])]; }
    if (arg === 'new' || PLAN_META.finished) { SETUP.tracking = 'reset'; SETUP.status = 'new'; }
    lastProposal = null;
  }
  const S = SETUP, par = S.order === 'parallel', free = S.order === 'free';
  const sections = [];
  if (changing) sections.push({
    title: '지금까지의 묵상 트래킹', html: `<div class="choices two">
      ${choice('tracking', 'keep', '이어서 유지', `지금 읽기표(${PLAN_META.readCount}/${PLAN_META.total}장)를 그대로 두고 플랜만 바꿔요`)}
      ${choice('tracking', 'reset', '새로 시작', '읽기표를 비우고 새 통독을 시작해요. 이전 기록은 보관돼요')}
    </div><p class="small muted" style="margin:8px 0 0">어느 쪽이든 데일리 묵상 노트·설교 노트는 그대로 남아요.${PLAN_META.finished ? ' 이번 통독을 다 마치셨으니 “새로 시작”을 추천해요.' : ''}</p>`,
  });
  sections.push({
    title: '지금 통독 상황', html: `<div class="choices">
      ${choice('status', 'new', '처음부터 시작', '이번에 새로 통독을 시작해요')}
      ${choice('status', 'continue', '통독 중이에요', '읽던 곳부터 이어서 할래요')}
      ${choice('status', 'custom', '원하는 곳부터', '특정 책·장에서 시작할래요')}
    </div>`,
  });
  sections.push({
    title: '어떻게 읽을까요?', html: `<div class="choices">
      ${choice('order', 'canonical', '성경 순서대로', '창세기 → 요한계시록')}
      ${choice('order', 'nt_first', '신약 먼저', '마태복음부터 읽고 구약으로')}
      ${choice('order', 'parallel', '구약·신약 함께', '매일 구약과 신약을 섞어서')}
      ${choice('order', 'chronological', '역사 흐름순', '사건이 일어난 순서대로')}
      ${choice('order', 'custom', '내가 고른 순서', '읽고 싶은 책을 순서대로 골라요')}
      ${choice('order', 'free', '순서 없이 자유롭게', '그날 읽고 싶은 곳을 읽고 기록만')}
    </div>
    ${S.order === 'custom' ? `<div class="book-picker">
      <p class="q-sub" style="margin-top:12px">먼저 읽고 싶은 책을 순서대로 눌러 주세요. 고르지 않은 책은 그 뒤에 성경 순서대로 이어져요.</p>
      ${S.books.length ? `<div class="picked">${S.books.map((id, i) => `<span class="badge gold">${i + 1}. ${book(id).name}</span>`).join('')}<button type="button" class="link small" id="clearBooks">모두 지우기</button></div>` : ''}
      <div class="bp-group"><b class="small muted">구약</b><div class="bp-grid">${BOOKS.slice(0, 39).map(bk => bookBtn(bk)).join('')}</div></div>
      <div class="bp-group"><b class="small muted">신약</b><div class="bp-grid">${BOOKS.slice(39).map(bk => bookBtn(bk)).join('')}</div></div>
    </div>` : ''}
    ${S.order === 'chronological' ? '<p class="small muted" style="margin:8px 0 0">창세기 → 욥기 → 출애굽기 … 역사 순서로 이어지고, 선지서는 활동 시기에, 서신서는 사도행전 흐름에 맞춰 읽어요. (권 단위 연대기)</p>' : ''}
    ${free ? '<p class="small muted" style="margin:8px 0 0">정해진 순서 없이 하루 분량만 채워요. 읽은 장은 읽기표에서 누르거나 데일리 묵상에서 기록하면 되고, 남은 장 수로 완독일을 계산해 드려요.</p>' : ''}`,
  });
  sections.push({
    title: '하루에 몇 장씩 읽을까요?', html: `<div class="quota-row">
      ${QUOTA_PRESETS.map(q => `<button type="button" class="qchip ${S.quota === q ? 'on' : ''}" data-q="${q}">${q}장</button>`).join('')}
      <label class="qcustom">직접<input type="number" id="quotaInput" min="1" max="30" value="${QUOTA_PRESETS.includes(S.quota) ? '' : S.quota}" placeholder="장" inputmode="numeric"></label>
    </div><p class="small muted" style="margin:8px 0 0">${quotaHint(S.quota)}${par && S.quota >= 2 ? ` · 구약 ${S.quota - Math.max(1, Math.round(S.quota / 3))}장 + 신약 ${Math.max(1, Math.round(S.quota / 3))}장` : ''}</p>`,
  });
  sections.push({
    title: '건너뛰었거나 이미 읽은 책이 있나요? <span class="muted small" style="font-weight:400">(선택)</span>', html: `
      ${free ? '' : `<div class="choices two">
        ${choice('skipMode', 'later', '나중에 읽기', '고른 책은 계획 맨 뒤로 미뤄요 (예: 시편은 따로 읽는 중)')}
        ${choice('skipMode', 'read', '이미 읽음', '고른 책은 읽은 것으로 채워요')}
      </div>`}
      <p class="q-sub" style="margin-top:10px">${free ? '이미 읽은 책을 눌러 주세요. 읽은 것으로 채워 드려요.' : S.skipMode === 'later' ? '건너뛰고 있는 책을 눌러 주세요. 다른 책을 다 읽은 뒤 마지막에 읽게 돼요.' + (S.status === 'continue' ? ' “앞부분 읽음 표시”에서도 이 책은 빼요.' : '') : '이미 읽은 책을 눌러 주세요.'}</p>
      ${S.skip.length ? `<div class="picked">${S.skip.map(id => `<span class="badge gold">${book(id).name}</span>`).join('')}<button type="button" class="link small" id="clearSkip">모두 지우기</button></div>` : ''}
      <div class="bp-group"><b class="small muted">구약</b><div class="bp-grid">${BOOKS.slice(0, 39).map(skipBtn).join('')}</div></div>
      <div class="bp-group" style="margin-top:6px"><b class="small muted">신약</b><div class="bp-grid">${BOOKS.slice(39).map(skipBtn).join('')}</div></div>`,
  });
  if (!free && S.status !== 'new') {
    const posQ = S.status === 'continue'
      ? (par ? `<div class="stack"><div><p class="q-sub">구약은 어디까지 읽으셨어요?</p>${posPicker('otPos', 0, 39, true)}</div><div><p class="q-sub">신약은 어디까지 읽으셨어요?</p>${posPicker('ntPos', 39, 66, true)}</div></div>`
             : `<p class="q-sub">마지막으로 읽은 장을 골라 주세요${S.order !== 'canonical' ? ' (고른 순서 기준)' : ''}</p>${posPicker('pos', 0, 66)}`)
        + `<label class="check"><input type="checkbox" id="markPrior" ${S.markPrior ? 'checked' : ''}> 그 앞부분은 이미 읽은 것으로 읽기표에 채우기</label>`
      : (par ? `<div class="stack"><div><p class="q-sub">구약 시작 위치</p>${posPicker('otPos', 0, 39, true)}</div><div><p class="q-sub">신약 시작 위치</p>${posPicker('ntPos', 39, 66, true)}</div></div>`
             : `<p class="q-sub">어디서부터 읽을까요?</p>${posPicker('pos', 0, 66)}`);
    sections.push({ title: S.status === 'continue' ? '어디까지 읽으셨어요?' : '어디서부터 읽을까요?', html: posQ });
  }
  if (PLAN_META.ai) sections.push({
    title: '더 알려주실 것 <span class="muted small" style="font-weight:400">(선택)</span>', html: `
      <textarea id="setupNote" rows="3" style="min-height:76px" maxlength="1000" placeholder="예) 로마서 7장까지 읽었어요 / 시편과 잠언은 이미 읽었어요 / 복음서 먼저, 그다음 시편을 읽고 싶어요">${esc(S.note)}</textarea>
      <p class="small muted" style="margin:4px 0 0">${PLAN_META.ai ? '✦ AI가 메모 내용까지 반영해 플랜을 다듬어요.' : 'AI가 연결되어 있지 않아 위 선택지로 플랜을 만들어요.'}</p>`,
  });
  view.innerHTML = `
    <div class="setup">
      <div class="page-head"><div><p class="muted small">${changing ? '플랜 바꾸기' : '환영해요, ' + esc(ME.username) + ' 님'}</p><h1>${changing ? '새 플랜을 만들어 볼까요?' : '어떻게 통독하고 계세요?'}</h1>
        <p class="muted" style="margin:6px 0 0">몇 가지만 알려 주시면 통독 플랜을 짜 드려요. 통독 중간이어도, 순서대로 읽지 않아도 괜찮아요.</p></div></div>
      <div class="card stack">
        ${sections.map((sec, i) => `<div><h2 class="q">${i + 1}. ${sec.title}</h2>${sec.html}</div>`).join('')}
        <div class="row"><button class="btn primary" id="propose">✦ 플랜 만들기</button>${changing ? '<a class="btn ghost" href="#/settings">취소</a>' : ''}</div>
      </div>
      <div id="proposal"></div>
    </div>`;
  const keepNote = () => { const n = $('#setupNote'); if (n) SETUP.note = n.value; };
  $$('.choice input').forEach(el => el.onchange = () => { keepNote(); SETUP[el.name] = el.value; renderSetup(arg); });
  $$('[data-pos]').forEach(el => el.onchange = () => {
    const p = SETUP[el.dataset.pos];
    if (el.dataset.k === 'book') { p.book = +el.value; p.chapter = 1; } else p.chapter = +el.value;
    keepNote(); renderSetup(arg);
  });
  $$('.qchip').forEach(el => el.onclick = () => { keepNote(); SETUP.quota = +el.dataset.q; renderSetup(arg); });
  const qi = $('#quotaInput');
  qi.onchange = () => { const v = Math.round(+qi.value); if (v >= 1 && v <= 30) { keepNote(); SETUP.quota = v; renderSetup(arg); } else if (qi.value) toast('하루 1~30장 사이로 정해 주세요'); };
  $$('.skip-btn').forEach(el => el.onclick = () => {
    const id = +el.dataset.skip, i = SETUP.skip.indexOf(id);
    if (i >= 0) SETUP.skip.splice(i, 1); else SETUP.skip.push(id);
    keepNote(); renderSetup(arg);
  });
  const cs = $('#clearSkip'); if (cs) cs.onclick = () => { SETUP.skip = []; keepNote(); renderSetup(arg); };
  $$('.bp-btn:not(.skip-btn)').forEach(el => el.onclick = () => {
    const id = +el.dataset.id, i = SETUP.books.indexOf(id);
    if (i >= 0) SETUP.books.splice(i, 1); else SETUP.books.push(id);
    keepNote(); renderSetup(arg);
  });
  const cb = $('#clearBooks'); if (cb) cb.onclick = () => { SETUP.books = []; keepNote(); renderSetup(arg); };
  const mp = $('#markPrior'); if (mp) mp.onchange = () => (SETUP.markPrior = mp.checked);
  $('#propose').onclick = async () => {
    keepNote();
    if (SETUP.order === 'custom' && !SETUP.books.length && !SETUP.note.trim()) { toast('읽고 싶은 책을 하나 이상 골라 주세요'); return; }
    const btn = $('#propose'); btn.disabled = true; btn.textContent = PLAN_META.ai ? 'AI가 플랜을 짜는 중…' : '플랜 만드는 중…';
    try {
      const r = await api('POST', '/api/plan/propose', SETUP);
      lastProposal = r.proposal;
      showProposal(r);
    } catch (e) { toast(e.message); }
    finally { btn.disabled = false; btn.textContent = '✦ 다시 만들기'; }
  };
}
function skipBtn(bk) {
  const on = SETUP.skip.includes(bk.id);
  return `<button type="button" class="bp-btn skip-btn ${on ? 'on' : ''}" data-skip="${bk.id}" title="${bk.name}">${bk.abbr}</button>`;
}
function bookBtn(bk) {
  const i = SETUP.books.indexOf(bk.id);
  return `<button type="button" class="bp-btn ${i >= 0 ? 'on' : ''}" data-id="${bk.id}" title="${bk.name}">${i >= 0 ? `<i>${i + 1}</i>` : ''}${bk.abbr}</button>`;
}
function showProposal(r) {
  const el = $('#proposal');
  const reset = PLAN_SET && SETUP.tracking === 'reset';
  const free = r.proposal.order === 'free';
  el.innerHTML = `<div class="card stack proposal">
    <div class="card-head" style="margin:0"><h2>추천 플랜</h2><span class="badge ${r.proposal.source === 'ai' ? 'accent' : ''}">${r.proposal.source === 'ai' ? '✦ AI 설계' : '기본 설계'}</span></div>
    <p class="proposal-msg">${esc(r.proposal.message)}</p>
    ${r.aiError ? `<p class="small error" style="margin:0">${esc(r.aiError)}</p>` : ''}
    ${r.noteIgnored && !r.aiError ? '<p class="small muted" style="margin:0">메모는 AI가 연결되면 반영돼요. 이미 읽은 범위는 시작 후 읽기표에서 직접 눌러 표시할 수도 있어요.</p>' : ''}
    <div class="row small"><span class="badge">${esc(r.label)}</span><span class="badge">읽은 장 ${r.readCount} / 1189</span>${r.estFinish ? `<span class="badge gold">예상 완독 ${fmtDate(r.estFinish, true)}</span>` : ''}</div>
    ${reset ? '<p class="small muted" style="margin:0">“새로 시작”을 골라서, 시작하면 읽기표가 비워진 상태로 이 플랜이 적용돼요.</p>' : ''}
    <div class="week">${r.preview.map(p => dayBox(p, free && r.proposal.quota)).join('')}</div>
    <div class="row"><button class="btn primary" id="applyPlan">이 플랜으로 시작하기</button><span class="small muted">나중에 설정에서 언제든 바꿀 수 있어요</span></div>
  </div>`;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#applyPlan').onclick = async () => {
    if (reset && !confirm('읽기표를 비우고 새 통독을 시작할까요?\n지금까지의 읽기 기록은 보관되고, 묵상·설교 노트는 그대로 남아요.')) return;
    await api('POST', '/api/plan/apply', { ...lastProposal, reset });
    PLAN_SET = true; renderSetup.stale = true; renderSetup.fresh = null;
    toast(reset ? '새 통독을 시작했어요!' : '플랜을 시작했어요!');
    location.hash = '#/home';
    await boot();
  };
}

// ---------- 통독 완료 축하 ----------
function celebrate(count) {
  const pieces = Array.from({ length: 36 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 12) * 0.12}s;animation-duration:${2.4 + (i % 5) * 0.35}s;background:${['var(--accent)', 'var(--hl)', 'var(--plan)', 'var(--read)'][i % 4]}"></i>`).join('');
  openModal(`<div class="celebrate">
    <div class="confetti" aria-hidden="true">${pieces}</div>
    <svg class="logo-mark lg" aria-hidden="true"><use href="#logo-cross"/></svg>
    <p class="cele-kicker">통독 완료</p>
    <h2 class="cele-title">${count}번째 통독을 마쳤어요!</h2>
    <p class="cele-body">창세기부터 요한계시록까지, 하루하루 말씀 앞에 머문 시간이 모였어요.<br>정말 수고 많으셨어요. 함께 기뻐합니다.</p>
    <blockquote class="cele-verse">내가 선한 싸움을 싸우고 나의 달려갈 길을 마치고 믿음을 지켰으니<cite>디모데후서 4:7</cite></blockquote>
    <div class="row" style="justify-content:center"><a class="btn primary" href="#/setup/new" data-close>새 통독 시작하기</a><button class="btn ghost" data-close>나중에</button></div>
  </div>`);
}

// ---------- 시작 ----------
async function boot() {
  try { ME = await api('GET', '/api/me'); } catch { showAuth(); return; }
  const t = await api('GET', '/api/bible/translations');
  TRANSLATIONS = t.translations;
  const pl = await api('GET', '/api/plan');
  PLAN_SET = !!pl.plan; PLAN_META = pl;
  $('#auth').hidden = true; $('#app').hidden = false;
  route();
}
initAuth();
boot();
