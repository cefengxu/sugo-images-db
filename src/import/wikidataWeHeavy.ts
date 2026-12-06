import {
  normalizeAttractionFields,
  normalizeWikidataQid,
  type NormalizedAttraction,
} from './normalizeAttractionFields.js';

export const HEAVY_MIN_SITELINKS = 6;

export type WeCountryInfo = {
  countries_zh: string;
  country_primary_zh: string;
};

/**
 * Tier-B tour-group destinations: Europe classics + East/SE Asia short-haul + China
 * (Wikidata country QID → zh name used as countries_zh / country_primary_zh).
 */
export const WE_COUNTRIES: Record<string, WeCountryInfo> = {
  // Europe classics. Italy is already in the catalog; skip this import pass.
  Q145: { countries_zh: '英国', country_primary_zh: '英国' },
  Q183: { countries_zh: '德国', country_primary_zh: '德国' },
  Q142: { countries_zh: '法国', country_primary_zh: '法国' },
  Q29: { countries_zh: '西班牙', country_primary_zh: '西班牙' },
  Q41: { countries_zh: '希腊', country_primary_zh: '希腊' },
  Q39: { countries_zh: '瑞士', country_primary_zh: '瑞士' },
  Q45: { countries_zh: '葡萄牙', country_primary_zh: '葡萄牙' },
  Q40: { countries_zh: '奥地利', country_primary_zh: '奥地利' },
  Q55: { countries_zh: '荷兰', country_primary_zh: '荷兰' },
  Q31: { countries_zh: '比利时', country_primary_zh: '比利时' },
  Q213: { countries_zh: '捷克', country_primary_zh: '捷克' },
  Q28: { countries_zh: '匈牙利', country_primary_zh: '匈牙利' },
  Q36: { countries_zh: '波兰', country_primary_zh: '波兰' },
  // North America + Russia (common long-haul tour markets)
  Q30: { countries_zh: '美国', country_primary_zh: '美国' },
  Q16: { countries_zh: '加拿大', country_primary_zh: '加拿大' },
  Q159: { countries_zh: '俄罗斯', country_primary_zh: '俄罗斯' },
  // Central Asia five stans
  Q232: { countries_zh: '哈萨克斯坦', country_primary_zh: '哈萨克斯坦' },
  Q265: { countries_zh: '乌兹别克斯坦', country_primary_zh: '乌兹别克斯坦' },
  Q813: { countries_zh: '吉尔吉斯斯坦', country_primary_zh: '吉尔吉斯斯坦' },
  Q863: { countries_zh: '塔吉克斯坦', country_primary_zh: '塔吉克斯坦' },
  Q874: { countries_zh: '土库曼斯坦', country_primary_zh: '土库曼斯坦' },
  // Africa tour hotspots
  Q79: { countries_zh: '埃及', country_primary_zh: '埃及' },
  Q1028: { countries_zh: '摩洛哥', country_primary_zh: '摩洛哥' },
  Q258: { countries_zh: '南非', country_primary_zh: '南非' },
  Q114: { countries_zh: '肯尼亚', country_primary_zh: '肯尼亚' },
  Q924: { countries_zh: '坦桑尼亚', country_primary_zh: '坦桑尼亚' },
  // Popular island destinations
  Q826: { countries_zh: '马尔代夫', country_primary_zh: '马尔代夫' },
  Q1027: { countries_zh: '毛里求斯', country_primary_zh: '毛里求斯' },
  Q1042: { countries_zh: '塞舌尔', country_primary_zh: '塞舌尔' },
  Q854: { countries_zh: '斯里兰卡', country_primary_zh: '斯里兰卡' },
  Q712: { countries_zh: '斐济', country_primary_zh: '斐济' },
  // East / Southeast Asia short-haul (+ domestic China)
  Q148: { countries_zh: '中华人民共和国', country_primary_zh: '中华人民共和国' },
  Q17: { countries_zh: '日本', country_primary_zh: '日本' },
  Q884: { countries_zh: '韩国', country_primary_zh: '韩国' },
  Q869: { countries_zh: '泰国', country_primary_zh: '泰国' },
  Q833: { countries_zh: '马来西亚', country_primary_zh: '马来西亚' },
  Q334: { countries_zh: '新加坡', country_primary_zh: '新加坡' },
  Q881: { countries_zh: '越南', country_primary_zh: '越南' },
  Q252: { countries_zh: '印度尼西亚', country_primary_zh: '印度尼西亚' },
  Q424: { countries_zh: '柬埔寨', country_primary_zh: '柬埔寨' },
  Q928: { countries_zh: '菲律宾', country_primary_zh: '菲律宾' },
};

