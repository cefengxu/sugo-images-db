import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from '../src/db.js';
import { parseLookupLogJsonlLine } from '../src/services/lookupQueryLogs.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const dir = path.resolve('logs/lookup');
  let names: string[] = [];
  try {
    names = (await fs.readdir(dir))
      .filter((name) => name.endsWith('.jsonl'))
      .sort();
  } catch (err) {
    console.error(`cannot read ${dir}`, err);
    process.exit(1);
  }

  let inserted = 0;
  let skipped = 0;
  for (const name of names) {
    const body = await fs.readFile(path.join(dir, name), 'utf8');
    const lines = body.split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      const row = parseLookupLogJsonlLine(line);
      if (!row) {
        skipped += 1;
        continue;
      }
      if (!dryRun) {
        await pool.query(
          `INSERT INTO lookup_query_logs
            (queried_at, name, name_norm, match_status, result_count, qids, duration_ms, error)
           VALUES
            (:queried_at, :name, :name_norm, :match_status, :result_count, CAST(:qids AS JSON), :duration_ms, :error)`,
          {
            queried_at: row.queried_at,
            name: row.name,
            name_norm: row.name_norm,
            match_status: row.match_status,
            result_count: row.result_count,
            qids: JSON.stringify(row.qids),
            duration_ms: row.duration_ms,
            error: row.error,
          },
        );
      }
      inserted += 1;
    }
  }

  console.log(JSON.stringify({ dryRun, files: names.length, inserted, skipped, dir }, null, 2));
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
