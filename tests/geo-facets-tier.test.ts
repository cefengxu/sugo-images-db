import { describe, it, expect, vi, beforeEach } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../src/db.js', () => ({ pool: { query: (...a: unknown[]) => query(...a) } }));

describe('getGeoFacets tier', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('binds catalog_tier when tier provided', async () => {
    query.mockResolvedValueOnce([[]]);
    const { getGeoFacets } = await import('../src/services/geoFacets.js');
    await getGeoFacets(undefined, 'medium');
    const [sql, params] = query.mock.calls[0];
    expect(String(sql)).toMatch(/catalog_tier = :tier/);
    expect(params).toMatchObject({ tier: 'medium' });
  });

  it('omits catalog_tier filter when tier not provided', async () => {
    query.mockResolvedValueOnce([[]]);
    const { getGeoFacets } = await import('../src/services/geoFacets.js');
    await getGeoFacets(undefined);
    const [sql] = query.mock.calls[0];
    expect(String(sql)).not.toMatch(/catalog_tier = :tier/);
  });
});