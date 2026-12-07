# Lookup shared search + local logging (test phase)

**Date:** 2026-12-07  
**Status:** Approved for planning  
**Source:** `docs/task159.md`  
**Goal:** Make `GET /api/v1/lookup` use the same attraction-name retrieval strategy as admin homepage search, strip images for the current retrieval-only test phase, and append local JSONL logs (with size-based rotation) so itinerary-side queries can be analyzed as `ok` / `miss` / `ambiguous`.

## Context

Two name-entry points exist today and diverge:

| Surface | Path | Strategy today |
|---------|------|----------------|
| Admin `#search` | `GET /api/attractions?q=` | `normalizeAttractionQuery` + `alias_norm` exact **or** primary-name `LIKE %q%`; exact hits ranked first, then `tour_score` |
| External lookup | `GET /api/v1/lookup?name=` | Primary `name_zh` / `name_en` equality / `LIKE` only; ranks in-process; loads `confirmed` images + signed URLs |

Callers under test (itinerary LLM → English name → this service) need catalog hit quality first. Confirmed images are near zero; image fetch and OSS URLs are noise for this phase.

An earlier precision-only design (`docs/superpowers/specs/2026-12-04-precision-attraction-resolve-design.md` → `/api/v1/resolve`) remains a future option. **This phase does not implement resolve.** Lookup test behavior is defined by this document.

## Requirements

- **One shared retrieval strategy** for admin `q=` matching and lookup `name=`, so strategy changes can be A/B’d from one place.
- **Lookup query param:** only `name`; other list dimensions default to “all” (no filter / geo / tier required).
- **No images in lookup** this phase: do not query `attraction_images`, do not call `readableUrl` / OSS.
- **Local file logging** of lookup traffic only (not admin UI typing).
- **Match classification for logs (and response):** exactly one attraction → `ok`; zero → `miss`; two or more → `ambiguous`.
- **Log basics:** enough fields to replay and aggregate later; rotate to a new file when the current file grows too large.
- **Admin UI unchanged** in UX; admin search must keep working; admin queries are **not** written to lookup stats logs.

## Non-goals

- Persisting query history in MySQL.
- Logging admin `#search` / `GET /api/attractions`.
- Building or returning image payloads from lookup.
- Implementing `/api/v1/resolve` or replacing the resolve design.
- Changing auth, stock import, or confirm/reject flows.

## Approach (chosen)

**Extract a shared name-search core used by attractions list (when `q` present) and by lookup; lookup returns identity-only results + `match_status`; append JSONL under a local directory with size-based file rotation.**

Rejected alternatives:

- Duplicate equivalent SQL only inside `lookup.ts` — drifts from admin search.
- New `/api/v1/resolve` for this test — conflicts with “sync these two interfaces” and the choice to upgrade lookup.
- DB table for query history — deferred; files are enough for early analysis.

## Architecture

```text
Caller (itinerary)          Admin UI
        │                       │
        ▼                       ▼
 GET /api/v1/lookup?name=   GET /api/attractions?q=…
        │                       │
        ▼                       ▼
   routes/lookup            routes/attractions
        │                       │
        └──────────┬────────────┘
                   ▼
        shared name-search core
        (normalize + alias_norm exact
         OR primary LIKE; exact-first order)
                   │
        ┌──────────┴──────────┐
        ▼                     ▼
 lookup: identity         list: pagination,
 results + match_status   filters, image counts
        │
        ▼
 local JSONL writer (best-effort, rotate by size)
```

### Shared name-search core

Responsibilities:

1. Trim input; compute `name_norm` via existing `normalizeAttractionQuery`.
2. Match attractions where:
   - `name_zh LIKE %q%` OR `name_en LIKE %q%`, **or**
   - `wikidata_qid` in aliases with `alias_norm = name_norm` (when `name_norm` is non-empty).
3. Order: primary-name exact or alias_norm exact first, then `tour_score DESC`, then `wikidata_qid ASC`.

Admin list continues to apply `filter` / continent / country / `tier` / pagination **around** this core when those params are set. Lookup invokes the core with name only (no extra filters).

Implementation may live as helpers extracted from `services/attractions.ts` (preferred) or a small dedicated module imported by both attractions list builders and lookup—so long as there is a single SQL/match definition.

### Lookup API (test phase)

`GET /api/v1/lookup?name=`

