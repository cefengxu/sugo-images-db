import { describe, it, expect } from 'vitest';
import {
  HEAVY_MIN_SITELINKS,
  WE_COUNTRIES,
  INCLUDE_TYPES,
  EXCLUDE_TYPES,
  passesWeHeavyFilter,
  mapWeHeavyRow,
  resolveWeCountry,
  entityMatchesInclude,
  entityMatchesExclude,
  buildWeHeavyCountrySparql,
  parseWeHeavyArgs,
} from '../src/import/wikidataWeHeavy.js';

describe('WE_COUNTRIES', () => {
  it('covers tier-B tour countries: Europe classics + East/SE Asia short-haul', () => {
    const names = Object.values(WE_COUNTRIES).map((c) => c.countries_zh).sort();
    expect(names).toEqual(
      [
        '英国',
        '德国',
        '法国',
        '西班牙',
        '希腊',
        '瑞士',
        '葡萄牙',
        '奥地利',
        '荷兰',
        '比利时',
        '捷克',
        '匈牙利',
        '波兰',
        '美国',
        '加拿大',
        '俄罗斯',
        '哈萨克斯坦',
        '乌兹别克斯坦',
        '吉尔吉斯斯坦',
        '塔吉克斯坦',
        '土库曼斯坦',
        '埃及',
        '摩洛哥',
        '南非',
        '肯尼亚',
        '坦桑尼亚',
        '马尔代夫',
        '毛里求斯',
        '塞舌尔',
        '斯里兰卡',
        '斐济',
        '中华人民共和国',
        '日本',
        '韩国',
        '泰国',
        '马来西亚',
        '新加坡',
        '越南',
        '印度尼西亚',
        '柬埔寨',
        '菲律宾',
      ].sort(),
    );
    expect(names).toHaveLength(41);
  });
});

describe('type lists', () => {
  it('includes travel and city POI classes', () => {
    expect(INCLUDE_TYPES.has('Q33506')).toBe(true); // museum
    expect(INCLUDE_TYPES.has('Q570116')).toBe(true); // tourist attraction
    expect(INCLUDE_TYPES.has('Q12280')).toBe(true); // bridge
    expect(INCLUDE_TYPES.has('Q174782')).toBe(true); // square
    expect(INCLUDE_TYPES.has('Q7075')).toBe(true); // library
  });

  it('excludes restaurants bars hotels and performances', () => {
    expect(EXCLUDE_TYPES.has('Q11707')).toBe(true); // restaurant
    expect(EXCLUDE_TYPES.has('Q187456')).toBe(true); // bar
    expect(EXCLUDE_TYPES.has('Q27686')).toBe(true); // hotel
    expect(EXCLUDE_TYPES.has('Q182832')).toBe(true); // concert
    expect(EXCLUDE_TYPES.has('Q7777570')).toBe(true); // theatrical production
  });
});

describe('entityMatchesInclude / Exclude', () => {
  it('matches when any type is in the include set', () => {
    expect(entityMatchesInclude(['Q5', 'Q33506'])).toBe(true);
    expect(entityMatchesInclude(['Q5'])).toBe(false);
  });

  it('matches exclude when any type is denied', () => {
    expect(entityMatchesExclude(['Q33506', 'Q11707'])).toBe(true);
    expect(entityMatchesExclude(['Q33506'])).toBe(false);
  });
});

describe('passesWeHeavyFilter', () => {
  it('requires en name and sitelinks >= 6', () => {
    expect(
      passesWeHeavyFilter({
        name_en: 'Colosseum',
        sitelinks: 6,
        type_qids: ['Q570116'],
      }),
    ).toBe(true);
    expect(
      passesWeHeavyFilter({
        name_en: 'Colosseum',
        sitelinks: 5,
        type_qids: ['Q570116'],
      }),
    ).toBe(false);
    expect(
      passesWeHeavyFilter({
        name_en: '',
        sitelinks: 10,
        type_qids: ['Q570116'],
      }),
    ).toBe(false);
    expect(
      passesWeHeavyFilter({
        name_en: '  ',
        sitelinks: 10,
        type_qids: ['Q570116'],
      }),
    ).toBe(false);
  });

  it('allows missing Chinese name', () => {
    expect(
      passesWeHeavyFilter({
        name_en: 'Tower Bridge',
        name_zh: null,
        sitelinks: 20,
        type_qids: ['Q12280'],
      }),
    ).toBe(true);
  });

  it('rejects excluded types even if also included', () => {
    expect(
      passesWeHeavyFilter({
        name_en: 'Some Cafe Museum',
        sitelinks: 12,
        type_qids: ['Q33506', 'Q11707'],
      }),
    ).toBe(false);
  });

  it('rejects when no include type', () => {
    expect(
      passesWeHeavyFilter({
        name_en: 'Random',
        sitelinks: 12,
        type_qids: ['Q5'],
      }),
    ).toBe(false);
  });

  it('exposes default threshold 6', () => {
    expect(HEAVY_MIN_SITELINKS).toBe(6);
  });
});

