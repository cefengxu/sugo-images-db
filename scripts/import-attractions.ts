import fs from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx';
import { pool } from '../src/db.js';
import { mapAttractionRow } from '../src/import/mapAttractionRow.js';

const DEFAULT_PATH = path.resolve('docs/data/tour_common_attractions.xlsx');

async function main() {
  const file = process.argv[2] || DEFAULT_PATH;
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`);
  const wb = XLSX.readFile(file);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  let upserted = 0;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const raw of rows) {
      const m = mapAttractionRow(raw);
      if (!m) continue;
      await conn.query(
        `INSERT INTO attractions (
           wikidata_qid, name_zh, name_en, countries_zh, country_primary_zh, type_zh, type_group,
           lat, lon, is_world_heritage, unesco_id, tour_score, catalog_tier, meta_json
         ) VALUES (
           :wikidata_qid, :name_zh, :name_en, :countries_zh, :country_primary_zh, :type_zh, :type_group,
           :lat, :lon, :is_world_heritage, :unesco_id, :tour_score, :catalog_tier, CAST(:meta_json AS JSON)
         )
         ON DUPLICATE KEY UPDATE
           name_zh=VALUES(name_zh), name_en=VALUES(name_en),
           countries_zh=VALUES(countries_zh), country_primary_zh=VALUES(country_primary_zh),
           type_zh=VALUES(type_zh), type_group=VALUES(type_group), lat=VALUES(lat), lon=VALUES(lon),
           is_world_heritage=VALUES(is_world_heritage), unesco_id=VALUES(unesco_id),
           tour_score=VALUES(tour_score), meta_json=VALUES(meta_json)`,
        { ...m, catalog_tier: 'light' },
      );
      upserted += 1;
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
    await pool.end();
  }
  console.log(`import ok: ${upserted} rows from ${file}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});