export const WE_COUNTRY_NAMES = Object.values(WE_COUNTRIES).map((c) => c.countries_zh);

/**
 * Travel + city POI classes (plan options 1+2).
 * SPARQL uses P31/P279* against these roots.
 */
export const INCLUDE_TYPES = new Set<string>([
  // travel-oriented
  'Q570116', // tourist attraction
  'Q33506', // museum
  'Q207694', // art museum
  'Q839954', // archaeological site
  'Q23413', // castle
  'Q16560', // palace
  'Q16970', // church building
  'Q2977', // cathedral
  'Q44539', // temple
  'Q22698', // park
  'Q167346', // botanical garden
  'Q473972', // protected area
  'Q10864048', // nature reserve (also Q182049 used in some dumps)
  'Q182049', // reserve
  'Q4989906', // monument
  'Q9174', // memorial
  'Q6013329', // viewpoint / scenic overlook (common)
  'Q24354', // theatre building (venue — not a performance)
  'Q153562', // opera house
  'Q41253', // cinema (building; optional city POI)
  'Q43501', // zoo
  'Q2281788', // aquarium
  'Q194195', // amusement park
  'Q1107656', // garden
  'Q15243209', // historic site
  'Q641226', // amphitheatre
  'Q11315', // stadium (landmark sports venues)
  // city points
  'Q25550691', // town hall / city hall class
  'Q543654', // Rathaus / town hall
  'Q12280', // bridge
  'Q174782', // square / plaza
  'Q7075', // library
  'Q3918', // university (campus / institution as landmark)
  'Q19844914', // university building
  'Q11303', // skyscraper / tower landmark
  'Q39715', // lighthouse
  'Q12518', // tower
  'Q1329623', // cultural center
  'Q483110', // stadium (alt)
  'Q1370598', // observation deck
]);

/** Restaurants, bars, hotels, performances/events — never import. */
export const EXCLUDE_TYPES = new Set<string>([
  'Q11707', // restaurant
  'Q187456', // bar
  'Q212198', // pub
  'Q30022', // café
  'Q622425', // nightclub
  'Q27686', // hotel
  'Q11600334', // fast food restaurant
  'Q182832', // concert (event)
  'Q7777570', // theatrical production
  'Q132241', // festival
  'Q1656682', // event
  'Q11424', // film
  'Q7366', // song
  'Q215380', // band / musical group
  'Q4830453', // business enterprise (too broad noise when sole type — still deny if present with food?)
  'Q279010', // music festival
  'Q4751643', // food court
]);

export type WeHeavyCandidate = {
  wikidata_qid?: string;
  name_en?: string | null;
  name_zh?: string | null;
  country_qid?: string;
  type_qids?: string[];
  type_zh?: string | null;
  lat?: string | number | null;
  lon?: string | number | null;
  sitelinks?: string | number | null;
  unesco_id?: string | null;
  is_world_heritage?: string | number | boolean | null;
};

export type WeHeavyAttractionRow = NormalizedAttraction & { catalog_tier: 'heavy' };

export function resolveWeCountry(countryQid: string | null | undefined): WeCountryInfo | null {
  if (!countryQid) return null;
  const key = countryQid.trim().toUpperCase().replace(/^Q/, 'Q');
  const normalized = key.startsWith('Q') ? key : `Q${key}`;
  return WE_COUNTRIES[normalized] ?? WE_COUNTRIES[countryQid] ?? null;
}

export function entityMatchesInclude(typeQids: string[]): boolean {
  return typeQids.some((q) => INCLUDE_TYPES.has(q));
}

export function entityMatchesExclude(typeQids: string[]): boolean {
  return typeQids.some((q) => EXCLUDE_TYPES.has(q));
}

export function passesWeHeavyFilter(
  row: WeHeavyCandidate,
  minSitelinks = HEAVY_MIN_SITELINKS,
): boolean {
  const nameEn = String(row.name_en ?? '').trim();
  if (!nameEn) return false;
  const sl = Number(row.sitelinks);
  if (!Number.isFinite(sl) || sl < minSitelinks) return false;
  const types = (row.type_qids ?? []).map(String);
  if (entityMatchesExclude(types)) return false;
  if (!entityMatchesInclude(types)) return false;
  return true;
}

