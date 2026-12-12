import type { RowDataPacket } from 'mysql2';
import { pool } from '../src/db.js';
import { SCHEMA_SQL } from '../src/schema.js';

async function ensureColumn(
  table: string,
  column: string,
  alterSql: string,
  label: string,
) {
  const [cols] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = :table
       AND COLUMN_NAME = :column`,
    { table, column },
  );
  if (!cols.length) {
    await pool.query(alterSql);
    console.log(label);
  }
}

async function main() {
  const statements = SCHEMA_SQL.split(';').map((s) => s.trim()).filter(Boolean);
  for (const sql of statements) {
    await pool.query(sql);
  }
  await ensureColumn(
    'attractions',
    'country_primary_zh',
    `ALTER TABLE attractions
     ADD COLUMN country_primary_zh VARCHAR(128) NULL AFTER countries_zh,
     ADD KEY idx_attractions_country_primary (country_primary_zh)`,
    'added country_primary_zh column',
  );
  await ensureColumn(
    'attraction_images',
    'width',
    `ALTER TABLE attraction_images
     ADD COLUMN width INT UNSIGNED NULL AFTER bytes,
     ADD COLUMN height INT UNSIGNED NULL AFTER width`,
    'added image width/height columns',
  );
  await ensureColumn(
    'attractions',
    'catalog_tier',
    `ALTER TABLE attractions
     ADD COLUMN catalog_tier ENUM('light','medium','heavy') NOT NULL DEFAULT 'light' AFTER tour_score,
     ADD KEY idx_attractions_catalog_tier (catalog_tier)`,
    'added catalog_tier column',
  );
  await ensureColumn(
    'lookup_query_logs',
    'name_zh',
    `ALTER TABLE lookup_query_logs
     ADD COLUMN name_zh VARCHAR(512) NULL AFTER name_norm`,
    'added lookup_query_logs.name_zh column',
  );
  await ensureColumn(
    'lookup_query_logs',
    'resolved_at',
    `ALTER TABLE lookup_query_logs
     ADD COLUMN resolved_at DATETIME(3) NULL AFTER country,
     ADD COLUMN resolved_qid VARCHAR(32) NULL AFTER resolved_at`,
    'added lookup_query_logs.resolved_at/resolved_qid columns',
  );
  console.log('migrate ok');
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
