import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { AppError } from '../errors.js';
import { buildNameMatchParts } from './nameSearch.js';
import {
  allMappedCountries,
  countriesInContinent,
  isKnownContinent,
} from '../geo/regions.js';
import { attachImageUrls } from '../oss/urls.js';
import { normalizeAttractionFields } from '../import/normalizeAttractionFields.js';
import { prepareDisplayAliases } from './displayAliases.js';

export type AttractionFilter = 'all' | 'pending' | 'confirmed' | 'none';

export type CatalogTier = 'light' | 'medium' | 'heavy';

type NamedParams = Record<string, string | number | null>;

function bindInList(prefix: string, values: string[], params: NamedParams): string {
  return values
    .map((value, i) => {
      const key = `${prefix}${i}`;
      params[key] = value;
      return `:${key}`;
    })
    .join(', ');
}

function applyGeoWhere(
  where: string[],
  params: NamedParams,
  countParams: NamedParams,
  input: { continent?: string; country?: string },
) {
  const country = (input.country || '').trim();
  const continent = (input.continent || '').trim();

  if (country) {
    where.push('a.country_primary_zh = :country');
    params.country = country;
    countParams.country = country;
    return;
  }

  if (!continent) return;
  if (!isKnownContinent(continent)) {
    throw new AppError(400, 'VALIDATION', 'invalid continent');
  }

  if (continent === '其他') {
    const mapped = allMappedCountries();
    if (!mapped.length) {
      where.push('(a.country_primary_zh IS NULL OR a.country_primary_zh = \'\')');
      return;
    }
    const placeholders = bindInList('mapped', mapped, params);
    bindInList('mapped', mapped, countParams);
    const clause = `(a.country_primary_zh IS NULL OR a.country_primary_zh NOT IN (${placeholders}))`;
    where.push(clause);
    return;
  }

  const countries = countriesInContinent(continent);
  if (!countries.length) {
    where.push('1 = 0');
    return;
  }
  const placeholders = bindInList('geo', countries, params);
  bindInList('geo', countries, countParams);
  where.push(`a.country_primary_zh IN (${placeholders})`);
}

function buildListParts(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
  continent?: string;
  country?: string;
  tier?: CatalogTier;
}) {
  const page = Math.max(1, input.page || 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize || 50));
  const filter = input.filter || 'all';
  const nameMatch = buildNameMatchParts(input.q || '');
  const q = nameMatch.q;
  const qNorm = nameMatch.qNorm;

  const where: string[] = [];
  const params: NamedParams = {
    limit: pageSize,
    offset: (page - 1) * pageSize,
  };
  const countParams: NamedParams = {};

  if (nameMatch.whereSql) {
    where.push(nameMatch.whereSql);
    Object.assign(params, nameMatch.params);
    Object.assign(countParams, nameMatch.params);
  }

  applyGeoWhere(where, params, countParams, input);

  if (input.tier) {
    where.push('a.catalog_tier = :tier');
    params.tier = input.tier;
    countParams.tier = input.tier;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  let having = '';
  if (filter === 'pending') having = 'HAVING pending_count > 0';
  if (filter === 'confirmed') having = 'HAVING confirmed_count > 0';
  if (filter === 'none') having = 'HAVING confirmed_count = 0 AND pending_count = 0';

  const selectBody = `
    FROM attractions a
    LEFT JOIN attraction_images i ON i.wikidata_qid = a.wikidata_qid
    ${whereSql}
    GROUP BY a.wikidata_qid
    ${having}
  `;

  return { page, pageSize, params, countParams, selectBody, q, qNorm, orderBySql: nameMatch.orderBySql };
}

export function buildAttractionListQuery(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
  continent?: string;
  country?: string;
  tier?: CatalogTier;
}) {
  const { page, pageSize, params, selectBody, orderBySql } = buildListParts(input);

  const sql = `
    SELECT a.wikidata_qid, a.name_zh, a.name_en, a.countries_zh, a.type_zh,
           a.tour_score, a.catalog_tier, a.lat, a.lon, a.is_world_heritage, a.unesco_id,
           COALESCE(SUM(i.status = 'confirmed'), 0) AS confirmed_count,
           COALESCE(SUM(i.status = 'pending'), 0) AS pending_count
    ${selectBody}
    ${orderBySql}
    LIMIT :limit OFFSET :offset
  `;

  return { sql, params, page, pageSize };
}

