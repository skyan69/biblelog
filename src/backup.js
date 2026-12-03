'use strict';
// 백업
//  - SQLite: data/backups/ 에 DB 파일 스냅샷
//  - Postgres(Supabase): 전체 데이터를 JSON(gzip)으로 묶어 Supabase Storage 비공개 버킷에 업로드
//    (Supabase 무료 플랜은 자동 백업이 없어서 앱이 직접 보관)
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const config = require('./config');
const db = require('./db');
const { TABLES } = require('./db/schema');
const { insertMany } = require('./db/bulk');

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

// ---------- 전체 덤프 / 복원 (스크립트·백업 공용) ----------
async function dumpAll(from = db) {
  const tables = {};
  for (const [t, cols] of Object.entries(TABLES)) tables[t] = await from.all(`SELECT ${cols.join(', ')} FROM ${t}`);
  return { app: 'bibleblog', kind: 'full-backup', version: 1, createdAt: new Date().toISOString(), dialect: from.dialect, tables };
}

// 비어 있는 DB에 덤프를 넣음 (force면 기존 데이터를 지우고 넣음). 컬럼은 TABLES에 정의된 것만 사용.
async function restoreAll(dump, into = db, { force = false } = {}) {
  if (dump?.kind !== 'full-backup' || typeof dump.tables !== 'object') throw new Error('전체 백업 파일이 아닙니다');
  await into.init();
  const existing = await into.get('SELECT COUNT(*) AS n FROM users');
  if (existing.n > 0 && !force) throw new Error(`대상 DB에 이미 사용자 ${existing.n}명이 있어요. 덮어쓰려면 --force`);
  await into.tx(async t => {
    for (const name of [...Object.keys(TABLES)].reverse()) await t.run(`DELETE FROM ${name}`);
    if (force) await t.run('DELETE FROM sessions');
    for (const [name, cols] of Object.entries(TABLES)) {
      const rows = (dump.tables[name] || []).map(row => cols.map(c => (row[c] === undefined ? null : row[c])));
      await insertMany(t, name, cols, rows);
    }
  });
  if (into.syncSequences) await into.syncSequences();
  const counts = Object.fromEntries(Object.keys(TABLES).map(t => [t, (dump.tables[t] || []).length]));
  return counts;
}

// ---------- Supabase Storage ----------
const storageReady = () => !!(config.SUPABASE_URL && config.SUPABASE_SERVICE_KEY);
// 키 형식: 예전 service_role(JWT)은 Authorization에도 넣고, 새 sb_secret_ 키는 apikey 헤더만으로도 동작
let bearerOk = true;
async function storage(method, pathname, body, headers = {}) {
  const key = config.SUPABASE_SERVICE_KEY;
  const doFetch = withBearer => fetch(`${config.SUPABASE_URL}/storage/v1/${pathname}`, {
    method,
    headers: { apikey: key, ...(withBearer ? { Authorization: `Bearer ${key}` } : {}), ...headers },
    body,
    signal: AbortSignal.timeout(30000),
  });
  let res = await doFetch(bearerOk);
  if ((res.status === 401 || res.status === 403) && bearerOk && key.startsWith('sb_')) {
    bearerOk = false;
    res = await doFetch(false);
  }
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`Storage ${method} ${pathname} → HTTP ${res.status} ${text.slice(0, 200)}`), { status: res.status, body: text });
  try { return JSON.parse(text); } catch { return text; }
}
let bucketChecked = false;
async function ensureBucket() {
  if (bucketChecked) return;
  try { await storage('GET', `bucket/${config.BACKUP_BUCKET}`); }
  catch (e) {
    if (e.status !== 400 && e.status !== 404) throw e;
    await storage('POST', 'bucket', JSON.stringify({ id: config.BACKUP_BUCKET, name: config.BACKUP_BUCKET, public: false }), { 'Content-Type': 'application/json' });
    console.log(`[backup] Supabase Storage 비공개 버킷 생성: ${config.BACKUP_BUCKET}`);
  }
  bucketChecked = true;
}
async function listRemote() {
  const list = await storage('POST', `object/list/${config.BACKUP_BUCKET}`,
    JSON.stringify({ prefix: '', limit: 1000, sortBy: { column: 'name', order: 'asc' } }), { 'Content-Type': 'application/json' });
  return (Array.isArray(list) ? list : []).map(o => o.name).filter(n => n.endsWith('.json.gz')).sort();
}

// ---------- 백업 실행 ----------
let running = false;
async function backupNow(reason = 'auto') {
  if (running) return;
  running = true;
  try {
    if (db.dialect === 'sqlite') {
      const dir = path.join(config.DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `tracker-${stamp()}-${reason}.db`);
      await db.snapshot(file);
      const files = fs.readdirSync(dir).filter(f => f.endsWith('.db')).sort();
      for (const f of files.slice(0, Math.max(0, files.length - config.BACKUP_KEEP))) fs.unlinkSync(path.join(dir, f));
      console.log(`[backup] ${path.basename(file)}`);
      return;
    }
    if (!storageReady()) { console.warn('[backup] SUPABASE_URL / SUPABASE_SERVICE_KEY가 없어 외부 백업을 건너뜀'); return; }
    await ensureBucket();
    const gz = zlib.gzipSync(JSON.stringify(await dumpAll()));
    const name = `bibleblog-${stamp()}-${reason}.json.gz`;
    await storage('POST', `object/${config.BACKUP_BUCKET}/${name}`, gz, { 'Content-Type': 'application/gzip', 'x-upsert': 'false' });
    const names = await listRemote();
    const old = names.slice(0, Math.max(0, names.length - config.BACKUP_KEEP));
    if (old.length) await storage('DELETE', `object/${config.BACKUP_BUCKET}`, JSON.stringify({ prefixes: old }), { 'Content-Type': 'application/json' });
    console.log(`[backup] Supabase Storage에 저장: ${name} (${Math.round(gz.length / 1024)}KB, 보관 ${Math.min(names.length, config.BACKUP_KEEP)}개)`);
  } catch (e) {
    console.error('[backup] 실패:', e.message);
  } finally { running = false; }
}

// 가장 최근 백업이 주기보다 오래됐으면 바로 백업 (무료 서버는 잠들었다 깨어나므로 시작할 때 확인)
async function backupIfDue() {
  if (db.dialect === 'sqlite') return backupNow('startup');
  if (!storageReady()) return backupNow('startup'); // 경고만 출력
  try {
    await ensureBucket();
    const last = (await listRemote()).pop();
    const m = last && last.match(/bibleblog-(\d{8})-(\d{6})/);
    const lastTime = m ? Date.parse(`${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6)}T${m[2].slice(0, 2)}:${m[2].slice(2, 4)}:${m[2].slice(4)}Z`) : 0;
    if (Date.now() - lastTime >= config.BACKUP_INTERVAL_H * 3600e3) await backupNow('auto');
  } catch (e) { console.error('[backup] 확인 실패:', e.message); }
}

function scheduleBackups() {
  setTimeout(backupIfDue, 5000).unref();
  setInterval(() => backupNow('auto'), config.BACKUP_INTERVAL_H * 3600e3).unref();
}

module.exports = { dumpAll, restoreAll, backupNow, backupIfDue, scheduleBackups, storageReady, listRemote, storage };
