import fs from 'node:fs';
import path from 'node:path';
import type { RowDataPacket } from 'mysql2';
import { pool } from '../src/db.js';
import {
  rankAttractionMatches,
  type AttractionNameRow,
} from '../src/services/lookup.js';

const DEFAULT_NAMES = path.resolve('docs/data/lookup-eval-names.txt');
const DEFAULT_REPORT = path.resolve('docs/lookup-catalog-hit-report.json');
const MISS_PREVIEW = 30;

type MatchKind = 'exact_zh' | 'exact_en' | 'fuzzy' | 'none';

type EvalRow = {
  query: string;
  hit: boolean;
  match_kind: MatchKind;
  top: {
    wikidata_qid: string;
    name_zh: string | null;
    name_en: string | null;
  } | null;
};

function loadNames(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

function dedupePreserveOrder(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) {
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function classifyMatch(query: string, top: AttractionNameRow | undefined): MatchKind {
  if (!top) return 'none';
  if (top.name_zh === query) return 'exact_zh';
  if (top.name_en === query) return 'exact_en';
  return 'fuzzy';
}

async function lookupCatalog(name: string): Promise<AttractionNameRow[]> {
  const q = name.trim();
  if (!q) return [];
  const [candidates] = await pool.query<RowDataPacket[]>(
    `SELECT wikidata_qid, name_zh, name_en FROM attractions
     WHERE name_zh = :q OR name_en = :q OR name_zh LIKE :like OR name_en LIKE :like
     LIMIT 50`,
    { q, like: `%${q}%` },
  );
  return rankAttractionMatches(candidates as AttractionNameRow[], q);
}

async function main() {
  const namesPath = process.argv[2] || DEFAULT_NAMES;
  const reportPath = process.argv[3] || DEFAULT_REPORT;
  if (!fs.existsSync(namesPath)) throw new Error(`missing names file: ${namesPath}`);

  const rawNames = loadNames(namesPath);
  const uniqueNames = dedupePreserveOrder(rawNames);

  const rows: EvalRow[] = [];
  for (const query of uniqueNames) {
    const ranked = await lookupCatalog(query);
    const top = ranked[0];
    const match_kind = classifyMatch(query, top);
    rows.push({
      query,
      hit: ranked.length > 0,
      match_kind,
      top: top
        ? {
            wikidata_qid: top.wikidata_qid,
            name_zh: top.name_zh,
            name_en: top.name_en,
          }
        : null,
    });
  }

  const hits = rows.filter((r) => r.hit).length;
  const misses = rows.filter((r) => !r.hit);
  const byKind = {
    exact_zh: rows.filter((r) => r.match_kind === 'exact_zh').length,
    exact_en: rows.filter((r) => r.match_kind === 'exact_en').length,
    fuzzy: rows.filter((r) => r.match_kind === 'fuzzy').length,
    none: rows.filter((r) => r.match_kind === 'none').length,
  };
  const unique_count = uniqueNames.length;
  const hit_rate = unique_count === 0 ? 0 : hits / unique_count;

  const report = {
    generated_at: new Date().toISOString(),
    names_path: path.resolve(namesPath),
    raw_count: rawNames.length,
    unique_count,
    hits,
    misses: misses.length,
    hit_rate,
    by_match_kind: byKind,
    results: rows,
    miss_list: misses.map((r) => r.query),
  };

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        raw_count: report.raw_count,
        unique_count: report.unique_count,
        hits: report.hits,
        misses: report.misses,
        hit_rate: report.hit_rate,
        by_match_kind: report.by_match_kind,
        report_path: path.resolve(reportPath),
        miss_preview: report.miss_list.slice(0, MISS_PREVIEW),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
