import { describe, it, expect } from 'vitest';
import { classifyMatchStatus, LOOKUP_RESULT_CAP } from '../src/services/nameSearch.js';
import { buildLookupResponse } from '../src/services/lookup.js';

describe('buildLookupResponse', () => {
  it('ok when exactly one row', () => {
    const rows = [{ wikidata_qid: 'Q1', name_zh: '故宫', name_en: 'Forbidden City' }];
    const out = buildLookupResponse(rows, 1);
    expect(out.match_status).toBe('ok');
    expect(out.results).toEqual(rows);
    expect(out.results[0]).not.toHaveProperty('images');
  });

  it('miss when zero', () => {
    expect(buildLookupResponse([], 0)).toEqual({ results: [], match_status: 'miss' });
  });

  it('ambiguous when pre-cap count >= 2; caps results', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      wikidata_qid: `Q${i}`,
      name_zh: `点${i}`,
      name_en: `P${i}`,
    }));
    const out = buildLookupResponse(many.slice(0, LOOKUP_RESULT_CAP), 8);
    expect(out.match_status).toBe('ambiguous');
    expect(out.results).toHaveLength(5);
    expect(classifyMatchStatus(8)).toBe('ambiguous');
  });
});
