import { describe, it, expect } from 'vitest';
import {
  LOOKUP_RESULT_CAP,
  buildNameMatchParts,
  classifyMatchStatus,
} from '../src/services/nameSearch.js';

describe('buildNameMatchParts', () => {
  it('returns empty where when q blank', () => {
    const parts = buildNameMatchParts('  ');
    expect(parts.q).toBe('');
    expect(parts.whereSql).toBe('');
    expect(parts.params).toEqual({});
  });

  it('builds LIKE + alias_norm clause for LLM-style names', () => {
    const parts = buildNameMatchParts('The Eiffel Tower');
    expect(parts.q).toBe('The Eiffel Tower');
    expect(parts.qNorm).toBe('eiffel tower');
    expect(parts.whereSql).toMatch(/attraction_aliases/);
    expect(parts.whereSql).toMatch(/alias_norm = :qNorm/);
    expect(parts.params.qNorm).toBe('eiffel tower');
    expect(parts.params.qLike).toBe('%The Eiffel Tower%');
    expect(parts.params.qExact).toBe('The Eiffel Tower');
    expect(parts.orderBySql).toMatch(/a\.name_zh = :qExact/);
  });

  it('skips alias clause when normalized query is empty', () => {
    const parts = buildNameMatchParts('(Paris)');
    expect(parts.qNorm).toBe('');
    expect(parts.whereSql).not.toMatch(/attraction_aliases/);
    expect(parts.params.qNorm).toBeUndefined();
    expect(parts.params.qLike).toBe('%(Paris)%');
    expect(parts.orderBySql).toMatch(/tour_score DESC/);
    expect(parts.orderBySql).not.toMatch(/qExact/);
  });
});

describe('classifyMatchStatus', () => {
  it('maps 0/1/2+ to miss/ok/ambiguous', () => {
    expect(classifyMatchStatus(0)).toBe('miss');
    expect(classifyMatchStatus(1)).toBe('ok');
    expect(classifyMatchStatus(2)).toBe('ambiguous');
    expect(classifyMatchStatus(99)).toBe('ambiguous');
  });

  it('exports lookup cap of 5', () => {
    expect(LOOKUP_RESULT_CAP).toBe(5);
  });
});

