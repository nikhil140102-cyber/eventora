// Test helper: runs one SQL statement against the local embedded database while the dev server is stopped.
//   node tests/expiry_db.mjs "select ..." '["param"]'
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite(process.env.PGLITE_DIR || './data/pgdata');
const r = await db.query(process.argv[2], JSON.parse(process.argv[3] || '[]'));
console.log(JSON.stringify(r.rows));
await db.close();
