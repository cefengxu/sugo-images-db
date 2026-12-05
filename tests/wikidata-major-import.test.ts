import { describe, it, expect } from 'vitest';
import {
  MEDIUM_MIN_SITELINKS,
  passesMediumCatalogFilter,
  deriveIsWorldHeritage,
  mapWikidataMajorRow,
} from '../src/import/wikidataMajor.js';

describe('passesMediumCatalogFilter', () => {
  it('requires sitelinks >= 6; name_zh optional', () => {
    expect(passesMediumCatalogFilter({ name_zh: '故宫', sitelinks: 6 })).toBe(true);
    expect(passesMediumCatalogFilter({ name_zh: '故宫', sitelinks: 5 })).toBe(false);
    expect(passesMediumCatalogFilter({ name_zh: '', sitelinks: 10 })).toBe(true);
    expect(passesMediumCatalogFilter({ name_zh: '  ', sitelinks: 10 })).toBe(true);
    expect(passesMediumCatalogFilter({ sitelinks: '6' })).toBe(true);
    expect(passesMediumCatalogFilter({ sitelinks: 5 })).toBe(false);
  });

  it('exposes default threshold 6', () => {
    expect(MEDIUM_MIN_SITELINKS).toBe(6);
  });
});

describe('deriveIsWorldHeritage', () => {
  it('true when unesco_id present', () => {
    expect(deriveIsWorldHeritage({ unesco_id: '439' })).toBe(true);
  });
  it('true when matched_filters mentions unesco', () => {
    expect(
      deriveIsWorldHeritage({ matched_filters: 'unesco_p1435_world_heritage | other' }),
    ).toBe(true);
  });
  it('false otherwise', () => {
    expect(deriveIsWorldHeritage({ unesco_id: '', matched_filters: 'sitelinks' })).toBe(false);
  });
});

describe('mapWikidataMajorRow', () => {
  it('returns null without qid', () => {
    expect(mapWikidataMajorRow({ name_zh: 'x', sitelinks: 9 })).toBeNull();
  });

  it('returns null on invalid qid', () => {
    expect(mapWikidataMajorRow({ wikidata_qid: 'not-a-qid', name_zh: 'x', sitelinks: 9 })).toBeNull();
  });

  it('maps medium row with audit meta and heritage', () => {
    const at = new Date('2026-12-04T00:00:00.000Z');
    const mapped = mapWikidataMajorRow(
      {
        wikidata_qid: 'Q38095',
        name_zh: '加拉帕戈斯群岛',
        name_en: 'Galapagos Islands',
        countries_zh: '厄瓜多尔',
        type_zh: '群岛',
        lat: '-0.66',
        lon: '-90.55',
        unesco_id: '1',
        sitelinks: 134,
        matched_filters: 'unesco_p757',
        source: 'Wikidata',
      },
      { importedAt: at },
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.catalog_tier).toBe('medium');
    expect(mapped!.wikidata_qid).toBe('Q38095');
    expect(mapped!.tour_score).toBeNull();
    expect(mapped!.type_group).toBeNull();
    expect(mapped!.is_world_heritage).toBe(1);
    expect(mapped!.country_primary_zh).toBe('厄瓜多尔');
    const meta = JSON.parse(mapped!.meta_json);
    expect(meta.source).toBe('wikidata_major');
    expect(meta.import_filter).toEqual({ sitelinks_gte: 6 });
    expect(meta.imported_at).toBe('2026-12-04T00:00:00.000Z');
    expect(meta.sitelinks).toBe(134);
  });

  it('maps row without name_zh when name_en present', () => {
    const mapped = mapWikidataMajorRow({
      wikidata_qid: 'Q2',
      name_en: 'Example Place',
      countries_zh: '美国',
      sitelinks: 8,
    });
    expect(mapped).not.toBeNull();
    expect(mapped!.name_zh).toBeNull();
    expect(mapped!.name_en).toBe('Example Place');
    expect(mapped!.country_primary_zh).toBe('美国');
    expect(mapped!.catalog_tier).toBe('medium');
  });

  it('returns null on invalid lat', () => {
    expect(
      mapWikidataMajorRow({
        wikidata_qid: 'Q1',
        name_zh: 'x',
        lat: 'nope',
        lon: '1',
      }),
    ).toBeNull();
  });
});