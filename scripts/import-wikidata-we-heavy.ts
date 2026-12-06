import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../src/db.js';
import {
  INCLUDE_TYPES,
  WE_COUNTRIES,
  WE_COUNTRY_NAMES,
  buildWeHeavyCountrySparql,
  mapWeHeavyRow,
  parseWeHeavyArgs,
  type WeHeavyAttractionRow,
} from '../src/import/wikidataWeHeavy.js';

const WDQS = 'https://query.wikidata.org/sparql';
const USER_AGENT = 'sugo-images-db/we-heavy (https://github.com/local; attraction catalog import)';
const PAGE_SIZE = 1000;

const INSERT_SQL = `INSERT INTO attractions (
  wikidata_qid, name_zh, name_en, countries_zh, country_primary_zh, type_zh, type_group,
  lat, lon, is_world_heritage, unesco_id, tour_score, catalog_tier, meta_json
) VALUES (
  :wikidata_qid, :name_zh, :name_en, :countries_zh, :country_primary_zh, :type_zh, :type_group,
  :lat, :lon, :is_world_heritage, :unesco_id, :tour_score, :catalog_tier, CAST(:meta_json AS JSON)
)`;

function countryQidByZh(name: string): string | null {
  for (const [qid, info] of Object.entries(WE_COUNTRIES)) {
    if (info.countries_zh === name) return qid;
  }
  return null;
}

type SparqlBinding = Record<string, { type: string; value: string }>;

type SparqlResponse = {
  results?: { bindings?: SparqlBinding[] };
};

function qidFromUri(uri: string): string {
  const m = uri.match(/\/(Q\d+)$/);
  return m ? m[1] : uri;
}

