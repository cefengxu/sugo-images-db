import { pool } from '../src/db.js';
import { SCHEMA_SQL } from '../src/schema.js';

async function main() {
  const statements = SCHEMA_SQL.split(';').map((s) => s.trim()).filter(Boolean);
  for (const sql of statements) {
    await pool.query(sql);
  }
  console.log('migrate ok');
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});