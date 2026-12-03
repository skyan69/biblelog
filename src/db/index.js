'use strict';
// DATABASE_URL이 있으면 Supabase(Postgres), 없으면 로컬 SQLite
const config = require('../config');

const db = config.DATABASE_URL ? require('./postgres')(config) : require('./sqlite')(config);
module.exports = db;
