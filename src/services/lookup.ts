import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import {
  buildNameMatchParts,
  classifyMatchStatus,
  LOOKUP_RESULT_CAP,
  type MatchStatus,
} from './nameSearch.js';
import { insertLookupQueryLog } from './lookupQueryLogs.js';

export type LookupAttraction = {
  wikidata_qid: string;
  name_zh: string | null;
  name_en: string | null;
};

export type LookupResponse = {
  results: LookupAttraction[];
  match_status: MatchStatus;
};

export function buildLookupResponse(
  cappedRows: LookupAttraction[],
  preCapCount: number,
): LookupResponse {
  return {
    results: cappedRows.map((r) => ({
      wikidata_qid: r.wikidata_qid,
      name_zh: r.name_zh,
      name_en: r.name_en,
    })),
    match_status: classifyMatchStatus(preCapCount),
  };
}

export async function lookupByName(
  name: string,
  opts?: { name_zh?: string | null },
): Promise<LookupResponse> {
  const started = Date.now();
  const parts = buildNameMatchParts(name);

  // Blank query: no DB work, no logging
  if (!parts.q) {
    return { results: [], match_status: 'miss' };
  }

  let response: LookupResponse = { results: [], match_status: 'miss' };
  let result_count = 0;
  let qids: string[] = [];
  let match_status: MatchStatus = 'miss';

  const paramsWithLimit = { ...parts.params, limit: LOOKUP_RESULT_CAP };

  try {
    // Pre-cap total row count for match_status classification
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM attractions a WHERE ${parts.whereSql}`,
      parts.params,
    );
    result_count = Number(countRows[0]?.total) || 0;

    if (result_count > 0) {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT a.wikidata_qid, a.name_zh, a.name_en
         FROM attractions a
         WHERE ${parts.whereSql}
         ${parts.orderBySql}
         LIMIT :limit`,
        paramsWithLimit,
      );

      const capped: LookupAttraction[] = (rows as RowDataPacket[]).map((r) => ({
        wikidata_qid: String((r as any).wikidata_qid),
        name_zh: (r as any).name_zh ?? null,
        name_en: (r as any).name_en ?? null,
      }));

      response = buildLookupResponse(capped, result_count);
      match_status = response.match_status;
      qids = response.results.map((r) => r.wikidata_qid);
    } else {
      // still log miss with 0 results
      match_status = classifyMatchStatus(result_count);
    }

    await insertLookupQueryLog({
      queried_at: new Date(),
      name: parts.q,
      name_norm: parts.qNorm,
      name_zh: opts?.name_zh,
      match_status,
      result_count,
      qids,
      duration_ms: Date.now() - started,
      error: null,
    });

    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await insertLookupQueryLog({
      queried_at: new Date(),
      name: parts.q,
      name_norm: parts.qNorm,
      name_zh: opts?.name_zh,
      match_status: 'miss',
      result_count: 0,
      qids: [],
      duration_ms: Date.now() - started,
      error: message.slice(0, 500),
    });
    throw err;
  }
}

