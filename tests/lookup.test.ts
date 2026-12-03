import { describe, it, expect } from 'vitest';
import { rankAttractionMatches } from '../src/services/lookup.js';

const rows = [
  { wikidata_qid: 'Q1', name_zh: '故宫博物院', name_en: 'Palace Museum' },
  { wikidata_qid: 'Q2', name_zh: '故宫', name_en: 'Forbidden City' },
  { wikidata_qid: 'Q3', name_zh: '天安门', name_en: 'Forbidden something' },
];

describe('rankAttractionMatches', () => {
  it('prefers exact zh then exact en then fuzzy', () => {
    expect(rankAttractionMatches(rows, '故宫').map((r) => r.wikidata_qid)).toEqual(['Q2', 'Q1']);
    expect(rankAttractionMatches(rows, 'Forbidden City').map((r) => r.wikidata_qid)).toEqual(['Q2']);
  });

  it('caps at 5', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      wikidata_qid: `Q${i}`,
      name_zh: `测试点${i}`,
      name_en: `Test ${i}`,
    }));
    expect(rankAttractionMatches(many, '测试').length).toBe(5);
  });
});