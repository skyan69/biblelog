'use strict';
// 환경 설정 (.env → process.env). 배포 환경(Render)에서는 대시보드의 환경 변수를 사용.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || m[1] in process.env) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); // 따옴표로 감싼 값은 그대로
    else v = v.replace(/\s+#.*$/, '');              // 따옴표 없는 값 뒤의 # 주석 제거
    process.env[m[1]] = v;
  }
}
loadEnv(path.join(ROOT, '.env'));

const env = process.env;
const production = env.NODE_ENV === 'production';
const DATABASE_URL = env.DATABASE_URL || '';

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  PORT: Number(env.PORT || 3000),
  production,

  // DB: DATABASE_URL(Supabase Postgres)이 있으면 Postgres, 없으면 로컬 SQLite 파일
  DATABASE_URL,
  DATABASE_CA_CERT: (env.DATABASE_CA_CERT || '').replace(/\\n/g, '\n'), // 있으면 서버 인증서까지 검증
  DATABASE_POOL_MAX: Number(env.DATABASE_POOL_MAX || 5),
  DATA_DIR: path.resolve(ROOT, env.DATA_DIR || 'data'), // 상대 경로는 실행 위치가 아니라 프로젝트 폴더 기준

  // 백업: SQLite는 data/backups/, Postgres는 Supabase Storage(비공개 버킷)
  BACKUP_INTERVAL_H: Number(env.BACKUP_INTERVAL_HOURS || (DATABASE_URL ? 24 : 6)),
  BACKUP_KEEP: Number(env.BACKUP_KEEP || 30),
  // https://xxxx.supabase.co 만 사용 (…/rest/v1 같은 경로까지 붙여 넣어도 동작)
  SUPABASE_URL: (() => { try { return env.SUPABASE_URL ? new URL(env.SUPABASE_URL.trim()).origin : ''; } catch { return ''; } })(),
  SUPABASE_SERVICE_KEY: env.SUPABASE_SERVICE_KEY || '',
  BACKUP_BUCKET: env.BACKUP_BUCKET || 'backups',

  // 보안
  ALLOW_SIGNUP: (env.ALLOW_SIGNUP || 'true') !== 'false',
  COOKIE_SECURE: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
  TRUST_PROXY: env.TRUST_PROXY ? env.TRUST_PROXY === 'true' : production, // Render 등 프록시 뒤에서 실제 IP 사용
  SESSION_DAYS: 30,

  // 앱
  DEFAULT_QUOTA: 3,
  TZ: 'Asia/Seoul',

  // AI 플랜 설계 (선택)
  GEMINI_API_KEY: env.GEMINI_API_KEY || '',
  GEMINI_MODELS: (env.GEMINI_MODEL || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map(x => x.trim()).filter(Boolean),
  GEMINI_BASE_URL: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com',
  ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || '',
  AI_MODEL: env.AI_MODEL || 'claude-opus-5-5',
};
