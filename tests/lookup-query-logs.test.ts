import { describe, it, expect, vi, beforeEach } from 'vitest';

const { query } = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../src/db.js', () => ({
  pool: {
    query: (...args: unknown[]) => query(...args),
  },
}));

describe('buildLookupLogSummary', () => {
  it('computes rates to 3 decimals; zero total → 0 rates', async () => {
    const { buildLookupLogSummary } = await import('../src/services/lookupQueryLogs.js');
    expect(buildLookupLogSummary({ ok: 40, miss: 100, ambiguous: 13 })).toEqual({
      total: 153,
      ok: 40,
      miss: 100,
      ambiguous: 13,
      ok_rate: 0.261,
      miss_rate: 0.654,
      ambiguous_rate: 0.085,
    });
    expect(buildLookupLogSummary({ ok: 0, miss: 0, ambiguous: 0 })).toEqual({
      total: 0,
      ok: 0,
      miss: 0,
      ambiguous: 0,
      ok_rate: 0,
      miss_rate: 0,
      ambiguous_rate: 0,
    });
  });
});

describe('insertLookupQueryLog', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('inserts without country column value', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await insertLookupQueryLog({
      queried_at: new Date('2026-12-07T06:32:19.835Z'),
      name: 'The Eiffel Tower',
      name_norm: 'eiffel tower',
      name_zh: null,
      match_status: 'ok',
      result_count: 1,
      qids: ['Q243'],
      duration_ms: 233,
      error: null,
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(sql).toMatch(/INSERT INTO lookup_query_logs/i);
    expect(sql).not.toMatch(/\bcountry\b/i);
    expect(sql).toMatch(/name_zh/i);
    expect(params.name).toBe('The Eiffel Tower');
    expect(params.name_zh).toBeNull();
    expect(params.qids).toBe(JSON.stringify(['Q243']));
    expect(params.error).toBeNull();
  });

  it('persists trimmed name_zh and truncates to 512', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const long = '中'.repeat(600);
    await insertLookupQueryLog({
      queried_at: new Date('2026-12-07T06:32:19.835Z'),
      name: 'The Eiffel Tower',
      name_norm: 'eiffel tower',
      name_zh: `  ${long}  `,
      match_status: 'ok',
      result_count: 1,
      qids: ['Q243'],
      duration_ms: 233,
      error: null,
    });
    const [, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(params.name_zh).toBe('中'.repeat(512));
  });

  it('stores blank name_zh as null', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await insertLookupQueryLog({
      queried_at: new Date('2026-12-07T06:32:19.835Z'),
      name: 'x',
      name_norm: 'x',
      name_zh: '   ',
      match_status: 'miss',
      result_count: 0,
      qids: [],
      duration_ms: 1,
      error: null,
    });
    const [, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(params.name_zh).toBeNull();
  });

  it('swallows DB errors (best-effort)', async () => {
    query.mockRejectedValueOnce(new Error('db down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(
      insertLookupQueryLog({
        queried_at: new Date('2026-12-07T06:00:00.000Z'),
        name: 'x',
        name_norm: 'x',
        match_status: 'miss',
        result_count: 0,
        qids: [],
        duration_ms: 1,
        error: null,
      }),
    ).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe('lookupByName persists to DB', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('inserts a miss row after empty search', async () => {
    query
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { lookupByName } = await import('../src/services/lookup.js');
    const out = await lookupByName('Unknown Place XYZ');
    expect(out.match_status).toBe('miss');
    expect(query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO lookup_query_logs'))).toBe(
      true,
    );
  });

  it('still returns result when insert fails', async () => {
    query
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockRejectedValueOnce(new Error('insert boom'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { lookupByName } = await import('../src/services/lookup.js');
    const out = await lookupByName('Unknown Place XYZ');
    expect(out.match_status).toBe('miss');
    errSpy.mockRestore();
  });

  it('does not insert for blank name', async () => {
    const { lookupByName } = await import('../src/services/lookup.js');
    await lookupByName('   ');
    expect(query).not.toHaveBeenCalled();
  });

  it('passes name_zh into INSERT params', async () => {
    query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { lookupByName } = await import('../src/services/lookup.js');
    await lookupByName('Unknown Place XYZ', { name_zh: '未知景点' });
    const insertCall = query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lookup_query_logs'),
    ) as [string, Record<string, unknown>];
    expect(insertCall[1].name_zh).toBe('未知景点');
  });

  it('does not insert for blank name even with name_zh', async () => {
    const { lookupByName } = await import('../src/services/lookup.js');
    await lookupByName('   ', { name_zh: '中文' });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('listLookupQueryLogs', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('returns summary + page items; clamps pageSize', async () => {
    query
      .mockResolvedValueOnce([
        [
          { match_status: 'ok', cnt: 2 },
          { match_status: 'miss', cnt: 1 },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 2,
            queried_at: new Date('2026-12-07T07:00:00.000Z'),
            name: 'B',
            name_norm: 'b',
            name_zh: '埃菲尔铁塔',
            match_status: 'ok',
            result_count: 1,
            qids: ['Q2'],
            duration_ms: 10,
            error: null,
            country: null,
            resolved_at: null,
            resolved_qid: null,
          },
        ],
      ]);
    const { listLookupQueryLogs } = await import('../src/services/lookupQueryLogs.js');
    const out = await listLookupQueryLogs({ page: 1, pageSize: 999 });
    expect(out.pageSize).toBe(200);
    expect(out.page).toBe(1);
    expect(out.total).toBe(3);
    expect(out.summary.ok).toBe(2);
    expect(out.summary.miss).toBe(1);
    expect(out.summary.ok_rate).toBe(0.667);
    expect(out.items).toHaveLength(1);
    expect(out.items[0].queried_at).toBe('2026-12-07T07:00:00.000Z');
    expect(out.items[0].name_zh).toBe('埃菲尔铁塔');
    expect(out.items[0].qids).toEqual(['Q2']);
    expect(out.items[0].resolved_at).toBeNull();
    expect(out.items[0].resolved_qid).toBeNull();
    const [listSql] = query.mock.calls[1] as [string, Record<string, unknown>];
    expect(listSql).toMatch(/name_zh/i);
    expect(listSql).toMatch(/resolved_at/i);
    expect(listSql).toMatch(/resolved_qid/i);
    const [, listParams] = query.mock.calls[1] as [string, Record<string, unknown>];
    expect(listParams.limit).toBe(200);
    expect(listParams.offset).toBe(0);
  });

  it('falls back to defaults for non-finite pagination values', async () => {
    query
      .mockResolvedValueOnce([[{ match_status: 'ok', cnt: 1 }]])
      .mockResolvedValueOnce([[]]);
    const { listLookupQueryLogs } = await import('../src/services/lookupQueryLogs.js');
    const out = await listLookupQueryLogs({ page: Number.POSITIVE_INFINITY, pageSize: Number.NaN });
    expect(out.page).toBe(1);
    expect(out.pageSize).toBe(50);
    const [, listParams] = query.mock.calls[1] as [string, Record<string, unknown>];
    expect(listParams.limit).toBe(50);
    expect(listParams.offset).toBe(0);
  });
});

describe('resolveLookupQueryLog', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('resolves a miss row', async () => {
    query
      .mockResolvedValueOnce([
        [{ id: 7, match_status: 'miss', resolved_at: null, resolved_qid: null }],
      ])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const out = await resolveLookupQueryLog(7, 'QL_abc');
    expect(out.ok).toBe(true);
    expect(out.id).toBe(7);
    expect(out.resolved_qid).toBe('QL_abc');
    expect(out.resolved_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const [updateSql, updateParams] = query.mock.calls[1] as [string, Record<string, unknown>];
    expect(updateSql).toMatch(/UPDATE lookup_query_logs/i);
    expect(updateSql).toMatch(/resolved_at IS NULL/i);
    expect(updateParams.resolved_qid).toBe('QL_abc');
    expect(updateParams.id).toBe(7);
  });

  it('is idempotent when already resolved', async () => {
    const when = new Date('2026-12-12T01:00:00.000Z');
    query.mockResolvedValueOnce([
      [{ id: 7, match_status: 'miss', resolved_at: when, resolved_qid: 'QL_old' }],
    ]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const out = await resolveLookupQueryLog(7, 'QL_new');
    expect(out).toEqual({
      ok: true,
      id: 7,
      resolved_at: '2026-12-12T01:00:00.000Z',
      resolved_qid: 'QL_old',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('re-reads winner values when UPDATE loses race (affectedRows 0)', async () => {
    const winnerWhen = new Date('2026-12-12T02:30:00.000Z');
    query
      .mockResolvedValueOnce([
        [{ id: 7, match_status: 'miss', resolved_at: null, resolved_qid: null }],
      ])
      .mockResolvedValueOnce([{ affectedRows: 0 }])
      .mockResolvedValueOnce([
        [{ id: 7, match_status: 'miss', resolved_at: winnerWhen, resolved_qid: 'QL_winner' }],
      ]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const out = await resolveLookupQueryLog(7, 'QL_loser');
    expect(out).toEqual({
      ok: true,
      id: 7,
      resolved_at: '2026-12-12T02:30:00.000Z',
      resolved_qid: 'QL_winner',
    });
    expect(query).toHaveBeenCalledTimes(3);
    const [rereadSql] = query.mock.calls[2] as [string, Record<string, unknown>];
    expect(rereadSql).toMatch(/SELECT id, match_status, resolved_at, resolved_qid/i);
  });

  it('rejects non-miss', async () => {
    query.mockResolvedValueOnce([
      [{ id: 7, match_status: 'ok', resolved_at: null, resolved_qid: null }],
    ]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const { AppError } = await import('../src/errors.js');
    await expect(resolveLookupQueryLog(7, 'QL_x')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('throws NOT_FOUND when missing', async () => {
    query.mockResolvedValueOnce([[]]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(resolveLookupQueryLog(99, 'QL_x')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('rejects blank wikidata_qid', async () => {
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(resolveLookupQueryLog(7, '  ')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION',
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('deleteLookupQueryLog', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('deletes by id', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { deleteLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await deleteLookupQueryLog(42);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(sql).toMatch(/DELETE FROM lookup_query_logs/i);
    expect(params.id).toBe(42);
  });

  it('throws NOT_FOUND when no row deleted', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 0 }]);
    const { deleteLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(deleteLookupQueryLog(99)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('throws VALIDATION for invalid id', async () => {
    const { deleteLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(deleteLookupQueryLog(0)).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION',
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('parseLookupLogJsonlLine', () => {
  it('maps a valid line; country always null via null error and mapped fields', async () => {
    const { parseLookupLogJsonlLine } = await import('../src/services/lookupQueryLogs.js');
    const row = parseLookupLogJsonlLine(
      JSON.stringify({
        ts: '2026-12-07T06:32:19.835Z',
        name: 'The Eiffel Tower',
        name_norm: 'eiffel tower',
        match_status: 'ok',
        result_count: 1,
        qids: ['Q243'],
        duration_ms: 233,
      }),
    );
    expect(row).toMatchObject({
      name: 'The Eiffel Tower',
      name_norm: 'eiffel tower',
      name_zh: null,
      match_status: 'ok',
      result_count: 1,
      qids: ['Q243'],
      duration_ms: 233,
      error: null,
    });
    expect(row?.name_zh).toBeNull();
    expect(row?.queried_at.toISOString()).toBe('2026-12-07T06:32:19.835Z');
  });

  it('returns null for malformed / incomplete lines', async () => {
    const { parseLookupLogJsonlLine } = await import('../src/services/lookupQueryLogs.js');
    expect(parseLookupLogJsonlLine('{')).toBeNull();
    expect(parseLookupLogJsonlLine(JSON.stringify({ name: 'x' }))).toBeNull();
    expect(
      parseLookupLogJsonlLine(
        JSON.stringify({
          ts: '2026-12-07T06:32:19.835Z',
          name: 'The Eiffel Tower',
          name_norm: 'eiffel tower',
          match_status: 'ok',
          result_count: 1,
          duration_ms: 233,
        }),
      ),
    ).toBeNull();
  });
});
