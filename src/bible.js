'use strict';
// 성경 구조(권·장), 통독 순서, 본문 가져오기(bolls.life + DB 캐시)
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const BIBLE = require('../public/bible-data.js');
const config = require('./config');
const db = require('./db');
const { httpError, nowIso } = require('./util');

const CANON = [];
for (const b of BIBLE.books) for (let c = 1; c <= b.verses.length; c++) CANON.push([b.id, c]);
const TOTAL_CHAPTERS = CANON.length; // 1189
const OT = CANON.filter(([b]) => b <= 39), NT = CANON.filter(([b]) => b >= 40);
const PRIOR_DATE = '1900-01-01'; // 이 사이트 이전에 읽은 장 (통계·연속일에는 포함하지 않음)

const bookOf = id => BIBLE.books[id - 1];
const validChapter = (b, c) => Number.isInteger(b) && Number.isInteger(c) && b >= 1 && b <= 66 && c >= 1 && c <= bookOf(b).verses.length;

// ---------- 통독 순서 ----------
const ORDERS = {
  canonical: '성경 순서대로 (창세기 → 요한계시록)',
  nt_first: '신약 먼저 (마태복음 → 요한계시록 → 창세기 → 말라기)',
  parallel: '구약·신약 함께',
  chronological: '역사 흐름순 (사건이 일어난 순서대로)',
  custom: '내가 고른 책 순서대로',
  free: '자유 통독 (순서 없이 읽고 기록)',
};
// 역사 흐름순: 권 단위 연대기 (욥기는 족장 시대, 시편·잠언은 다윗·솔로몬 시대, 예언서는 활동 시기, 서신은 사도행전 흐름)
const CHRONO_BOOKS = [1, 18, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 19, 11, 20, 21, 22, 12, 14, 32, 30, 28, 23, 33, 34, 36, 35, 29, 24, 25, 31, 26, 27, 15, 37, 38, 17, 16, 39,
  40, 41, 42, 43, 44, 59, 48, 52, 53, 46, 47, 45, 49, 50, 51, 57, 54, 56, 60, 61, 55, 58, 65, 62, 63, 64, 66];
const chaptersOfBooks = ids => ids.flatMap(id => CANON.filter(([b]) => b === id));
const quotaOf = plan => Math.min(30, Math.max(1, Math.round(Number(plan?.quota) || config.DEFAULT_QUOTA)));
// 구약·신약 함께: 하루 분량을 구약:신약 ≈ 2:1로 나눔 (1장이면 구약·구약·신약 순서로 번갈아)
function parallelSplit(q) {
  if (q < 2) return { ot: 0, nt: 0, pattern: ['O', 'O', 'N'] };
  const nt = Math.max(1, Math.round(q / 3));
  return { ot: q - nt, nt, pattern: [...Array(q - nt).fill('O'), ...Array(nt).fill('N')] };
}
function orderLabel(plan) {
  if (!plan) return '';
  const q = quotaOf(plan);
  let label = ORDERS[plan.order] || ORDERS.canonical;
  if (plan.order === 'parallel') {
    const sp = parallelSplit(q);
    label += q < 2 ? ' (구약 2일 · 신약 1일 번갈아)' : ` (매일 구약 ${sp.ot}장 + 신약 ${sp.nt}장)`;
  }
  if (plan.order === 'custom' && plan.books?.length) {
    label = '내가 고른 순서 (' + plan.books.slice(0, 4).map(id => bookOf(id).abbr).join(' → ') + (plan.books.length > 4 ? ' → …' : '') + ')';
  }
  if (plan.later?.length) label += ` · ${plan.later.slice(0, 2).map(id => bookOf(id).name).join('·')}${plan.later.length > 2 ? ` 외 ${plan.later.length - 2}권` : ''} 마지막에`;
  return `${label} · 하루 ${q}장`;
}
const idxIn = (list, pos) => (pos ? list.findIndex(([b, c]) => b === pos[0] && c === pos[1]) : -1);
const rotate = (list, at) => { const i = Math.max(0, idxIn(list, at)); return [...list.slice(i), ...list.slice(0, i)]; };
function baseOrder(order, plan) {
  if (order === 'nt_first') return [...NT, ...OT];
  if (order === 'chronological') return chaptersOfBooks(CHRONO_BOOKS);
  if (order === 'custom') {
    // 고른 책을 고른 순서대로 먼저, 나머지 책은 성경 순서대로 이어서
    const picked = (plan?.books || []).filter(id => id >= 1 && id <= 66);
    return chaptersOfBooks([...picked, ...BIBLE.books.map(b => b.id).filter(id => !picked.includes(id))]);
  }
  return CANON; // canonical, free
}
// 플랜 순서 + "나중에 읽기"로 고른 책은 다른 책을 다 읽은 뒤 맨 마지막에 (성경 순서대로)
function sequenceFor(plan) {
  const later = (plan?.later || []).filter(id => Number.isInteger(id) && id >= 1 && id <= 66);
  const set = new Set(later);
  const seq = sequenceInner(plan, set);
  if (!later.length) return seq;
  return [...seq.filter(([b]) => !set.has(b)), ...chaptersOfBooks([...later].sort((a, b) => a - b))];
}
function sequenceInner(plan, later = new Set()) {
  if (!plan) return CANON;
  if (plan.order === 'parallel') {
    // 미룬 책을 먼저 빼고 섞어야 매일 구약·신약 비율이 유지됨
    const o = rotate(OT.filter(([b]) => !later.has(b)), plan.start), n = rotate(NT.filter(([b]) => !later.has(b)), plan.ntStart), out = [];
    const { pattern } = parallelSplit(quotaOf(plan));
    let i = 0, j = 0;
    while (i < o.length || j < n.length) {
      for (const slot of pattern) {
        if (slot === 'O' && i < o.length) out.push(o[i++]);
        else if (slot === 'N' && j < n.length) out.push(n[j++]);
        else if (i < o.length) out.push(o[i++]);
        else if (j < n.length) out.push(n[j++]);
      }
    }
    return out;
  }
  return rotate(baseOrder(plan.order, plan), plan.start);
}