- Missing/blank `name` → `400` `{ error: { code: "VALIDATION", message: "…" } }` (unchanged style). **Do not** write a normal retrieval log line for validation failures (avoid polluting analysis).
- Otherwise `200`:

```json
{
  "results": [
    {
      "wikidata_qid": "Q243",
      "name_zh": "埃菲尔铁塔",
      "name_en": "Eiffel Tower"
    }
  ],
  "match_status": "ok"
}
```

Rules:

- `results` items are identity only — **no `images` field**.
- Cap returned rows at **5** (same practical cap as current lookup ranking).
- `match_status`:
  - `ok` — exactly one matching attraction (before or after cap must be consistent: classify on **pre-cap** distinct attraction count so a true multi-hit is never labeled `ok` after slicing).
  - `miss` — zero matches.
  - `ambiguous` — two or more matches.
- On `miss` / `ambiguous`, still return whatever `results` slice is available (empty or up to 5) so humans can inspect collisions; HTTP stays `200`.
- Do not query images or OSS on this path.

### Local logging

**Directory:** default `logs/lookup/` (override with `LOOKUP_LOG_DIR`).  
**Filename:** `lookup-YYYYMMDD-NNN.jsonl` (UTC or local server date—pick one and document in README; prefer **UTC** date in the filename for consistency across hosts).  
**Rotation:** when the active file size would exceed `LOOKUP_LOG_MAX_BYTES` (default **10 MiB**), open the next `NNN` for that date.  
**Format:** JSON Lines, one object per successful-entry lookup attempt (including DB errors after the handler started, if logged).

**Fields (required unless noted):**

| Field | Meaning |
|-------|---------|
| `ts` | ISO-8601 timestamp |
| `name` | Raw query string |
| `name_norm` | Normalized query (may be `""`) |
| `match_status` | `ok` \| `miss` \| `ambiguous` (or omit / use with `error` on hard failures) |
| `result_count` | Distinct match count **before** the 5-row response cap |
| `qids` | QIDs actually returned in `results` (≤5) |
| `duration_ms` | Handler/search elapsed time |
| `error` | Optional short message on search/logging-adjacent failures |

Example:

```json
{"ts":"2026-12-07T06:00:00.000Z","name":"The Eiffel Tower","name_norm":"eiffel tower","match_status":"ok","result_count":1,"qids":["Q243"],"duration_ms":12}
```

**Write semantics:**

- Ensure log directory exists (`mkdir -p`) before append.
- Best-effort: disk/permission failures must not fail the HTTP response; may log to stderr.
- Admin list / `#search` never writes these files.

Ensure `logs/` (or `logs/lookup/`) is gitignored if not already.

## Error handling

| Case | HTTP | Log |
|------|------|-----|
| Missing/blank `name` | 400 VALIDATION | No retrieval log line |
| DB/search throws | Existing errorHandler JSON | Best-effort line with `error` if feasible |
| Log I/O failure | Lookup still 200/error as above | stderr only |

## Testing

- Unit: shared match ordering / `match_status` for 0, 1, ≥2; normalizer still aligns with `alias_norm`.
- Unit: JSONL writer rotation (mock fs or temp dir + tiny `LOOKUP_LOG_MAX_BYTES`).
- Unit/route: lookup response has `match_status`, no `images`, no image SQL.
- Regression: attractions list `q=` still generates alias-aware SQL (existing tests remain green).
- No requirement for e2e to fill multi-megabyte logs.

## Documentation

- README: lookup test-phase behavior (no images; shared strategy with admin `q=`; `logs/lookup/` + env knobs; `match_status` meanings).
- Note relationship to resolve design: unresolved / not implemented this phase; this spec governs lookup for retrieval testing.

## Rollback

- Revert the lookup service/route commit(s): old fuzzy+images behavior returns.
- Delete or ignore local `logs/lookup/` files; no DB migration required for logging.
- Shared-core extraction should remain behavior-compatible for admin list if left in place, or revert together if needed.

## Open decisions locked by this spec

- Upgrade existing `/api/v1/lookup` (not a new resolve endpoint).
- Full admin strategy: alias exact **and** primary `LIKE` (not exact-only).
- Success for analysis = exactly one attraction; miss / ambiguous otherwise.
- Logs = local rotated JSONL only; lookup traffic only.
- Images shielded on lookup for this test phase.
- `match_status` on HTTP body; candidates still returned when ambiguous.
- Classify `match_status` / `result_count` using **pre-cap** match count; `qids` reflect post-cap response.
