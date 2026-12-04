import {
  normalizeAttractionFields,
  normalizeWikidataQid,
  type NormalizedAttraction,
} from './normalizeAttractionFields.js';

export const MEDIUM_MIN_SITELINKS = 6;

export type MediumAttractionRow = NormalizedAttraction & { catalog_tier: 'medium' };

export function passesMediumCatalogFilter(
  row: Record<string, unknown>,
  minSitelinks = MEDIUM_MIN_SITELINKS,
): boolean {
  const nameZh = String(row.name_zh ?? '').trim();
  if (!nameZh) return false;
  const sl = Number(row.sitelinks);
  return Number.isFinite(sl) && sl >= minSitelinks;
}

export function deriveIsWorldHeritage(row: Record<string, unknown>): boolean {
  if (String(row.unesco_id ?? '').trim()) return true;
  const filters = String(row.matched_filters ?? '').toLowerCase();
  return filters.includes('unesco');
}

export function mapWikidataMajorRow(
  row: Record<string, unknown>,
  opts: { importedAt?: Date } = {},
): MediumAttractionRow | null {
  try {
    const qid = normalizeWikidataQid(row.wikidata_qid);
    if (!qid) return null;
    const normalized = normalizeAttractionFields({
      ...row,
      wikidata_qid: qid,
      is_world_heritage: deriveIsWorldHeritage(row) ? 'yes' : 'no',
    });
    if (!normalized) return null;

    const meta = JSON.parse(normalized.meta_json) as Record<string, unknown>;
    meta.source = 'wikidata_major';
    meta.import_filter = { name_zh: true, sitelinks_gte: MEDIUM_MIN_SITELINKS };
    meta.imported_at = (opts.importedAt ?? new Date()).toISOString();

    return {
      ...normalized,
      catalog_tier: 'medium',
      meta_json: JSON.stringify(meta),
    };
  } catch {
    return null;
  }
}