// ---------- 입력 검증 ----------
function cleanRanges(ranges, max = 50) {
  if (!Array.isArray(ranges)) return [];
  const out = [];
  for (const r of ranges.slice(0, max)) {
    const book = Number(r.book), from = Number(r.from), to = Number(r.to ?? r.from);
    if (!validChapter(book, from) || !validChapter(book, to) || to < from) continue;
    out.push({ book, from, to });
  }
  return out;
}
function cleanPassages(ps) {
  if (!Array.isArray(ps)) return [];
  const out = [];
  for (const p of ps.slice(0, 30)) {
    const book = Number(p.book), sc = Number(p.sc), ec = Number(p.ec ?? p.sc);
    if (!validChapter(book, sc) || !validChapter(book, ec) || ec < sc) continue;
    const vs = bookOf(book).verses;
    let sv = p.sv ? Number(p.sv) : null, ev = p.ev ? Number(p.ev) : null;
    if (sv && (!Number.isInteger(sv) || sv < 1 || sv > vs[sc - 1])) sv = null;
    if (ev && (!Number.isInteger(ev) || ev < 1 || ev > vs[ec - 1])) ev = null;
    if (sc === ec && sv && ev && ev < sv) [sv, ev] = [ev, sv];
    out.push({ book, sc, sv, ec, ev });
  }
  return out;
}

// ---------- 본문 (번역본) ----------
const REMOTE_TR = {
  KRV: { name: '개역한글', lang: 'ko' },
  ESV: { name: 'ESV (영어)', lang: 'en' },
  NKJV: { name: 'NKJV (영어)', lang: 'en' },
  NLT: { name: 'NLT (영어)', lang: 'en' },
  KJV: { name: 'KJV (영어)', lang: 'en' },
};
// 사용 허가를 받은 번역본(JSON: [{book,chapter,verse,text}])을 data/bible/에 두면 사용 (예: NKRV.json = 개역개정)
const LOCAL_TR = {};
const stripTags = s => String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<S>.*?<\/S>/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
(function loadLocalBibles() {
  const dir = path.join(config.DATA_DIR, 'bible');
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const code = path.basename(f, '.json').toUpperCase();
    try {
      const arr = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const map = new Map();
      for (const v of arr) {
        const k = v.book * 1000 + v.chapter;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push({ verse: v.verse, text: stripTags(v.text) });
      }
      for (const list of map.values()) list.sort((a, b) => a.verse - b.verse);
      LOCAL_TR[code] = { name: code === 'NKRV' ? '개역개정' : code, data: map };
      console.log(`[bible] 로컬 번역본 로드: ${code} (${arr.length}절)`);
    } catch (e) { console.error(`[bible] ${f} 로드 실패:`, e.message); }
  }
})();
function translations() {
  const list = [];
  for (const [code, t] of Object.entries(LOCAL_TR)) list.push({ code, name: t.name, local: true });
  for (const [code, t] of Object.entries(REMOTE_TR)) list.push({ code, name: t.name });
  return list;
}
const defaultTr = () => (LOCAL_TR.NKRV ? 'NKRV' : 'KRV');
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'bibleblog/1.0' }, timeout: 15000 }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let body = ''; res.setEncoding('utf8');
      res.on('data', c => (body += c));
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
async function getChapter(tr, book, chapter) {
  if (LOCAL_TR[tr]) return LOCAL_TR[tr].data.get(book * 1000 + chapter) || [];
  if (!REMOTE_TR[tr]) throw httpError(400, '지원하지 않는 번역본');
  const cached = await db.get('SELECT data FROM bible_cache WHERE tr = ? AND book = ? AND chapter = ?', tr, book, chapter);
  if (cached) return JSON.parse(cached.data);
  const raw = await fetchJson(`https://bolls.life/get-text/${tr}/${book}/${chapter}/`);
  const verses = raw.map(v => ({ verse: v.verse, text: stripTags(v.text) }));
  if (verses.length) {
    await db.run(`INSERT INTO bible_cache (tr, book, chapter, data, fetched_at) VALUES (?,?,?,?,?)
      ON CONFLICT (tr, book, chapter) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`, tr, book, chapter, JSON.stringify(verses), nowIso());
  }
  return verses;
}

module.exports = {
  BIBLE, CANON, TOTAL_CHAPTERS, OT, NT, PRIOR_DATE, ORDERS, bookOf, validChapter,
  quotaOf, parallelSplit, orderLabel, idxIn, baseOrder, sequenceFor, chaptersOfBooks,
  cleanRanges, cleanPassages, translations, defaultTr, getChapter,
};
