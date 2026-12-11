import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

const lookupByName = vi.fn();

vi.mock('../src/services/lookup.js', () => ({
  lookupByName: (...args: unknown[]) => lookupByName(...args),
}));

describe('GET /api/v1/lookup', () => {
  beforeEach(() => {
    lookupByName.mockReset();
    lookupByName.mockResolvedValue({ results: [], match_status: 'miss' });
    vi.resetModules();
  });

  it('requires name', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).get('/api/v1/lookup');
    expect(res.status).toBe(400);
    expect(lookupByName).not.toHaveBeenCalled();
  });

  it('passes optional name_zh', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp())
      .get('/api/v1/lookup')
      .query({ name: 'Eiffel Tower', name_zh: '埃菲尔铁塔' });
    expect(res.status).toBe(200);
    expect(lookupByName).toHaveBeenCalledWith('Eiffel Tower', { name_zh: '埃菲尔铁塔' });
  });

  it('omits blank name_zh', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp())
      .get('/api/v1/lookup')
      .query({ name: 'Eiffel Tower', name_zh: '  ' });
    expect(res.status).toBe(200);
    expect(lookupByName).toHaveBeenCalledWith('Eiffel Tower', { name_zh: undefined });
  });
});
