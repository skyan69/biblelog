#!/usr/bin/env node
'use strict';
/*
 * 로컬 SQLite(data/tracker.db)의 모든 데이터를 Supabase(Postgres)로 옮깁니다.
 *
 *   DATABASE_URL="postgresql://..." node scripts/migrate-to-postgres.js [--from data/tracker.db] [--force]
 *
 * 대상 DB가 비어 있어야 합니다 (--force: 대상의 기존 데이터를 지우고 덮어씀).
 * 원본 SQLite 파일은 읽기만 하고 바꾸지 않습니다.
 */
const path = require('node:path');
const config = require('../src/config');

const args = process.argv.slice(2);
const fromIdx = args.indexOf('--from');
const file = path.resolve(fromIdx >= 0 ? args[fromIdx + 1] : path.join(config.DATA_DIR, 'tracker.db'));
const force = args.includes('--force');

(async () => {
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL이 필요해요 (Supabase 접속 문자열)');
  const sqlite = require('../src/db/sqlite')({ DATA_DIR: path.dirname(file), file });
  const pg = require('../src/db/postgres')(config);
  const { dumpAll, restoreAll } = require('../src/backup');
  await sqlite.init();
  const dump = await dumpAll(sqlite);
  console.log('원본:', file);
  for (const [t, rows] of Object.entries(dump.tables)) console.log(`  ${t}: ${rows.length}`);
  const counts = await restoreAll(dump, pg, { force });
  console.log('Supabase로 옮김:', counts);
  await sqlite.close(); await pg.close();
})().catch(e => { console.error('실패:', e.message); process.exit(1); });
