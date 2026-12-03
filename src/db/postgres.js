'use strict';
// Supabase(Postgres) 드라이버 — node-postgres(pg) 연결 풀. SQL은 ? 자리표시자로 쓰고 여기서 $1, $2…로 바꿈.
const { POSTGRES } = require('./schema');

// ? → $n (작은따옴표 문자열 안의 ?는 그대로)
function toPg(sql) {
  let n = 0, out = '', inStr = false;
  for (const ch of sql) {
    if (ch === "'") inStr = !inStr;
    out += !inStr && ch === '?' ? '$' + ++n : ch;
  }
  return out;
}

module.exports = function postgresDriver({ DATABASE_URL, DATABASE_CA_CERT, DATABASE_POOL_MAX }) {
  const pg = require('pg');
  pg.types.setTypeParser(20, v => Number(v)); // BIGINT(id, COUNT 등) → 숫자

  // 접속 문자열의 sslmode는 빼고 ssl 옵션을 직접 지정 (로컬 Postgres는 SSL 없이)
  const url = new URL(DATABASE_URL);
  url.searchParams.delete('sslmode');
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  const ssl = local ? false
    : DATABASE_CA_CERT ? { ca: DATABASE_CA_CERT, rejectUnauthorized: true } // Supabase CA로 서버 인증서까지 검증
    : { rejectUnauthorized: false }; // 암호화는 하되 인증서 검증은 생략
  if (!local && !DATABASE_CA_CERT) console.warn('[db] DATABASE_CA_CERT 없음 → 연결은 암호화되지만 서버 인증서는 검증하지 않아요 (DEPLOY.md 참고)');

  const pool = new pg.Pool({
    connectionString: url.toString(), ssl, max: DATABASE_POOL_MAX,
    idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000,
  });
  pool.on('error', e => console.error('[db] 연결 오류:', e.message));

  const make = runner => ({
    get: async (sql, ...p) => (await runner.query(toPg(sql), p)).rows[0],
    all: async (sql, ...p) => (await runner.query(toPg(sql), p)).rows,
    run: async (sql, ...p) => ({ changes: (await runner.query(toPg(sql), p)).rowCount || 0 }),
  });
  return {
    dialect: 'postgres',
    ...make(pool),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await fn(make(client));
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally { client.release(); }
    },
    async init() { await pool.query(POSTGRES); },
    // 복원 후 IDENTITY 시퀀스를 현재 최대 id에 맞춤
    async syncSequences() {
      for (const t of ['users', 'sermons']) {
        await pool.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`);
      }
    },
    async close() { await pool.end(); },
  };
};
module.exports.toPg = toPg;
