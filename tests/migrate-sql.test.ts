import { describe, it, expect } from 'vitest';
import { SCHEMA_SQL } from '../src/schema.js';

describe('SCHEMA_SQL', () => {
  it('creates attractions and attraction_images', () => {
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attractions/i);
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attraction_images/i);
    expect(SCHEMA_SQL).toMatch(/wikidata_qid/);
    expect(SCHEMA_SQL).toMatch(/status ENUM\('pending','confirmed','rejected'\)/);
  });
});