// Test helper: runs one SQL statement against the app's database while the dev server is stopped (the embedded database; or the Postgres in DATABASE_URL when it is set).
//   node tests/expiry_db.mjs "select ..." '["param"]'
const text = process.argv[2];
const params = JSON.parse(process.argv[3] || '[]');
let rows;
if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  rows = (await c.query(text, params)).rows;
  await c.end();
} else {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(process.env.PGLITE_DIR || './data/pgdata');
  rows = (await db.query(text, params)).rows;
  await db.close();
}
console.log(JSON.stringify(rows));
