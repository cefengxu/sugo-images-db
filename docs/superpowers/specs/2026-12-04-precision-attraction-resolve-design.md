# Precision attraction resolve (aliases + exact match)

**Date:** 2026-12-04  
**Status:** Approved for planning  
**Goal:** Raise attraction-name hit quality for online consumers while keeping latency low and avoiding wrong matches. Prefer miss over misidentify. Images stay out of scope until manual confirm workflow fills them.

## Context

Current `GET /api/v1/lookup` matches `attractions.name_zh` / `name_en` with equality or `LIKE %q%`, then ranks substring hits. On a ~680 unique itinerary-English eval set, catalog hit rate was ~12.5%. Failures are mostly tourism English ≠ Wikidata labels; fuzzy hits include false positives (e.g. short tokens matching inside longer unrelated names).

Callers will need an online resolve path (name → attraction). Confirmed images are added later by humans; this design does not change image APIs as the primary deliverable.

## Requirements

- **Precision first:** false positives unacceptable; false negatives acceptable.
- **Speed:** online path uses indexed equality lookups, not open-ended `%q%` fuzzy search.
- **Scale:** aliases cannot be curated by hand for the whole catalog; load automatically (Wikidata labels/aliases).
- **DB-first:** schema must support future online resolve; additive and rollback-friendly.
- **Images later:** resolve returns attraction identity only; no image payload required in this phase.
- **Compatibility:** existing `GET /api/v1/lookup` behavior stays unchanged in this phase.
- **Admin frontend unchanged:** do not change the current admin UI search/filter experience (`public/index.html`, `public/app.js`, `public/styles.css`) or the list/detail APIs it already calls (`GET /api/attractions`, geo facets, etc.). New resolve capability is additive API-only for other systems; no admin UI wiring in this phase.

## Non-goals (this phase)

- Replacing or tightening production `/api/v1/lookup` fuzzy matching.
- Any change to admin frontend retrieval UX or its existing request contracts.
- Returning signed image URLs from the new resolve API.
- Overwriting `attractions.name_zh` / `name_en`.
- Full-text / embedding / fuzzy ranking as the primary matcher.
- Manual bulk alias spreadsheet workflows as the main ingestion path.

## Approach (chosen)

**Independent `attraction_aliases` table + automated Wikidata alias import + exact-only resolve.**

Rejected alternatives:

- JSON alias column on `attractions`: hard to index and query at scale.
- Stronger fuzzy / FULLTEXT as default: raises recall but conflicts with no-misidentify.

## Data model

### Existing

`attractions` unchanged as source of truth for QID and primary `name_zh` / `name_en`.

### New: `attraction_aliases`

| Column | Type | Notes |
|--------|------|--------|
| `id` | BIGINT PK AI | |
| `wikidata_qid` | VARCHAR | FK logically to `attractions.wikidata_qid` |
| `alias` | VARCHAR(512) | Original label/alias text |
| `alias_norm` | VARCHAR(512) | Normalized form used for lookup |
| `lang` | VARCHAR(16) NULL | e.g. `en`, `zh` |
| `source` | VARCHAR(32) | `wikidata_label` \| `wikidata_alias` \| `manual` |

Indexes / constraints:

- `UNIQUE (alias_norm, wikidata_qid)` — idempotent upsert per attraction.
- `KEY (alias_norm)` — equality lookup.
- Same alias_norm may map to multiple QIDs across rows; resolve treats multi-QID as no match.

### Normalization (`alias_norm`)

Applied to query strings and stored aliases consistently:

1. Unicode trim / collapse internal whitespace to single spaces.
2. Lowercase (Unicode-aware where practical).
3. Strip combining marks / fold common accents (e.g. `Dōtonbori` → `dotonbori`).

Do not invent translations in the normalizer; only string folding.

## Resolve API

`GET /api/v1/resolve?name=`

Algorithm:

1. Reject empty `name` after trim → empty result.
2. Compute `q_norm` with the same normalizer.
3. Collect distinct `wikidata_qid` from:
   - `attractions` where `name_zh = raw` OR `name_en = raw` (exact on stored primary names), and/or normalized equality if primary norms are computed in SQL/app consistently;
   - `attraction_aliases` where `alias_norm = q_norm`.
