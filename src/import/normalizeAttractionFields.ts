import { randomUUID } from 'node:crypto';
import { primaryCountry } from '../geo/regions.js';
import { AppError } from '../errors.js';

export const ATTRACTION_CORE_KEYS = new Set([
  'wikidata_qid',
  'name_zh',
  'name_en',
  'countries_zh',
  'country_primary_zh',
  'type_zh',
  'type_group',
  'lat',
  'lon',
  'is_world_heritage',
  'unesco_id',
  'tour_score',
]);

export type NormalizedAttraction = {
  wikidata_qid: string;
  name_zh: string | null;
  name_en: string | null;
  countries_zh: string | null;
  country_primary_zh: string | null;
  type_zh: string | null;
  type_group: string | null;
  lat: number | null;
  lon: number | null;
  is_world_heritage: number;
  unesco_id: string | null;
  tour_score: number | null;
  meta_json: string;
};

function nullableString(v: unknown): string | null {
  if (v == null || v === '') return null;
  return String(v);
}

function nullableNumber(v: unknown, field: string): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) {
    throw new AppError(400, 'VALIDATION', `invalid ${field}`);
  }
  return n;
}

function parseHeritage(v: unknown): number {
  const heritage = String(v ?? '').toLowerCase();
  return heritage === 'yes' || heritage === '1' || heritage === 'true' ? 1 : 0;
}

export function normalizeWikidataQid(raw: unknown): string | null {
  const qid = String(raw ?? '').trim();
  if (!qid) return null;
  if (!/^Q\d+$/i.test(qid)) {
    throw new AppError(400, 'VALIDATION', 'wikidata_qid must look like Q12345');
  }
  return `Q${qid.slice(1)}`;
}

/** Accept explicit local ids: QL_ + 1..29 hex (≤ VARCHAR(32)). */
export function normalizeLocalAttractionQid(raw: unknown): string | null {
  const qid = String(raw ?? '').trim();
  if (!qid) return null;
  if (!/^QL_[a-f0-9]{1,29}$/i.test(qid)) {
    throw new AppError(400, 'VALIDATION', 'local wikidata_qid must look like QL_<hex>');
  }
  return `QL_${qid.slice(3).toLowerCase()}`;
}

export function generateLocalAttractionId(): string {
  // VARCHAR(32): "QL_" (3) + 29 hex from UUID without dashes.
  return `QL_${randomUUID().replace(/-/g, '').slice(0, 29)}`;
}

/**
 * Normalize attraction core fields for import or manual create.
 * When `forManualCreate` is true: enforces name + countries_zh,
 * fills meta source=manual; empty qid → QL_ local id.
 */
export function normalizeAttractionFields(
  row: Record<string, unknown>,
  opts: { forManualCreate?: boolean } = {},
): NormalizedAttraction | null {
  const forManual = Boolean(opts.forManualCreate);

  let qid: string;
  let localId = false;
  if (forManual) {
    const rawQid = String(row.wikidata_qid ?? '').trim();
    if (!rawQid) {
      qid = generateLocalAttractionId();
      localId = true;
    } else if (/^QL_/i.test(rawQid)) {
      qid = normalizeLocalAttractionQid(rawQid)!;
      localId = true;
    } else {
      qid = normalizeWikidataQid(rawQid)!;
    }
  } else {
    qid = String(row.wikidata_qid || '').trim();
    if (!qid) return null;
  }

  const name_zh = nullableString(row.name_zh);
  const name_en = nullableString(row.name_en);
  const countries_zh = nullableString(row.countries_zh);

  if (forManual) {
    if (!name_zh && !name_en) {
      throw new AppError(400, 'VALIDATION', 'name_zh or name_en required');
    }
    if (!countries_zh) {
      throw new AppError(400, 'VALIDATION', 'countries_zh required');
    }
  }

  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!ATTRACTION_CORE_KEYS.has(k)) meta[k] = v;
  }
  if (forManual) {
    meta.source = 'manual';
    meta.created_via = 'admin';
    if (localId) meta.local_id = true;
  }

  return {
    wikidata_qid: qid,
    name_zh,
    name_en,
    countries_zh,
    country_primary_zh: primaryCountry(countries_zh),
    type_zh: nullableString(row.type_zh),
    type_group: nullableString(row.type_group),
    lat: nullableNumber(row.lat, 'lat'),
    lon: nullableNumber(row.lon, 'lon'),
    is_world_heritage: parseHeritage(row.is_world_heritage),
    unesco_id: nullableString(row.unesco_id),
    tour_score: nullableNumber(row.tour_score, 'tour_score'),
    meta_json: JSON.stringify(meta),
  };
}
