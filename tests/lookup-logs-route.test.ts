import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

const listLookupQueryLogs = vi.fn();
const deleteLookupQueryLog = vi.fn();
const resolveLookupQueryLog = vi.fn();

vi.mock('../src/services/lookupQueryLogs.js', () => ({
  listLookupQueryLogs: (...a: unknown[]) => listLookupQueryLogs(...a),
  deleteLookupQueryLog: (...a: unknown[]) => deleteLookupQueryLog(...a),
  resolveLookupQueryLog: (...a: unknown[]) => resolveLookupQueryLog(...a),
}));

vi.mock('../src/middleware/auth.js', () => ({
  optionalAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

describe('GET /api/lookup-logs', () => {
  beforeEach(() => {
    listLookupQueryLogs.mockReset();
    deleteLookupQueryLog.mockReset();
    resolveLookupQueryLog.mockReset();
    vi.resetModules();
  });

  it('returns payload from service', async () => {
    listLookupQueryLogs.mockResolvedValueOnce({
      summary: {
        total: 1,
        ok: 1,
        miss: 0,
        ambiguous: 0,
        ok_rate: 1,
        miss_rate: 0,
        ambiguous_rate: 0,
      },
      page: 1,
      pageSize: 50,
      total: 1,
      items: [],
    });
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).get('/api/lookup-logs').query({ page: 1, pageSize: 50 });
    expect(res.status).toBe(200);
    expect(res.body.summary.total).toBe(1);
    expect(listLookupQueryLogs).toHaveBeenCalledWith({ page: 1, pageSize: 50 });
  });
});

describe('DELETE /api/lookup-logs/:id', () => {
  beforeEach(() => {
    listLookupQueryLogs.mockReset();
    deleteLookupQueryLog.mockReset();
    resolveLookupQueryLog.mockReset();
    vi.resetModules();
  });

  it('deletes and returns ok', async () => {
    deleteLookupQueryLog.mockResolvedValueOnce(undefined);
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).delete('/api/lookup-logs/12');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(deleteLookupQueryLog).toHaveBeenCalledWith(12);
  });

  it('rejects invalid id', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).delete('/api/lookup-logs/abc');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
    expect(deleteLookupQueryLog).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/lookup-logs/:id/resolve', () => {
  beforeEach(() => {
    listLookupQueryLogs.mockReset();
    deleteLookupQueryLog.mockReset();
    resolveLookupQueryLog.mockReset();
    vi.resetModules();
  });

  it('resolves and returns payload', async () => {
    const payload = {
      ok: true as const,
      id: 7,
      resolved_at: '2026-05-01T12:00:00.000Z',
      resolved_qid: 'Q123',
    };
    resolveLookupQueryLog.mockResolvedValueOnce(payload);
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp())
      .patch('/api/lookup-logs/7/resolve')
      .send({ wikidata_qid: 'Q123' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(payload);
    expect(resolveLookupQueryLog).toHaveBeenCalledWith(7, 'Q123');
  });

  it('rejects invalid id', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp())
      .patch('/api/lookup-logs/abc/resolve')
      .send({ wikidata_qid: 'Q123' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
    expect(resolveLookupQueryLog).not.toHaveBeenCalled();
  });
});
