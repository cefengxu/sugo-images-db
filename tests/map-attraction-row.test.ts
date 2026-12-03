import { describe, it, expect } from 'vitest';
import { mapAttractionRow } from '../src/import/mapAttractionRow.js';

describe('mapAttractionRow', () => {
  it('maps core fields and packs meta_json', () => {
    const row = {
      wikidata_qid: 'Q80290',
      name_zh: '故宫',
      name_en: 'Forbidden City',
      countries_zh: '中华人民共和国',
      type_zh: '宫殿',
      type_group: 'core',
      lat: 39.9,
      lon: 116.3,
      is_world_heritage: 'yes',
      unesco_id: '439',
      tour_score: 175,
      source: 'Wikidata+UNESCO',
      visitors_per_year: 19300000,
    };
    const mapped = mapAttractionRow(row);
    expect(mapped!.wikidata_qid).toBe('Q80290');
    expect(mapped!.is_world_heritage).toBe(1);
    expect(mapped!.meta_json).toContain('visitors_per_year');
  });

  it('skips rows without qid', () => {
    expect(mapAttractionRow({ name_zh: 'x' })).toBeNull();
  });
});