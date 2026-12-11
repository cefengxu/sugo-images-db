# Lookup optional `name_zh` logging

**Date:** 2026-12-11  
**Status:** Approved for planning  
**Source:** `docs/task161.md` + brainstorming  
**Goal:** Accept an optional Chinese attraction name on `GET /api/v1/lookup`, persist it on `lookup_query_logs`, and show it on `/lookup-logs.html` — without changing match behavior.

## Context

External callers (tripgen / itinerary) hit `GET /api/v1/lookup?name=` for **identity lookup**: resolve an attraction name to `wikidata_qid` + zh/en labels and classify `ok` / `miss` / `ambiguous`. Every non-blank query is best-effort inserted into `lookup_query_logs` and browsable at `/lookup-logs.html`.

Today the log stores a single `name` / `name_norm` (the match input, typically English). Callers also have a Chinese label that is useful for ops review but must **not** drive matching.

Admin homepage search (`GET /api/attractions?q=`) shares the name-search core but does **not** write lookup logs. The path name “lookup” means external identity retrieval, not “shared with every search surface.”

## Product decisions

| Topic | Decision |
|-------|----------|
| HTTP method | Keep **GET** (idempotent read; `name_zh` is optional side metadata) |
| Match input | Only existing required `name` |
| Chinese param | Optional query `name_zh`; blank/omitted → treat as absent |
| Log storage | New nullable column `lookup_query_logs.name_zh` |
| Viewer | Show `name_zh` on `/lookup-logs.html` |
| Normalization | No `name_zh_norm` |
| History | Existing rows stay NULL; no backfill |

## Requirements

- `GET /api/v1/lookup` accepts optional `name_zh` alongside required `name`.
- Matching, ranking, `match_status`, and response shape stay unchanged vs `name`-only calls.
- On each logged lookup (success and caught-error paths), persist trimmed `name_zh` or NULL.
- Blank `name` still skips DB work and logging (even if `name_zh` is present).
- `GET /api/lookup-logs` items include `name_zh` (nullable).
- `/lookup-logs.html` displays a Chinese-name column.
- Schema + migrate path so both fresh installs and existing DBs get the column.

## Non-goals

- Using `name_zh` in `nameSearch` / SQL matching.
- Switching lookup to POST (or dual GET+POST).
- Making `name_zh` required.
- Renaming log column `name` → `name_en`.
- Storing normalized Chinese, filtering logs by `name_zh`, or backfilling old rows.
- Changing `country`, summary rates, DELETE, or admin `#search` logging.

## Approach (chosen)

**Add nullable `name_zh` column + optional GET query param + pass-through on insert + viewer column.**

Rejected:

- Rename `name` → `name_en` for symmetry — breaks log API / import / UI for little gain.
- Pack Chinese into `name` or a JSON blob — hurts replay clarity and display.

## Architecture

```text
Caller ──► GET /api/v1/lookup?name=<en>&name_zh=<zh可选>
              │
              ▼
         routes/lookup
              │ validate name required
              │ name_zh = trim; empty → undefined
              ▼
         lookupByName(name, { name_zh? })
              │
              ├─► nameSearch(name only) → results + match_status
              └─► INSERT lookup_query_logs (…, name_zh) best-effort

Browser ──► /lookup-logs.html
              │
              ▼
         GET /api/lookup-logs → items[].name_zh
```

## Schema

Extend `lookup_query_logs`:

| Column | Type | Notes |
|--------|------|--------|
| `name_zh` | `VARCHAR(512) NULL` | Caller-supplied Chinese label; NULL if omitted/blank |

- Update `CREATE TABLE` in `src/schema.ts`.
- Migrate existing DBs with additive `ALTER TABLE … ADD COLUMN` (or equivalent “add if missing”) so deploys without rebuild-from-scratch still work.
- No new index.

## Write path

- `routes/lookup.ts`: keep `name` required; parse optional `name_zh`.
- Thread `name_zh` into `lookupByName` / `insertLookupQueryLog` on both success and error log branches.
- Insert semantics: omit/blank → SQL NULL; otherwise trim and truncate to 512 chars before bind (same spirit as truncated `error`).
- `npm run import:lookup-logs` leaves `name_zh` NULL (legacy JSONL has no field).
- Best-effort insert failure behavior unchanged (stderr + swallow).

## Read path / UI

- `listLookupQueryLogs` SELECT and response mapping include `name_zh`.
- `public/lookup-logs.js` (+ HTML header if present): add a column for 中文名 next to the existing query name; empty cell when null.
- Summary, pagination, and DELETE unchanged.

## Testing

- Unit/route: with `name_zh` → INSERT binds the value; without / whitespace-only → NULL; match output identical to `name`-only.
- List API returns `name_zh`.
- Blank `name` → no insert even if `name_zh` set.

## Docs

- README lookup section: document optional `name_zh`; note it is log-only and does not affect matching.
- Clarify GET remains the external identity-lookup contract.

## Open questions

None — resolved in brainstorming (role = log-only; optional; GET; param name `name_zh`).
