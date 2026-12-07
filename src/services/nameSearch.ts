import { normalizeAttractionQuery } from '../normalize/queryNorm.js';

export const LOOKUP_RESULT_CAP = 5;

export type MatchStatus = 'ok' | 'miss' | 'ambiguous';

export type NameMatchParams = {
  qLike?: string;
  qNorm?: string;
  qExact?: string;
};

export type NameMatchParts = {
  q: string;
  qNorm: string;
  /** SQL boolean expression without leading WHERE/AND; '' if no query */
  whereSql: string;
  orderBySql: string;
  params: NameMatchParams;
};

export function classifyMatchStatus(resultCount: number): MatchStatus {
  if (resultCount <= 0) return 'miss';
  if (resultCount === 1) return 'ok';
  return 'ambiguous';
}

/**
 * Shared name match fragments for admin list `q=` and lookup `name=`.
 * Alias exact uses alias_norm; primary names still LIKE %q%.
 */
export function buildNameMatchParts(raw: string): NameMatchParts {
  const q = raw.trim();
  if (!q) {
    return {
      q: '',
      qNorm: '',
      whereSql: '',
      orderBySql: 'ORDER BY a.tour_score DESC, a.wikidata_qid ASC',
      params: {},
    };
  }

  const qNorm = normalizeAttractionQuery(q);
  const params: NameMatchParams = { qLike: `%${q}%` };

  let whereSql: string;
  if (qNorm) {
    whereSql =
      '(a.name_zh LIKE :qLike OR a.name_en LIKE :qLike ' +
      'OR a.wikidata_qid IN (SELECT wikidata_qid FROM attraction_aliases WHERE alias_norm = :qNorm))';
    params.qNorm = qNorm;
    params.qExact = q;
  } else {
    whereSql = '(a.name_zh LIKE :qLike OR a.name_en LIKE :qLike)';
  }

  const orderBySql = qNorm
    ? 'ORDER BY (a.name_zh = :qExact OR a.name_en = :qExact OR EXISTS (SELECT 1 FROM attraction_aliases al WHERE al.wikidata_qid = a.wikidata_qid AND al.alias_norm = :qNorm)) DESC, a.tour_score DESC, a.wikidata_qid ASC'
    : 'ORDER BY a.tour_score DESC, a.wikidata_qid ASC';

  return { q, qNorm, whereSql, orderBySql, params };
}

