import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

const listLookupQueryLogs = vi.fn();
const deleteLookupQueryLog = vi.fn();

vi.mock('../src/services/lookupQueryLogs.js', () => ({
  listLookupQueryLogs: (...a: unknown[]) => listLookupQueryLogs(...a),
  deleteLookupQueryLog: (...a: unknown[]) => deleteLookupQueryLog(...a),
}));

vi.mock('../src/middleware/auth.js', () => ({
  optionalAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

describe('GET /api/lookup-logs', () => {
  beforeEach(() => {
    listLookupQueryLogs.mockReset();
    deleteLookupQueryLog.mockReset();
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