function deriveHeritage(row: WeHeavyCandidate): boolean {
  if (String(row.unesco_id ?? '').trim()) return true;
  const v = row.is_world_heritage;
  if (v === true || v === 1 || v === '1' || v === 'yes' || v === 'true') return true;
  return false;
}

export type WeHeavyCliArgs = {
  dryRun: boolean;
  countryZh: string | null;
  limit: number | null;
};

export function parseWeHeavyArgs(argv: string[]): WeHeavyCliArgs {
  let dryRun = false;
  let countryZh: string | null = null;
  let limit: number | null = null;
  for (const a of argv) {
    if (a === '--dry-run') dryRun = true;
    else if (a.startsWith('--country=')) countryZh = a.slice('--country='.length).trim() || null;
    else if (a.startsWith('--limit=')) {
      const n = Number(a.slice('--limit='.length));
      limit = Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    }
  }
  return { dryRun, countryZh, limit };
}

/**
 * One include-root per query — WDQS times out when VALUES lists many
 * P279* roots plus a NOT EXISTS exclude block in a single query.
 * Exclude filtering is applied in JS via EXCLUDE_TYPES on ?type.
 */
export function buildWeHeavyCountrySparql(
  countryQid: string,
  opts: { limit?: number; offset?: number; includeRoot?: string } = {},
): string {
  const limit = Math.max(1, opts.limit ?? 2000);
  const offset = Math.max(0, opts.offset ?? 0);
  const root = opts.includeRoot || [...INCLUDE_TYPES][0];
  return `
SELECT DISTINCT ?item ?en ?zh ?coords ?sitelinks ?unesco ?type WHERE {
  ?item wdt:P17 wd:${countryQid} .
  ?item wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= ${HEAVY_MIN_SITELINKS})
  ?item wdt:P31/wdt:P279* wd:${root} .
  ?item wdt:P31 ?type .
  OPTIONAL { ?item wdt:P625 ?coords . }
  OPTIONAL { ?item wdt:P757 ?unesco . }
  OPTIONAL {
    ?item rdfs:label ?en .
    FILTER(LANG(?en) = "en")
  }
  OPTIONAL {
    ?item rdfs:label ?zh .
    FILTER(LANG(?zh) = "zh")
  }
}
ORDER BY ?item
LIMIT ${limit}
OFFSET ${offset}
`.trim();
}

export function mapWeHeavyRow(
  row: WeHeavyCandidate,
  opts: { importedAt?: Date } = {},
): WeHeavyAttractionRow | null {
  try {
    if (!passesWeHeavyFilter(row)) return null;
    const qid = normalizeWikidataQid(row.wikidata_qid);
    if (!qid) return null;
    const country = resolveWeCountry(row.country_qid);
    if (!country) return null;

    const normalized = normalizeAttractionFields({
      wikidata_qid: qid,
      name_zh: row.name_zh ?? null,
      name_en: row.name_en,
      countries_zh: country.countries_zh,
      type_zh: row.type_zh ?? null,
      lat: row.lat ?? null,
      lon: row.lon ?? null,
      unesco_id: row.unesco_id ?? null,
      is_world_heritage: deriveHeritage(row) ? 'yes' : 'no',
      sitelinks: row.sitelinks,
      type_qids: row.type_qids,
    });
    if (!normalized) return null;

    const meta = JSON.parse(normalized.meta_json) as Record<string, unknown>;
    meta.source = 'wikidata_we_heavy';
    meta.import_filter = {
      name_en: true,
      sitelinks_gte: HEAVY_MIN_SITELINKS,
      countries: [...WE_COUNTRY_NAMES],
    };
    meta.imported_at = (opts.importedAt ?? new Date()).toISOString();
    if (row.sitelinks != null) meta.sitelinks = Number(row.sitelinks);
    if (row.type_qids) meta.type_qids = row.type_qids;

    return {
      ...normalized,
      country_primary_zh: country.country_primary_zh,
      catalog_tier: 'heavy',
      meta_json: JSON.stringify(meta),
    };
  } catch {
    return null;
  }
}
