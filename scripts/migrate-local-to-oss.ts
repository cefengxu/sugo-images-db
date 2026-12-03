import fs from 'node:fs/promises';
import path from 'node:path';
import type { RowDataPacket } from 'mysql2';
import { config, isOssConfigured } from '../src/config.js';
import { pool } from '../src/db.js';
import { putObject } from '../src/oss/client.js';

async function main() {
  if (!isOssConfigured()) {
    throw new Error('OSS is not configured; set OSS_BUCKET/ENDPOINT/ACCESS_KEY_*');
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, file_path FROM attraction_images ORDER BY id ASC`,
  );

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    const key = String(row.file_path || '').replace(/^\/+/, '');
    if (!key) {
      skipped += 1;
      continue;
    }
    const abs = path.resolve(config.uploadDir, key);
    const root = path.resolve(config.uploadDir);
    if (abs === root || !abs.startsWith(root + path.sep)) {
      console.warn(`skip unsafe path id=${row.id} key=${key}`);
      skipped += 1;
      continue;
    }

    try {
      await fs.access(abs);
    } catch {
      skipped += 1;
      continue;
    }

    try {
      const buf = await fs.readFile(abs);
      const ext = path.extname(key).toLowerCase();
      const mime =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      await putObject(key, buf, mime);
      await fs.unlink(abs);
      uploaded += 1;
      console.log(`uploaded id=${row.id} ${key}`);
    } catch (err: any) {
      failed += 1;
      console.error(`failed id=${row.id} ${key}: ${err?.message || err}`);
    }
  }

  console.log(`migrate:oss done uploaded=${uploaded} skipped=${skipped} failed=${failed}`);
  await pool.end();
  if (failed) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
