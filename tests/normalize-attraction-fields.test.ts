import { describe, it, expect } from 'vitest';
import { AppError } from '../src/errors.js';
import {
  generateLocalAttractionId,
  normalizeAttractionFields,
  normalizeLocalAttractionQid,
  normalizeWikidataQid,
} from '../src/import/normalizeAttractionFields.js';

describe('generateLocalAttractionId', () => {
  it('fits VARCHAR(32)', () => {
    const id = generateLocalAttractionId();
    expect(id.length).toBeLessThanOrEqual(32);
    expect(id).toMatch(/^QL_[a-f0-9]+$/i);
  });
});

describe('normalizeWikidataQid', () => {
  it('normalizes case', () => {
    expect(normalizeWikidataQid('q80290')).toBe('Q80290');
  });

  it('rejects bad shapes', () => {
    expect(() => normalizeWikidataQid('LOCAL1')).toThrow(AppError);
  });
});

describe('normalizeLocalAttractionQid', () => {
  it('normalizes case and keeps hex', () => {
    expect(normalizeLocalAttractionQid('ql_AbCd')).toBe('QL_abcd');
  });

  it('rejects empty as null', () => {
    expect(normalizeLocalAttractionQid('  ')).toBeNull();
  });

  it('rejects too long or illegal shapes', () => {
    expect(() => normalizeLocalAttractionQid(`QL_${'a'.repeat(30)}`)).toThrow(AppError);
    expect(() => normalizeLocalAttractionQid('QL_zzz')).toThrow(AppError);
    expect(() => normalizeLocalAttractionQid('QL_')).toThrow(AppError);
  });
});

describe('normalizeAttractionFields manual create', () => {
  it('uses provided QID and derives country_primary_zh', () => {
    const row = normalizeAttractionFields(
      {
        wikidata_qid: 'Q1',
        name_zh: '测试点',
        countries_zh: '意大利 | 梵蒂冈',
      },
      { forManualCreate: true },
    );
    expect(row!.wikidata_qid).toBe('Q1');
    expect(row!.country_primary_zh).toBe('意大利');
    const meta = JSON.parse(row!.meta_json);
    expect(meta.source).toBe('manual');
    expect(meta.local_id).toBeUndefined();
  });

  it('accepts explicit QL_ local id', () => {
    const row = normalizeAttractionFields(
      {
        wikidata_qid: 'QL_abc123',
        name_en: 'Somewhere',
        countries_zh: '日本',
      },
      { forManualCreate: true },
    );
    expect(row!.wikidata_qid).toBe('QL_abc123');
    expect(row!.wikidata_qid.length).toBeLessThanOrEqual(32);
    const meta = JSON.parse(row!.meta_json);
    expect(meta.local_id).toBe(true);
  });

  it('rejects illegal QL_ on manual create', () => {
    expect(() =>
      normalizeAttractionFields(
        {
          wikidata_qid: 'QL_not-hex!',
          name_en: 'Somewhere',
          countries_zh: '日本',
        },
        { forManualCreate: true },
      ),
    ).toThrow(AppError);
  });

  it('generates QL_ id when qid empty', () => {
    const row = normalizeAttractionFields(
      {
        name_en: 'Somewhere',
        countries_zh: '日本',
      },
      { forManualCreate: true },
    );
    expect(row!.wikidata_qid.length).toBeLessThanOrEqual(32);
    expect(row!.wikidata_qid).toMatch(/^QL_[a-f0-9]+$/i);
    const meta = JSON.parse(row!.meta_json);
    expect(meta.local_id).toBe(true);
    expect(meta.created_via).toBe('admin');
  });

  it('requires a name', () => {
    expect(() =>
      normalizeAttractionFields(
        { countries_zh: '中国' },
        { forManualCreate: true },
      ),
    ).toThrow(/name_zh or name_en/);
  });

  it('requires countries_zh', () => {
    expect(() =>
      normalizeAttractionFields(
        { name_zh: '无名国界' },
        { forManualCreate: true },
      ),
    ).toThrow(/countries_zh/);
  });
});

describe('normalizeAttractionFields import', () => {
  it('returns null without qid', () => {
    expect(normalizeAttractionFields({ name_zh: 'x' })).toBeNull();
  });

  it('keeps import path without manual meta', () => {
    const row = normalizeAttractionFields({
      wikidata_qid: 'Q9',
      name_zh: '点',
      countries_zh: '法国',
      extra: 1,
    });
    expect(row!.wikidata_qid).toBe('Q9');
    expect(JSON.parse(row!.meta_json)).toEqual({ extra: 1 });
  });
});
