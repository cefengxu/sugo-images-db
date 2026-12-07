import { pool } from '../db.js';
import type { MatchStatus } from './nameSearch.js';

export type LookupQueryLogInput = {
  queried_at: Date;
  name: string;
  name_norm: string;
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
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
  country: string | null;
};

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

export async function insertLookupQueryLog(entry: LookupQueryLogInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO lookup_query_logs
        (queried_at, name, name_norm, match_status, result_count, qids, duration_ms, error)
       VALUES
        (:queried_at, :name, :name_norm, :match_status, :result_count, CAST(:qids AS JSON), :duration_ms, :error)`,
      {
        queried_at: entry.queried_at,
        name: entry.name,
        name_norm: entry.name_norm,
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
