export type AliasRow = {
  alias: string;
  lang: string | null;
  source: string;
};

export type PrimaryNames = {
  name_zh?: string | null;
  name_en?: string | null;
};

function langRank(lang: string | null): number {
  const l = (lang || '').toLowerCase();
  if (l === 'zh') return 0;
  if (l === 'en') return 1;
  return 2;
}

/** Filter primary-name duplicates and order zh → en → other for admin display. */
export function prepareDisplayAliases(
  rows: AliasRow[],
  primary: PrimaryNames,
): AliasRow[] {
  const skip = new Set(
    [primary.name_zh, primary.name_en]
      .filter((v): v is string => Boolean(v && String(v).trim()))
      .map((v) => v.trim().toLowerCase()),
  );

  const seen = new Set<string>();
  const kept: AliasRow[] = [];

  for (const row of rows) {
    const text = (row.alias || '').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (skip.has(key) || seen.has(key)) continue;
    seen.add(key);
    kept.push({
      alias: text,
      lang: row.lang ?? null,
      source: row.source,
    });
  }

  kept.sort((a, b) => {
    const lr = langRank(a.lang) - langRank(b.lang);
    if (lr !== 0) return lr;
    const langCmp = (a.lang || '').localeCompare(b.lang || '');
    if (langCmp !== 0) return langCmp;
    return a.alias.localeCompare(b.alias, 'zh');
  });

  return kept;
}