export function buildAttractionCountQuery(input: {
  q?: string;
  filter?: AttractionFilter;
  continent?: string;
  country?: string;
  tier?: CatalogTier;
}) {
  const { countParams, selectBody } = buildListParts({
    ...input,
    page: 1,
    pageSize: 50,
  });

  const sql = `
    SELECT COUNT(*) AS total FROM (
      SELECT a.wikidata_qid,
             COALESCE(SUM(i.status = 'confirmed'), 0) AS confirmed_count,
             COALESCE(SUM(i.status = 'pending'), 0) AS pending_count
      ${selectBody}
    ) filtered
  `;

  return { sql, params: countParams };
}

export async function getGlobalAttractionStats() {
  const [totalRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS attractions FROM attractions`,
  );
  const [annotatedRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(DISTINCT wikidata_qid) AS annotated
     FROM attraction_images
     WHERE status = 'confirmed'`,
  );
  return {
    attractions: Number(totalRows[0]?.attractions) || 0,
    annotated: Number(annotatedRows[0]?.annotated) || 0,
  };
}

export async function listAttractions(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
  continent?: string;
  country?: string;
  tier?: CatalogTier;
}) {
  const { sql, params, page, pageSize } = buildAttractionListQuery(input);
  const countQ = buildAttractionCountQuery(input);

  const [[rows], [countRows], stats] = await Promise.all([
    pool.query<RowDataPacket[]>(sql, params),
    pool.query<RowDataPacket[]>(countQ.sql, countQ.params),
    getGlobalAttractionStats(),
  ]);

  const total = Number(countRows[0]?.total) || 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  return {
    page,
    pageSize,
    total,
    totalPages,
    stats,
    items: rows,
  };
}

export async function getAttraction(qid: string, includeRejected = false) {
  const [attrRows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM attractions WHERE wikidata_qid = :qid`,
    { qid },
  );
  if (!attrRows[0]) throw new AppError(404, 'NOT_FOUND', 'attraction not found');

  const statusClause = includeRejected
    ? `status IN ('pending','confirmed','rejected')`
    : `status IN ('pending','confirmed')`;

  const [images] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM attraction_images WHERE wikidata_qid = :qid AND ${statusClause}
     ORDER BY FIELD(status,'pending','confirmed','rejected'), id DESC`,
    { qid },
  );

  const [aliasRows] = await pool.query<RowDataPacket[]>(
    `SELECT alias, lang, source FROM attraction_aliases
     WHERE wikidata_qid = :qid
     ORDER BY id ASC`,
    { qid },
  );

  const attraction = attrRows[0];
  return {
    attraction,
    images: images.map((img) => attachImageUrls(img as { file_path: string } & typeof img)),
    aliases: prepareDisplayAliases(
      aliasRows as Array<{ alias: string; lang: string | null; source: string }>,
      { name_zh: attraction.name_zh, name_en: attraction.name_en },
    ),
  };
}

export async function createAttraction(body: Record<string, unknown>) {
  const normalized = normalizeAttractionFields(body, { forManualCreate: true });
  if (!normalized) {
    throw new AppError(400, 'VALIDATION', 'invalid attraction payload');
  }

  const [existing] = await pool.query<RowDataPacket[]>(
    `SELECT wikidata_qid FROM attractions WHERE wikidata_qid = :qid`,
    { qid: normalized.wikidata_qid },
  );
  if (existing[0]) {
    throw new AppError(409, 'CONFLICT', 'attraction already exists');
  }

  try {
    await pool.query<ResultSetHeader>(
      `INSERT INTO attractions (
         wikidata_qid, name_zh, name_en, countries_zh, country_primary_zh, type_zh, type_group,
         lat, lon, is_world_heritage, unesco_id, tour_score, catalog_tier, meta_json
       ) VALUES (
         :wikidata_qid, :name_zh, :name_en, :countries_zh, :country_primary_zh, :type_zh, :type_group,
         :lat, :lon, :is_world_heritage, :unesco_id, :tour_score, :catalog_tier, CAST(:meta_json AS JSON)
       )`,
      { ...normalized, catalog_tier: 'light' },
    );
  } catch (err: any) {
    if (err?.code === 'ER_DUP_ENTRY') {
      throw new AppError(409, 'CONFLICT', 'attraction already exists');
    }
    throw err;
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM attractions WHERE wikidata_qid = :qid`,
    { qid: normalized.wikidata_qid },
  );
  return rows[0];
}
