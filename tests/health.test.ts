import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

vi.mock('../src/db.js', () => ({
  pingDb: vi.fn(async () => true),
  pool: {},
}));
vi.mock('../src/oss/probe.js', () => ({
  probeOss: vi.fn(async () => ({ status: 'unconfigured', message: 'OSS not configured' })),
}));

describe('GET /api/health', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns mysql and oss fields', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.mysql).toEqual({ ok: true });
    expect(res.body.oss.status).toBe('unconfigured');
  });
});