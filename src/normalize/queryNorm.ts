/**
 * Shared attraction-name normalizer.
 *
 * Must produce exactly the same output as the alias backfill that populated
 * `attraction_aliases.alias_norm`: the list API normalizes the incoming `q`
 * with this function and exact-matches it against `alias_norm`, so the two
 * sides can only meet if they fold strings identically.
 *
 * Rules, in order:
 *  1. drop parentheticals: "National Aquarium (Baltimore)" -> "National Aquarium"
 *  2. drop a trailing ", <place>": "Eiffel Tower, Paris" -> "Eiffel Tower"
 *  3. drop a trailing " in <place>": "Eiffel Tower in Paris" -> "Eiffel Tower"
 *  4. drop a trailing " of China": "Great Wall of China" -> "Great Wall"
 *  5. NFKD + strip combining marks (accents): "Cévennes" -> "Cevennes"
 *  6. drop apostrophes: "Qal'at Jarmo" -> "Qalat Jarmo"
 *  7. anything that is not a letter/number becomes a space; collapse spaces
 *  8. drop a leading the / a / an
 *
 * Result is lowercase. An empty result means "nothing usable to match"
 * (e.g. the query was just "(Paris)") and callers must not use it for lookup.
 */
export function normalizeAttractionQuery(input: string): string {
  let s = input;
  s = s.replace(/\([^)]*\)/g, ' ');
  s = s.replace(/,\s*[^,]+$/, ' ');
  s = s.replace(/\s+in\s+\S+$/i, ' ');
  s = s.replace(/\s+of\s+china$/i, ' ');
  s = s.normalize('NFKD').replace(/\p{M}/gu, '');
  s = s.replace(/[''‘’]/g, '');
  s = s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^(the|a|an)\s+/, '');
  return s;
}
