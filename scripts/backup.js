#!/usr/bin/env node
'use strict';
/*
 * 백업 도구 (.env 또는 환경 변수의 DB 설정을 사용)
 *
 *   node scripts/backup.js now                     지금 백업 (Supabase Storage 또는 data/backups)
 *   node scripts/backup.js list                    Supabase Storage의 백업 목록
 *   node scripts/backup.js download <이름> [파일]   Supabase Storage에서 백업 내려받기
 *   node scripts/backup.js dump <파일.json.gz>      현재 DB 전체를 파일로 저장
 *   node scripts/backup.js restore <파일.json.gz> [--force]
 *                                                  백업 파일을 DB에 복원 (기본: 빈 DB에만, --force: 덮어쓰기)
 */
const fs = require('node:fs');
const zlib = require('node:zlib');
const config = require('../src/config');
const db = require('../src/db');
const B = require('../src/backup');

const [cmd, a1, a2] = process.argv.slice(2);
const readDump = f => JSON.parse((f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)) : fs.readFileSync(f)).toString('utf8'));

(async () => {
  await db.init();
  if (cmd === 'now') await B.backupNow('manual');
  else if (cmd === 'list') {
    if (!B.storageReady()) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_KEY가 필요해요');
    for (const n of await B.listRemote()) console.log(n);
  } else if (cmd === 'download') {
    if (!a1) throw new Error('백업 이름을 적어 주세요 (list로 확인)');
    const res = await fetch(`${config.SUPABASE_URL}/storage/v1/object/${config.BACKUP_BUCKET}/${encodeURIComponent(a1)}`, {
      headers: { Authorization: `Bearer ${config.SUPABASE_SERVICE_KEY}`, apikey: config.SUPABASE_SERVICE_KEY },
    });
    if (!res.ok) throw new Error('내려받기 실패: HTTP ' + res.status);
    fs.writeFileSync(a2 || a1, Buffer.from(await res.arrayBuffer()));
    console.log('저장:', a2 || a1);
  } else if (cmd === 'dump') {
    if (!a1) throw new Error('저장할 파일 이름을 적어 주세요');
    fs.writeFileSync(a1, zlib.gzipSync(JSON.stringify(await B.dumpAll())));
    console.log('저장:', a1);
  } else if (cmd === 'restore') {
    if (!a1) throw new Error('복원할 파일을 적어 주세요');
    console.log('복원 완료:', await B.restoreAll(readDump(a1), db, { force: process.argv.includes('--force') }));
  } else {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 13).join('\n'));
  }
  await db.close();
})().catch(e => { console.error('실패:', e.message); process.exit(1); });
