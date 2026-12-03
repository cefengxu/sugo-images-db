const CORE = new Set([
  'wikidata_qid', 'name_zh', 'name_en', 'countries_zh', 'type_zh', 'type_group',
  'lat', 'lon', 'is_world_heritage', 'unesco_id', 'tour_score',
]);

export function mapAttractionRow(row: Record<string, unknown>) {
  const qid = String(row.wikidata_qid || '').trim();
  if (!qid) return null;

  const heritage = String(row.is_world_heritage || '').toLowerCase();
  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!CORE.has(k)) meta[k] = v;
  }

  return {
    wikidata_qid: qid,
    name_zh: row.name_zh == null ? null : String(row.name_zh),
    name_en: row.name_en == null ? null : String(row.name_en),
    countries_zh: row.countries_zh == null ? null : String(row.countries_zh),
    type_zh: row.type_zh == null ? null : String(row.type_zh),
    type_group: row.type_group == null ? null : String(row.type_group),
    lat: row.lat == null || row.lat === '' ? null : Number(row.lat),
    lon: row.lon == null || row.lon === '' ? null : Number(row.lon),
    is_world_heritage: heritage === 'yes' || heritage === '1' || heritage === 'true' ? 1 : 0,
    unesco_id: row.unesco_id == null || row.unesco_id === '' ? null : String(row.unesco_id),
    tour_score: row.tour_score == null || row.tour_score === '' ? null : Number(row.tour_score),
    meta_json: JSON.stringify(meta),
  };
}