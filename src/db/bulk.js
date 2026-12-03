'use strict';
// 여러 행을 한 문장으로 나눠 넣기 (원격 DB 왕복 횟수를 줄임). q는 db 또는 트랜잭션 객체.
async function insertMany(q, table, cols, rows, suffix = '') {
  if (!rows.length) return;
  const per = Math.max(1, Math.floor(900 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const values = chunk.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ');
    await q.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${values} ${suffix}`, ...chunk.flat());
  }
}
module.exports = { insertMany };
