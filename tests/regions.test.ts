import { describe, it, expect } from 'vitest';
import {
  CONTINENTS,
  COUNTRY_TO_CONTINENT,
  continentOfCountry,
  countriesInContinent,
  primaryCountry,
} from '../src/geo/regions.js';

describe('primaryCountry', () => {
  it('takes first segment before pipe', () => {
    expect(primaryCountry('俄罗斯 | 苏联')).toBe('俄罗斯');
    expect(primaryCountry('意大利')).toBe('意大利');
  });

  it('trims whitespace and empty', () => {
    expect(primaryCountry('  法国  | 摩纳哥')).toBe('法国');
    expect(primaryCountry('')).toBeNull();
    expect(primaryCountry(null)).toBeNull();
    expect(primaryCountry('   ')).toBeNull();
  });
});

describe('continent mapping', () => {
  it('covers seven continents plus 其他', () => {
    expect(CONTINENTS).toEqual([
      '亚洲', '欧洲', '非洲', '北美洲', '南美洲', '大洋洲', '南极洲', '其他',
    ]);
  });

  it('maps frequent countries', () => {
    expect(COUNTRY_TO_CONTINENT['意大利']).toBe('欧洲');
    expect(COUNTRY_TO_CONTINENT['中华人民共和国']).toBe('亚洲');
    expect(COUNTRY_TO_CONTINENT['美国']).toBe('北美洲');
    expect(COUNTRY_TO_CONTINENT['巴西']).toBe('南美洲');
    expect(COUNTRY_TO_CONTINENT['埃及']).toBe('非洲');
    expect(COUNTRY_TO_CONTINENT['澳大利亚']).toBe('大洋洲');
  });

  it('falls back to 其他', () => {
    expect(continentOfCountry('未知国')).toBe('其他');
    expect(continentOfCountry(null)).toBe('其他');
  });

  it('lists countries in a continent', () => {
    const europe = countriesInContinent('欧洲');
    expect(europe).toContain('意大利');
    expect(europe).toContain('德国');
    expect(europe).not.toContain('日本');
    expect(countriesInContinent('其他')).toEqual([]);
  });
});
