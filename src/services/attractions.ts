import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { AppError } from '../errors.js';

export type AttractionFilter = 'all' | 'pending' | 'confirmed' | 'none';

type AttractionListQueryParams = {
  limit: number;
  offset: number;
  qLike?: string;
};

function buildListParts(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, input.page || 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize || 50));
  const filter = input.filter || 'all';
  const q = (input.q || '').trim();

  const where: string[] = [];
  const params: AttractionListQueryParams = {
    limit: pageSize,
    offset: (page - 1) * pageSize,
  };
  const countParams: { qLike?: string } = {};

  if (q) {
    where.push('(a.name_zh LIKE :qLike OR a.name_en LIKE :qLike)');
    params.qLike = `%${q}%`;
    countParams.qLike = `%${q}%`;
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

  return { page, pageSize, params, countParams, selectBody };
}

export function buildAttractionListQuery(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
}) {
  const { page, pageSize, params, selectBody } = buildListParts(input);

  const sql = `
    SELECT a.wikidata_qid, a.name_zh, a.name_en, a.countries_zh, a.type_zh,
           a.tour_score, a.lat, a.lon, a.is_world_heritage, a.unesco_id,
           COALESCE(SUM(i.status = 'confirmed'), 0) AS confirmed_count,
           COALESCE(SUM(i.status = 'pending'), 0) AS pending_count
    ${selectBody}
    ORDER BY a.tour_score DESC, a.wikidata_qid ASC
    LIMIT :limit OFFSET :offset
  `;

  return { sql, params, page, pageSize };
}

export function buildAttractionCountQuery(input: {
  q?: string;
  filter?: AttractionFilter;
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

  return { attraction: attrRows[0], images };
}