function parseCoords(wkt: string | undefined): { lat: number | null; lon: number | null } {
  if (!wkt) return { lat: null, lon: null };
  // Point(lon lat)
  const m = wkt.match(/Point\(\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*\)/i);
  if (!m) return { lat: null, lon: null };
  return { lon: Number(m[1]), lat: Number(m[2]) };
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

/** Progress goes to stderr so the final JSON summary stays clean on stdout. */
function log(msg: string) {
  console.error(`[we-heavy] ${msg}`);
}

async function fetchSparql(query: string, attempt = 1): Promise<SparqlBinding[]> {
  const url = `${WDQS}?format=json&query=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': USER_AGENT,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if ((res.status === 429 || res.status === 504 || res.status >= 500) && attempt < 4) {
      log(`WDQS ${res.status}，${1500 * attempt}ms 后重试 (${attempt}/3)…`);
      await sleep(1500 * attempt);
      return fetchSparql(query, attempt + 1);
    }
    throw new Error(`WDQS HTTP ${res.status}: ${body.slice(0, 400)}`);
  }
  const data = (await res.json()) as SparqlResponse;
  return data.results?.bindings ?? [];
}

type Aggregated = {
  wikidata_qid: string;
  name_en: string | null;
  name_zh: string | null;
  country_qid: string;
  type_qids: Set<string>;
  lat: number | null;
  lon: number | null;
  sitelinks: number;
  unesco_id: string | null;
};

function mergeBinding(
  agg: Map<string, Aggregated>,
  countryQid: string,
  includeRoot: string,
  b: SparqlBinding,
) {
  const itemUri = b.item?.value;
  if (!itemUri) return;
  const qid = qidFromUri(itemUri);
  let row = agg.get(qid);
  if (!row) {
    const { lat, lon } = parseCoords(b.coords?.value);
    row = {
      wikidata_qid: qid,
      name_en: b.en?.value ?? null,
      name_zh: b.zh?.value ?? null,
      country_qid: countryQid,
      type_qids: new Set([includeRoot]),
      lat,
      lon,
      sitelinks: Number(b.sitelinks?.value ?? 0),
      unesco_id: b.unesco?.value
        ? b.unesco.value.includes('/')
          ? qidFromUri(b.unesco.value)
          : b.unesco.value
        : null,
    };
    agg.set(qid, row);
  }
  row.type_qids.add(includeRoot);
  if (b.en?.value && !row.name_en) row.name_en = b.en.value;
  if (b.zh?.value && !row.name_zh) row.name_zh = b.zh.value;
  if (b.type?.value) row.type_qids.add(qidFromUri(b.type.value));
  if (b.unesco?.value && !row.unesco_id) {
    row.unesco_id = b.unesco.value.includes('/')
      ? qidFromUri(b.unesco.value)
      : b.unesco.value;
  }
}

async function fetchCountryCandidates(
  countryQid: string,
  countryLabel: string,
  maxItems: number | null,
): Promise<Aggregated[]> {
  const agg = new Map<string, Aggregated>();
  const roots = [...INCLUDE_TYPES];
  const totalRoots = roots.length;

  for (let i = 0; i < roots.length; i++) {
    const includeRoot = roots[i];
    if (maxItems != null && agg.size >= maxItems) {
      log(`${countryLabel}: 已达 --limit=${maxItems}，跳过剩余类型`);
      break;
    }
    log(`${countryLabel}: 查类型 ${includeRoot} (${i + 1}/${totalRoots})，当前候选 ${agg.size}`);
    let offset = 0;
    let page = 0;
    for (;;) {
      if (maxItems != null && agg.size >= maxItems) break;
      page += 1;
      const before = agg.size;
      const query = buildWeHeavyCountrySparql(countryQid, {
        limit: PAGE_SIZE,
        offset,
        includeRoot,
      });
      const bindings = await fetchSparql(query);
      if (!bindings.length) {
        log(`${countryLabel}: ${includeRoot} 第 ${page} 页无结果`);
        break;
      }
      for (const b of bindings) mergeBinding(agg, countryQid, includeRoot, b);
      log(
        `${countryLabel}: ${includeRoot} 第 ${page} 页 +${agg.size - before} 新实体（本页 ${bindings.length} 行，累计候选 ${agg.size}）`,
      );
      offset += bindings.length;
      if (bindings.length < PAGE_SIZE) break;
      await sleep(600);
    }
    await sleep(400);
  }

  let rows = [...agg.values()];
  if (maxItems != null) rows = rows.slice(0, maxItems);
  log(`${countryLabel}: SPARQL 拉取结束，候选 ${rows.length}`);
  return rows;
}

async function main() {
  const { dryRun, countryZh, limit } = parseWeHeavyArgs(process.argv.slice(2));

  let targets = Object.entries(WE_COUNTRIES);
  if (countryZh) {
    const qid = countryQidByZh(countryZh);
    if (!qid) {
      throw new Error(
        `unknown --country=${countryZh}; expected one of ${WE_COUNTRY_NAMES.join(', ')}`,
      );
    }
    targets = [[qid, WE_COUNTRIES[qid]]];
  }

  log(
    `开始 ${dryRun ? '演练(--dry-run)' : '正式导入'}；国家=${targets
      .map(([, c]) => c.countries_zh)
      .join('、')}${limit != null ? `；limit=${limit}` : ''}`,
  );

  const conn = await pool.getConnection();
  const summary: Record<string, unknown> = {
    dry_run: dryRun,
    countries: targets.map(([, c]) => c.countries_zh),
    per_country: {} as Record<string, Record<string, number>>,
  };

  let fetched = 0;
  let filtered_out = 0;
  let already_exists = 0;
  let inserted = 0;
  let would_insert = 0;
  let row_errors = 0;

  try {
    log('读取库内已有 QID…');
    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT wikidata_qid FROM attractions',
    );
    const existingQids = new Set(existingRows.map((r) => String(r.wikidata_qid)));
    log(`库内已有 ${existingQids.size} 个 QID`);

    if (!dryRun) await conn.beginTransaction();

    try {
      for (let ci = 0; ci < targets.length; ci++) {
        const [countryQid, info] = targets[ci];
        log(`—— 国家 ${info.countries_zh} (${ci + 1}/${targets.length}) ——`);
        const countryStats = {
          fetched: 0,
          mapped: 0,
          already_exists: 0,
          inserted: 0,
          would_insert: 0,
          filtered_out: 0,
          row_errors: 0,
        };

        const candidates = await fetchCountryCandidates(
          countryQid,
          info.countries_zh,
          limit,
        );
        countryStats.fetched = candidates.length;
        fetched += candidates.length;

        log(`${info.countries_zh}: 开始过滤/入库，共 ${candidates.length} 条候选`);
        for (const c of candidates) {
          const mapped = mapWeHeavyRow({
            wikidata_qid: c.wikidata_qid,
            name_en: c.name_en,
            name_zh: c.name_zh,
            country_qid: c.country_qid,
            type_qids: [...c.type_qids],
            lat: c.lat,
            lon: c.lon,
            sitelinks: c.sitelinks,
            unesco_id: c.unesco_id,
          });
          if (!mapped) {
            filtered_out += 1;
            countryStats.filtered_out += 1;
            continue;
          }
          countryStats.mapped += 1;

          if (existingQids.has(mapped.wikidata_qid)) {
            already_exists += 1;
            countryStats.already_exists += 1;
            continue;
          }

          if (dryRun) {
            would_insert += 1;
            countryStats.would_insert += 1;
            existingQids.add(mapped.wikidata_qid);
            continue;
          }

          try {
            await conn.query(INSERT_SQL, mapped as WeHeavyAttractionRow);
            existingQids.add(mapped.wikidata_qid);
            inserted += 1;
            countryStats.inserted += 1;
          } catch (err: unknown) {
            const code = (err as { code?: string })?.code;
            if (code === 'ER_DUP_ENTRY') {
              already_exists += 1;
              countryStats.already_exists += 1;
              existingQids.add(mapped.wikidata_qid);
            } else {
              row_errors += 1;
              countryStats.row_errors += 1;
            }
          }
        }

        (summary.per_country as Record<string, Record<string, number>>)[info.countries_zh] =
          countryStats;
        log(
          `${info.countries_zh} 完成：fetched=${countryStats.fetched} mapped=${countryStats.mapped} ` +
            `exists=${countryStats.already_exists} ` +
            (dryRun
              ? `would_insert=${countryStats.would_insert}`
              : `inserted=${countryStats.inserted}`) +
            ` filtered=${countryStats.filtered_out}`,
        );

        await sleep(1000);
      }

      if (!dryRun) {
        await conn.commit();
        log('事务已提交');
      }
    } catch (err) {
      if (!dryRun) await conn.rollback();
      throw err;
    }

    summary.fetched = fetched;
    summary.filtered_out = filtered_out;
    summary.already_exists = already_exists;
    summary.row_errors = row_errors;
    if (dryRun) summary.would_insert = would_insert;
    else summary.inserted = inserted;

    log('全部完成，输出汇总 JSON：');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
