import { describe, it, expect } from 'vitest';
import { prepareDisplayAliases } from '../src/services/displayAliases.js';

describe('prepareDisplayAliases', () => {
  it('drops aliases that match primary names (case-insensitive)', () => {
    const out = prepareDisplayAliases(
      [
        { alias: 'Yellowstone National Park', lang: 'en', source: 'wikidata_label' },
        { alias: '黄石公园', lang: 'zh', source: 'wikidata_alias' },
        { alias: '黄石国家公园', lang: 'zh', source: 'wikidata_label' },
      ],
      { name_zh: '黄石国家公园', name_en: 'Yellowstone National Park' },
    );
    expect(out.map((a) => a.alias)).toEqual(['黄石公园']);
  });

  it('dedupes case-insensitively and prefers zh then en then other langs', () => {
    const out = prepareDisplayAliases(
      [
        { alias: 'Yellowstone Park', lang: 'en', source: 'wikidata_alias' },
        { alias: 'Parco nazionale di Yellowstone', lang: 'it', source: 'wikidata_label' },
        { alias: 'yellowstone park', lang: 'en', source: 'wikidata_alias' },
        { alias: '黄石公园', lang: 'zh', source: 'wikidata_alias' },
      ],
      { name_zh: '黄石国家公园', name_en: 'Yellowstone National Park' },
    );
    expect(out.map((a) => a.alias)).toEqual([
      '黄石公园',
      'Yellowstone Park',
      'Parco nazionale di Yellowstone',
    ]);
  });

  it('returns empty when there are no useful aliases', () => {
    expect(
      prepareDisplayAliases(
        [{ alias: 'Yellowstone National Park', lang: 'en', source: 'wikidata_label' }],
        { name_zh: null, name_en: 'Yellowstone National Park' },
      ),
    ).toEqual([]);
  });
});
