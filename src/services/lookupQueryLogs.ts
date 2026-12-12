import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { AppError } from '../errors.js';
import type { MatchStatus } from './nameSearch.js';

export type LookupQueryLogInput = {
  queried_at: Date;
  name: string;
  name_norm: string;
  name_zh?: string | null;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
};

export type LookupLogSummary = {
  total: number;
  ok: number;
  miss: number;
  ambiguous: number;
  ok_rate: number;
  miss_rate: number;
  ambiguous_rate: number;
};

export type LookupQueryLogRow = {
  id: number;
  queried_at: string;
  name: string;
  name_norm: string;
  name_zh: string | null;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
  country: string | null;
  resolved_at: string | null;
  resolved_qid: string | null;
};

export type LookupQueryLogListResult = {
  summary: LookupLogSummary;
  page: number;
  pageSize: number;
  total: number;
  items: LookupQueryLogRow[];
};

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function buildLookupLogSummary(counts: {
  ok: number;
  miss: number;
  ambiguous: number;
}): LookupLogSummary {
  const ok = counts.ok || 0;
  const miss = counts.miss || 0;
  const ambiguous = counts.ambiguous || 0;
  const total = ok + miss + ambiguous;
  if (total === 0) {
    return { total: 0, ok: 0, miss: 0, ambiguous: 0, ok_rate: 0, miss_rate: 0, ambiguous_rate: 0 };
  }
  return {
    total,
    ok,
    miss,
    ambiguous,
    ok_rate: round3(ok / total),
    miss_rate: round3(miss / total),
    ambiguous_rate: round3(ambiguous / total),
  };
}

