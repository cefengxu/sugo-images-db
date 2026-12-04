import fs from 'node:fs';
import path from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import XLSX from 'xlsx';
import { pool } from '../src/db.js';
import {
  mapWikidataMajorRow,
  passesMediumCatalogFilter,
} from '../src/import/wikidataMajor.js';

const DEFAULT_PATH = path.resolve('docs/data/wikidata_major_attractions.xlsx');

const INSERT_SQL = `INSERT INTO attractions (
  wikidata_qid, name_zh, name_en, countries_zh, country_primary_zh, type_zh, type_group,
  lat, lon, is_world_heritage, unesco_id, tour_score, catalog_tier, meta_json
) VALUES (
  :wikidata_qid, :name_zh, :name_en, :countries_zh, :country_primary_zh, :type_zh, :type_group,
  :lat, :lon, :is_world_heritage, :unesco_id, :tour_score, :catalog_tier, CAST(:meta_json AS JSON)
)`;

function parseArgs(argv: string[]) {
  const dryRun = argv.includes('--dry-run');
  const fileArg = argv.find((a) => a !== '--dry-run');
  const file = fileArg || DEFAULT_PATH;
  return { file, dryRun };
}

async function main() {
  const { file, dryRun } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`);

  const wb = XLSX.readFile(file);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  const read = rows.length;
  let filtered_out = 0;
  let row_errors = 0;
  const candidates: ReturnType<typeof mapWikidataMajorRow>[] = [];

  for (const raw of rows) {
    if (!passesMediumCatalogFilter(raw)) {
      filtered_out += 1;
      continue;
    }
    const mapped = mapWikidataMajorRow(raw);
    if (!mapped) {
      row_errors += 1;
      continue;
    }
    candidates.push(mapped);
  }

  const conn = await pool.getConnection();
  try {
    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT wikidata_qid FROM attractions',
    );
    const existingQids = new Set(
      existingRows.map((r) => String(r.wikidata_qid)),
    );

    let already_exists = 0;
    let inserted = 0;
    let would_insert = 0;

    if (!dryRun) {
      await conn.beginTransaction();
    }

    try {
      for (const m of candidates) {
        if (!m) continue;
        if (existingQids.has(m.wikidata_qid)) {
          already_exists += 1;
          continue;
        }
        if (dryRun) {
          would_insert += 1;
          continue;
        }
        await conn.query(INSERT_SQL, m);
        existingQids.add(m.wikidata_qid);
        inserted += 1;
      }
      if (!dryRun) {
        await conn.commit();
      }
    } catch (err) {
      if (!dryRun) {
        await conn.rollback();
      }
      throw err;
    }

    const summary: Record<string, number | boolean | string> = {
      file,
      dry_run: dryRun,
      read,
      filtered_out,
      row_errors,
      already_exists,
    };
    if (dryRun) {
      summary.would_insert = would_insert;
    } else {
      summary.inserted = inserted;
    }
    console.log(JSON.stringify(summary));
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});