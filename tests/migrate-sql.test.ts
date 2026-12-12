import { describe, it, expect } from 'vitest';
import { SCHEMA_SQL } from '../src/schema.js';

describe('SCHEMA_SQL', () => {
  it('creates attractions and attraction_images', () => {
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attractions/i);
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attraction_images/i);
    expect(SCHEMA_SQL).toMatch(/wikidata_qid/);
    expect(SCHEMA_SQL).toMatch(/country_primary_zh/);
    expect(SCHEMA_SQL).toMatch(/idx_attractions_country_primary/);
    expect(SCHEMA_SQL).toMatch(/status ENUM\('pending','confirmed','rejected'\)/);
    expect(SCHEMA_SQL).toMatch(/\bwidth INT UNSIGNED NULL/);
    expect(SCHEMA_SQL).toMatch(/\bheight INT UNSIGNED NULL/);
    expect(SCHEMA_SQL).toMatch(/catalog_tier ENUM\('light','medium','heavy'\) NOT NULL DEFAULT 'light'/);
    expect(SCHEMA_SQL).toMatch(/idx_attractions_catalog_tier/);
  });

  it('creates attraction_aliases', () => {
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attraction_aliases/i);
    expect(SCHEMA_SQL).toMatch(/alias_norm VARCHAR\(512\) NOT NULL/);
    expect(SCHEMA_SQL).toMatch(/UNIQUE KEY uk_alias_norm_qid \(alias_norm\(191\), wikidata_qid\)/);
    expect(SCHEMA_SQL).toMatch(/KEY idx_aliases_norm \(alias_norm\(191\)\)/);
    expect(SCHEMA_SQL).toMatch(/KEY idx_aliases_qid \(wikidata_qid\)/);
  });

  it('creates lookup_query_logs', () => {
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS lookup_query_logs/i);
    expect(SCHEMA_SQL).toMatch(/queried_at DATETIME\(3\) NOT NULL/);
    expect(SCHEMA_SQL).toMatch(
      /CREATE TABLE IF NOT EXISTS lookup_query_logs[\s\S]*?\bname_zh VARCHAR\(512\) NULL[\s\S]*?ENGINE=InnoDB/,
    );
    expect(SCHEMA_SQL).toMatch(/match_status ENUM\('ok','miss','ambiguous'\) NOT NULL/);
    expect(SCHEMA_SQL).toMatch(/\bcountry VARCHAR\(128\) NULL/);
    expect(SCHEMA_SQL).toMatch(/\bresolved_at DATETIME\(3\) NULL/);
    expect(SCHEMA_SQL).toMatch(/\bresolved_qid VARCHAR\(32\) NULL/);
    expect(SCHEMA_SQL).toMatch(/idx_lookup_logs_queried_at/);
    expect(SCHEMA_SQL).toMatch(/idx_lookup_logs_match_status/);
  });
});