function parseQids(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Trim; empty → null; truncate to 512. */
export function normalizeLookupNameZh(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const t = String(raw).trim();
  if (!t) return null;
  return t.length > 512 ? t.slice(0, 512) : t;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const s = String(value ?? '');
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

function buildCountsFromStatusRows(rows: RowDataPacket[]): {
  ok: number;
  miss: number;
  ambiguous: number;
} {
  const counts = { ok: 0, miss: 0, ambiguous: 0 };
  for (const row of rows) {
    const status = String((row as any).match_status) as MatchStatus;
    const count = Number((row as any).cnt) || 0;
    if (status === 'ok' || status === 'miss' || status === 'ambiguous') {
      counts[status] = count;
    }
  }
  return counts;
}

export async function insertLookupQueryLog(entry: LookupQueryLogInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO lookup_query_logs
        (queried_at, name, name_norm, name_zh, match_status, result_count, qids, duration_ms, error)
       VALUES
        (:queried_at, :name, :name_norm, :name_zh, :match_status, :result_count, CAST(:qids AS JSON), :duration_ms, :error)`,
      {
        queried_at: entry.queried_at,
        name: entry.name,
        name_norm: entry.name_norm,
        name_zh: normalizeLookupNameZh(entry.name_zh),
        match_status: entry.match_status,
        result_count: entry.result_count,
        qids: JSON.stringify(entry.qids),
        duration_ms: entry.duration_ms,
        error: entry.error,
      },
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[lookup-query-logs] insert failed', err);
  }
}

export function parseLookupLogJsonlLine(line: string): LookupQueryLogInput | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  const name = typeof obj.name === 'string' ? obj.name : null;
  const name_norm = typeof obj.name_norm === 'string' ? obj.name_norm : null;
  const match_status = obj.match_status;
  if (!name || !name_norm) return null;
  if (match_status !== 'ok' && match_status !== 'miss' && match_status !== 'ambiguous') return null;
  const ts = typeof obj.ts === 'string' ? new Date(obj.ts) : null;
  if (!ts || Number.isNaN(ts.getTime())) return null;
  const result_count = Number(obj.result_count);
  const duration_ms = Number(obj.duration_ms);
  if (!Number.isFinite(result_count) || !Number.isFinite(duration_ms)) return null;
  if (!Array.isArray(obj.qids)) return null;
  const qids = obj.qids.map(String);
  const error = obj.error == null || obj.error === '' ? null : String(obj.error).slice(0, 500);
  return {
    queried_at: ts,
    name,
    name_norm,
    name_zh: null,
    match_status,
    result_count,
    qids,
    duration_ms,
    error,
  };
}

export async function listLookupQueryLogs(opts?: {
  page?: number;
  pageSize?: number;
}): Promise<LookupQueryLogListResult> {
  const rawPage = Number(opts?.page);
  const rawSize = Number(opts?.pageSize);
  const page = Math.max(1, Number.isFinite(rawPage) ? Math.floor(rawPage) : 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.isFinite(rawSize) ? Math.floor(rawSize) : DEFAULT_PAGE_SIZE),
  );
  const offset = (page - 1) * pageSize;

  const [statusRows] = await pool.query<RowDataPacket[]>(
    `SELECT match_status, COUNT(*) AS cnt
     FROM lookup_query_logs
     GROUP BY match_status`,
  );
  const summary = buildLookupLogSummary(buildCountsFromStatusRows(statusRows));

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, queried_at, name, name_norm, name_zh, match_status, result_count, qids,
            duration_ms, error, country, resolved_at, resolved_qid
     FROM lookup_query_logs
     ORDER BY queried_at DESC, id DESC
     LIMIT :limit OFFSET :offset`,
    { limit: pageSize, offset },
  );

  const items: LookupQueryLogRow[] = (rows as RowDataPacket[]).map((row) => ({
    id: Number((row as any).id),
    queried_at: toIso((row as any).queried_at),
    name: String((row as any).name),
    name_norm: String((row as any).name_norm),
    name_zh: (row as any).name_zh == null ? null : String((row as any).name_zh),
    match_status: (row as any).match_status as MatchStatus,
    result_count: Number((row as any).result_count) || 0,
    qids: parseQids((row as any).qids),
    duration_ms: Number((row as any).duration_ms) || 0,
    error: (row as any).error == null ? null : String((row as any).error),
    country: (row as any).country == null ? null : String((row as any).country),
    resolved_at: (row as any).resolved_at == null ? null : toIso((row as any).resolved_at),
    resolved_qid: (row as any).resolved_qid == null ? null : String((row as any).resolved_qid),
  }));

  return { summary, page, pageSize, total: summary.total, items };
}

export async function resolveLookupQueryLog(
  id: number,
  wikidata_qid: string,
): Promise<{ ok: true; id: number; resolved_at: string; resolved_qid: string }> {
  if (!Number.isFinite(id) || id <= 0) {
    throw new AppError(400, 'VALIDATION', 'invalid id');
  }
  const qid = String(wikidata_qid ?? '').trim();
  if (!qid) {
    throw new AppError(400, 'VALIDATION', 'wikidata_qid required');
  }
  if (qid.length > 32) {
    throw new AppError(400, 'VALIDATION', 'wikidata_qid too long');
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, match_status, resolved_at, resolved_qid
     FROM lookup_query_logs WHERE id = :id`,
    { id },
  );
  const row = rows[0] as RowDataPacket | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'lookup log not found');
  }
  if (String((row as any).match_status) !== 'miss') {
    throw new AppError(400, 'VALIDATION', 'only miss logs can be resolved');
  }
  if ((row as any).resolved_at != null) {
    return {
      ok: true,
      id,
      resolved_at: toIso((row as any).resolved_at),
      resolved_qid: String((row as any).resolved_qid ?? ''),
    };
  }

  const resolved_at = new Date();
  const [updateResult] = await pool.query<ResultSetHeader>(
    `UPDATE lookup_query_logs
     SET resolved_at = :resolved_at, resolved_qid = :resolved_qid
     WHERE id = :id AND resolved_at IS NULL`,
    { id, resolved_at, resolved_qid: qid },
  );

  if (!updateResult.affectedRows) {
    // Lost race: another writer resolved first — return stored idempotent values.
    const [again] = await pool.query<RowDataPacket[]>(
      `SELECT id, match_status, resolved_at, resolved_qid
       FROM lookup_query_logs WHERE id = :id`,
      { id },
    );
    const stored = again[0] as RowDataPacket | undefined;
    if (!stored || (stored as any).resolved_at == null) {
      throw new AppError(404, 'NOT_FOUND', 'lookup log not found');
    }
    return {
      ok: true,
      id,
      resolved_at: toIso((stored as any).resolved_at),
      resolved_qid: String((stored as any).resolved_qid ?? ''),
    };
  }

  return {
    ok: true,
    id,
    resolved_at: resolved_at.toISOString(),
    resolved_qid: qid,
  };
}

export async function deleteLookupQueryLog(id: number): Promise<void> {
  if (!Number.isFinite(id) || id <= 0) {
    throw new AppError(400, 'VALIDATION', 'invalid id');
  }
  const [result] = await pool.query<ResultSetHeader>(
    `DELETE FROM lookup_query_logs WHERE id = :id`,
    { id },
  );
  if (!result.affectedRows) {
    throw new AppError(404, 'NOT_FOUND', 'lookup log not found');
  }
}