4. If **exactly one** QID → `200` with `{ wikidata_qid, name_zh, name_en }`.
5. If **zero or more than one** QID → `200` with `{ wikidata_qid: null, name_zh: null, name_en: null }` (no guessing, no candidate list in v1).

Errors follow existing `{ error: { code, message } }` only for transport/validation failures (e.g. missing param if enforced), not for “not found”.

### Relationship to lookup and admin UI

- `/api/v1/lookup` remains as-is (including fuzzy and confirmed images).
- Admin console continues to search via existing attractions list APIs; it must not be switched to `/api/v1/resolve`, and `public/*` must not be edited for this feature in this phase.
- New clients that need precision-first identity should call `/api/v1/resolve` first; image fetch can use lookup or a later dedicated image API after confirmations exist.

## Alias import pipeline

Command (name locked for planning): `npm run import:aliases` → `tsx scripts/import-aliases-wikidata.ts`

Flow:

1. Read existing `attractions.wikidata_qid` (optionally batched).
2. Fetch Wikidata entity `labels` + `aliases` for configured language set (at least `en`, `zh`; extend to itinerary-heavy langs such as `it`, `es`, `pt`, `ja`, `th` as needed).
3. Filter before insert:
   - empty after normalize;
   - very short tokens (default minimum length 3) to reduce collisions;
   - optional denylist later if needed.
4. UPSERT into `attraction_aliases` with `source` = `wikidata_label` or `wikidata_alias`.
5. Support `--dry-run` (counts only, no writes).
6. Idempotent; never updates `attractions` name fields.

Rate-limit / batching must respect Wikidata API etiquette; failures on one batch must not corrupt completed batches.

## Rollback

Additive-only; failure can be reversed without restoring attraction rows.

| Level | Action | Effect |
|-------|--------|--------|
| L1 | Disable / stop calling `/api/v1/resolve` | Instant; data retained |
| L2 | `DELETE FROM attraction_aliases` (optionally `WHERE source LIKE 'wikidata_%'`) | Clears auto aliases; primary names untouched |
| L3 | `DROP TABLE attraction_aliases` (+ migration down) | Schema back to pre-feature |

Migrations must ship with a documented down path for the new table. Import must not run inside a transaction that mutates `attractions`.

## Evaluation

Reuse the itinerary name list under `docs/data/lookup-eval-names.txt` (or successor).

Report separately from old fuzzy catalog hit rate:

- **unique_hit_rate:** share of unique queries with exactly one resolved QID.
- **ambiguous_rate:** share with 2+ QIDs (counted as intentional misses).
- **miss_rate:** zero QIDs.
- Spot-check samples for wrong QID (target: none in sampled unique hits).

Success for this phase: unique hits rise vs exact-only baseline on primary names, without introducing known false uniques in spot checks. Do not optimize for fuzzy-style recall.

## Testing

- Unit: normalizer; resolve ranking/selection when 0 / 1 / N QIDs.
- Integration (when MySQL available): migrate aliases table; insert fixture aliases; resolve exact / ambiguous / miss.
- Import dry-run smoke on a tiny QID fixture (mock HTTP if needed).

## Implementation sketch (for planning)

1. DDL in `src/schema.ts` + migrate.
2. Shared `normalizeAttractionQuery` helper.
3. `services/resolve.ts` + `routes/resolve.ts` mounted near lookup.
4. Wikidata alias import script + npm script.
5. Eval script mode or sibling script for resolve metrics.
6. README note: resolve vs lookup; rollback levels; admin UI search unchanged.
7. Do not modify `public/` for resolve.

## Open decisions locked by this spec

- Multi-QID → treat as miss (no candidate list in v1).
- Old lookup fuzzy path unchanged this phase.
- Admin frontend search/filter behavior and `public/` assets unchanged this phase.
- Images not returned by resolve.
- Alias ingestion is automated Wikidata; `manual` source reserved for rare overrides later, not the bulk path.
