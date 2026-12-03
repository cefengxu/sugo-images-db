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
});

describe('buildAttractionCountQuery', () => {
  it('wraps filtered groups for total', () => {
    const { sql, params } = buildAttractionCountQuery({ q: '故宫', filter: 'pending' });
    expect(sql).toMatch(/SELECT COUNT\(\*\) AS total FROM/i);
    expect(sql).toMatch(/pending_count > 0/);
    expect(params.qLike).toBe('%故宫%');
  });
});