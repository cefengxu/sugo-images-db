import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { readableUrl } from '../oss/urls.js';

export type AttractionNameRow = {
  wikidata_qid: string;
  name_zh: string | null;
  name_en: string | null;
};

export function rankAttractionMatches(rows: AttractionNameRow[], name: string): AttractionNameRow[] {
  const q = name.trim();
  if (!q) return [];
  const exactZh = rows.filter((r) => r.name_zh === q);
  const exactEn = rows.filter((r) => r.name_en === q && !exactZh.some((e) => e.wikidata_qid === r.wikidata_qid));
  const used = new Set([...exactZh, ...exactEn].map((r) => r.wikidata_qid));
  const fuzzy = rows.filter((r) => {
    if (used.has(r.wikidata_qid)) return false;
    return Boolean(
      (r.name_zh && r.name_zh.includes(q)) ||
        (r.name_en && r.name_en.toLowerCase().includes(q.toLowerCase())),
    );
  });
  return [...exactZh, ...exactEn, ...fuzzy].slice(0, 5);
}

export async function lookupByName(name: string) {
  const q = name.trim();
  if (!q) return { results: [] as unknown[] };

  const [candidates] = await pool.query<RowDataPacket[]>(
    `SELECT wikidata_qid, name_zh, name_en FROM attractions
     WHERE name_zh = :q OR name_en = :q OR name_zh LIKE :like OR name_en LIKE :like
     LIMIT 50`,
    { q, like: `%${q}%` },
  );

  const ranked = rankAttractionMatches(candidates as AttractionNameRow[], q);
  const results = [];

  for (const a of ranked) {
    const [images] = await pool.query<RowDataPacket[]>(
      `SELECT id, file_path, license, author, attribution_required, commercial_ok
       FROM attraction_images
       WHERE wikidata_qid = :qid AND status = 'confirmed'
       ORDER BY id ASC
       LIMIT 10`,
      { qid: a.wikidata_qid },
    );
    results.push({
      wikidata_qid: a.wikidata_qid,
      name_zh: a.name_zh,
      name_en: a.name_en,
      images: images.map((img) => ({
        id: img.id,
        url: readableUrl(String(img.file_path)),
        license: img.license,
        author: img.author,
        attribution_required: Boolean(img.attribution_required),
        commercial_ok: Boolean(img.commercial_ok),
      })),
    });
  }

  return { results };
}