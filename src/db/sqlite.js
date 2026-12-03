'use strict';
// 로컬 개발용 SQLite 드라이버 (Node 22.5+ 내장 node:sqlite). Postgres 드라이버와 같은 비동기 인터페이스.
const fs = require('node:fs');
const path = require('node:path');
const { SQLITE, SQLITE_ADDED_COLUMNS } = require('./schema');

module.exports = function sqliteDriver({ DATA_DIR, file }) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const dbFile = file || path.join(DATA_DIR, 'tracker.db');
  const conn = new DatabaseSync(dbFile);
  const cache = new Map();
  const stmt = sql => {
    let s = cache.get(sql);
    if (!s) { s = conn.prepare(sql); cache.set(sql, s); }
    return s;
  };
  const q = {
    get: async (sql, ...p) => stmt(sql).get(...p),
    all: async (sql, ...p) => stmt(sql).all(...p),
    run: async (sql, ...p) => ({ changes: Number(stmt(sql).run(...p).changes) }),
  };
  let lock = Promise.resolve(); // 트랜잭션은 한 번에 하나씩
  return {
    dialect: 'sqlite',
    file: dbFile,
    ...q,
    async tx(fn) {
      const run = lock.then(async () => {
        conn.exec('BEGIN IMMEDIATE');
        try { const r = await fn(q); conn.exec('COMMIT'); return r; }
        catch (e) { conn.exec('ROLLBACK'); throw e; }
      });
      lock = run.catch(() => {});
      return run;
    },
    async init() {
      conn.exec(SQLITE);
      const cols = conn.prepare('PRAGMA table_info(users)').all().map(c => c.name);
      for (const [name, type] of SQLITE_ADDED_COLUMNS) if (!cols.includes(name)) conn.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
    },
    // SQLite 파일 스냅샷 (VACUUM INTO)
    async snapshot(target) { conn.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`); },
    async close() { conn.close(); },
  };
};
