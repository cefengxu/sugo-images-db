import type { ResultSetHeader } from 'mysql2';
import { pool } from '../src/db.js';

/**
 * Mirrors primaryCountry(): first `|`-separated segment, trimmed.
 * Empty / whitespace-only countries_zh → NULL.
 */
async function main() {
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE attractions
     SET country_primary_zh = NULLIF(
       TRIM(SUBSTRING_INDEX(COALESCE(countries_zh, ''), '|', 1)),
       ''
     )`,
  );
  console.log(`backfill country_primary_zh ok: ${result.affectedRows} rows`);
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
