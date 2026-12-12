export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS attractions (
  wikidata_qid VARCHAR(32) NOT NULL PRIMARY KEY,
  name_zh VARCHAR(512) NULL,
  name_en VARCHAR(512) NULL,
  countries_zh VARCHAR(512) NULL,
  country_primary_zh VARCHAR(128) NULL,
  type_zh VARCHAR(512) NULL,
  type_group VARCHAR(64) NULL,
  lat DOUBLE NULL,
  lon DOUBLE NULL,
  is_world_heritage TINYINT(1) NOT NULL DEFAULT 0,
  unesco_id VARCHAR(64) NULL,
  tour_score INT NULL,
  catalog_tier ENUM('light','medium','heavy') NOT NULL DEFAULT 'light',
  meta_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_attractions_name_zh (name_zh(191)),
  KEY idx_attractions_name_en (name_en(191)),
  KEY idx_attractions_tour_score (tour_score),
  KEY idx_attractions_country_primary (country_primary_zh),
  KEY idx_attractions_catalog_tier (catalog_tier)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attraction_images (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  wikidata_qid VARCHAR(32) NOT NULL,
  file_path VARCHAR(1024) NOT NULL,
  mime VARCHAR(128) NOT NULL,
  bytes INT UNSIGNED NOT NULL,
  width INT UNSIGNED NULL,
  height INT UNSIGNED NULL,
  source_platform VARCHAR(255) NOT NULL,
  author VARCHAR(255) NOT NULL,
  license VARCHAR(255) NOT NULL,
  source_url VARCHAR(1024) NULL,
  commercial_ok TINYINT(1) NOT NULL,
  attribution_required TINYINT(1) NULL,
  notes TEXT NULL,
  status ENUM('pending','confirmed','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP NULL,
  reviewed_by VARCHAR(128) NULL,
  KEY idx_images_qid_status (wikidata_qid, status),
  CONSTRAINT fk_images_attraction FOREIGN KEY (wikidata_qid)
    REFERENCES attractions(wikidata_qid) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attraction_aliases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  wikidata_qid VARCHAR(32) NOT NULL,
  alias VARCHAR(512) NOT NULL,
  alias_norm VARCHAR(512) NOT NULL,
  lang VARCHAR(16) NULL,
  source VARCHAR(32) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_alias_norm_qid (alias_norm(191), wikidata_qid),
  KEY idx_aliases_norm (alias_norm(191)),
  KEY idx_aliases_qid (wikidata_qid),
  CONSTRAINT fk_aliases_attraction FOREIGN KEY (wikidata_qid)
    REFERENCES attractions(wikidata_qid) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lookup_query_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  queried_at DATETIME(3) NOT NULL,
  name VARCHAR(512) NOT NULL,
  name_norm VARCHAR(512) NOT NULL,
  name_zh VARCHAR(512) NULL,
  match_status ENUM('ok','miss','ambiguous') NOT NULL,
  result_count INT UNSIGNED NOT NULL,
  qids JSON NOT NULL,
  duration_ms INT UNSIGNED NOT NULL,
  error VARCHAR(512) NULL,
  country VARCHAR(128) NULL,
  resolved_at DATETIME(3) NULL,
  resolved_qid VARCHAR(32) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lookup_logs_queried_at (queried_at),
  KEY idx_lookup_logs_match_status (match_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;