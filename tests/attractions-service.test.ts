import { describe, it, expect } from 'vitest';
import {
  buildAttractionCountQuery,
  buildAttractionListQuery,
} from '../src/services/attractions.js';

describe('buildAttractionListQuery', () => {
  it('applies pending filter', () => {
    const { sql, params } = buildAttractionListQuery({ q: '故宫', filter: 'pending', page: 1, pageSize: 50 });
    expect(sql).toMatch(/pending_count > 0/);
    expect(params.qLike).toBe('%故宫%');
    expect(params.limit).toBe(50);
    expect(params.offset).toBe(0);
  });

  it('defaults filter to all', () => {
    const { sql } = buildAttractionListQuery({ page: 2, pageSize: 50 });
    expect(sql).not.toMatch(/HAVING/);
    expect(sql).toMatch(/LIMIT :limit OFFSET :offset/);
  });

  it('filters by exact country', () => {
    const { sql, params } = buildAttractionListQuery({ country: '意大利', page: 1 });
    expect(sql).toMatch(/a\.country_primary_zh = :country/);
    expect(params.country).toBe('意大利');
  });

  it('filters by continent via IN list', () => {
    const { sql, params } = buildAttractionListQuery({ continent: '欧洲', page: 1 });
    expect(sql).toMatch(/a\.country_primary_zh IN \(/);
    expect(Object.values(params)).toContain('意大利');
    expect(Object.values(params)).toContain('德国');
  });

  it('filters 其他 as NOT IN mapped countries', () => {
    const { sql } = buildAttractionListQuery({ continent: '其他', page: 1 });
    expect(sql).toMatch(/country_primary_zh IS NULL OR a\.country_primary_zh NOT IN/);
  });

  it('country takes precedence over continent', () => {
    const { sql, params } = buildAttractionListQuery({
      continent: '欧洲',
      country: '法国',
      page: 1,
    });
    expect(sql).toMatch(/a\.country_primary_zh = :country/);
    expect(sql).not.toMatch(/IN \(/);
    expect(params.country).toBe('法国');
  });

  it('filters by exact catalog_tier', () => {
    const { sql, params } = buildAttractionListQuery({ tier: 'medium', page: 1 });
    expect(sql).toMatch(/a\.catalog_tier = :tier/);
    expect(sql).toMatch(/a\.catalog_tier/); // selected
    expect(params.tier).toBe('medium');
  });
});

describe('buildAttractionCountQuery', () => {
  it('wraps filtered groups for total', () => {
    const { sql, params } = buildAttractionCountQuery({ q: '故宫', filter: 'pending' });
    expect(sql).toMatch(/SELECT COUNT\(\*\) AS total FROM/i);
    expect(sql).toMatch(/pending_count > 0/);
    expect(params.qLike).toBe('%故宫%');
  });

  it('reuses geo where for totals', () => {
    const { sql, params } = buildAttractionCountQuery({ country: '日本' });
    expect(sql).toMatch(/a\.country_primary_zh = :country/);
    expect(params.country).toBe('日本');
  });

  it('count query includes tier', () => {
    const { sql, params } = buildAttractionCountQuery({ tier: 'light' });
    expect(sql).toMatch(/a\.catalog_tier = :tier/);
    expect(params.tier).toBe('light');
  });
});