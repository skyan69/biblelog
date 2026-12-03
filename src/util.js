'use strict';
// 날짜(한국 시간)·입력 검증·에러 공통 함수
const { TZ } = require('./config');

const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => dtf.format(new Date()); // YYYY-MM-DD (한국 시간)
function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay();
const sundayOf = date => addDays(date, -weekday(date));
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const nowIso = () => new Date().toISOString();

const str = (v, max = 20000) => (typeof v === 'string' ? v : '').slice(0, max);
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
const parseJson = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };

module.exports = { today, addDays, weekday, sundayOf, isDate, nowIso, str, httpError, parseJson };