describe('parseWeHeavyArgs', () => {
  it('parses dry-run country and limit', () => {
    expect(parseWeHeavyArgs(['--dry-run', '--country=意大利', '--limit=50'])).toEqual({
      dryRun: true,
      countryZh: '意大利',
      limit: 50,
    });
    expect(parseWeHeavyArgs([])).toEqual({ dryRun: false, countryZh: null, limit: null });
  });
});

describe('buildWeHeavyCountrySparql', () => {
  it('scopes to country, one include root, and sitelinks threshold', () => {
    const q = buildWeHeavyCountrySparql('Q38', {
      limit: 100,
      offset: 50,
      includeRoot: 'Q33506',
    });
    expect(q).toMatch(/wd:Q38/);
    expect(q).toMatch(/sitelinks >= 6/);
    expect(q).toMatch(/LIMIT 100/);
    expect(q).toMatch(/OFFSET 50/);
    expect(q).toMatch(/wdt:P31\/wdt:P279\* wd:Q33506/);
    expect(q).not.toMatch(/wd:Q11707/);
  });
});

describe('resolveWeCountry', () => {
  it('maps country qid to zh name', () => {
    expect(resolveWeCountry('Q142')).toEqual({
      countries_zh: '法国',
      country_primary_zh: '法国',
    });
    expect(resolveWeCountry('Q145')?.countries_zh).toBe('英国');
  });

  it('returns null for unknown country', () => {
    expect(resolveWeCountry('Q1')).toBeNull();
  });
});

describe('mapWeHeavyRow', () => {
  it('returns null without qid or en name', () => {
    expect(
      mapWeHeavyRow({
        name_en: 'x',
        sitelinks: 9,
        country_qid: 'Q38',
        type_qids: ['Q570116'],
      }),
    ).toBeNull();
    expect(
      mapWeHeavyRow({
        wikidata_qid: 'Q10285',
        sitelinks: 9,
        country_qid: 'Q38',
        type_qids: ['Q570116'],
      }),
    ).toBeNull();
  });

  it('maps heavy row with optional zh and audit meta', () => {
    const at = new Date('2026-12-05T00:00:00.000Z');
    const mapped = mapWeHeavyRow(
      {
        wikidata_qid: 'Q10285',
        name_en: 'Colosseum',
        name_zh: '罗马斗兽场',
        country_qid: 'Q142',
        type_qids: ['Q570116', 'Q641226'],
        type_zh: '圆形剧场',
        lat: '41.8902',
        lon: '12.4922',
        sitelinks: 180,
        unesco_id: '91',
      },
      { importedAt: at },
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.catalog_tier).toBe('heavy');
    expect(mapped!.wikidata_qid).toBe('Q10285');
    expect(mapped!.name_en).toBe('Colosseum');
    expect(mapped!.name_zh).toBe('罗马斗兽场');
    expect(mapped!.countries_zh).toBe('法国');
    expect(mapped!.country_primary_zh).toBe('法国');
    expect(mapped!.tour_score).toBeNull();
    expect(mapped!.is_world_heritage).toBe(1);
    const meta = JSON.parse(mapped!.meta_json);
    expect(meta.source).toBe('wikidata_we_heavy');
    expect(meta.import_filter.name_en).toBe(true);
    expect(meta.import_filter.sitelinks_gte).toBe(6);
    expect(meta.import_filter.countries).toEqual(
      expect.arrayContaining([
        '中华人民共和国',
        '日本',
        '瑞士',
        '泰国',
        '美国',
        '俄罗斯',
        '加拿大',
        '哈萨克斯坦',
        '乌兹别克斯坦',
        '埃及',
        '南非',
      ]),
    );
    expect(meta.import_filter.countries).toHaveLength(41);
    expect(meta.imported_at).toBe('2026-12-05T00:00:00.000Z');
    expect(meta.sitelinks).toBe(180);
    expect(meta.type_qids).toEqual(['Q570116', 'Q641226']);
  });

  it('maps without Chinese name', () => {
    const mapped = mapWeHeavyRow({
      wikidata_qid: 'Q83189',
      name_en: 'Tower Bridge',
      country_qid: 'Q145',
      type_qids: ['Q12280'],
      sitelinks: 80,
    });
    expect(mapped).not.toBeNull();
    expect(mapped!.name_zh).toBeNull();
    expect(mapped!.countries_zh).toBe('英国');
    expect(mapped!.is_world_heritage).toBe(0);
  });

  it('returns null on exclude type or unknown country', () => {
    expect(
      mapWeHeavyRow({
        wikidata_qid: 'Q1',
        name_en: 'x',
        country_qid: 'Q38',
        type_qids: ['Q11707'],
        sitelinks: 20,
      }),
    ).toBeNull();
    expect(
      mapWeHeavyRow({
        wikidata_qid: 'Q1',
        name_en: 'x',
        country_qid: 'Q999999',
        type_qids: ['Q570116'],
        sitelinks: 20,
      }),
    ).toBeNull();
  });
});
