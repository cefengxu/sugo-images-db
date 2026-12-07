# Lookup query logs in MySQL + viewer page

**Date:** 2026-12-07  
**Status:** Approved for planning  
**Source:** brainstorming session; extends / supersedes the “local JSONL only” part of `2026-12-07-lookup-shared-search-logging-design.md`  
**Goal:** Persist every non-blank `GET /api/v1/lookup` query into a MySQL table (replacing JSONL), import existing `logs/lookup/*.jsonl`, and ship a standalone paginated viewer with whole-table hit-rate summary. Reserve a nullable `country` column for later backfill (not supplied by lookup).

## Context

Lookup already classifies matches as `ok` / `miss` / `ambiguous` and appends JSONL under `logs/lookup/` via `LookupLogWriter`. That is enough for early analysis but awkward for day-to-day inspection (命中率、翻页扫 miss).

Chosen product decisions:

| Topic | Decision |
|-------|----------|
| File vs DB | **DB only** — stop writing JSONL |
| Viewer | Standalone `public/lookup-logs.html` (not embedded in calibration UI) |
| Summary | Detail table + top summary (counts + rates for ok/miss/ambiguous) |
| Import | All `logs/lookup/*.jsonl` |
| Write failure | Best-effort for now (stderr + swallow); may tighten later |
| `country` | Column exists, always NULL from lookup; no API param |

## Requirements

- On each non-blank lookup, insert one row into `lookup_query_logs` with the same semantic fields as today’s JSONL (`ts` → `queried_at`, `name`, `name_norm`, `match_status`, `result_count`, `qids`, `duration_ms`, optional `error`).
- Do not accept or write `country` from lookup; leave NULL for future backfill.
- Replace JSONL as the primary log sink (no dual-write).
- Read API returns paginated rows plus **whole-table** summary rates.
- Standalone static page lists rows with pagination and shows summary.
- One-shot import of existing JSONL files into the table.
- Blank `name` still does no DB work and no log row (unchanged).

## Non-goals

- Filtering by status / time / country on the API or page.
- Summary scoped to the current page or a filtered subset.
- Edit / backfill UI or API for `country`.
- Dual-write or continued JSONL rotation.
- Making DB write failures fail the lookup response (strict mode later).
- Auth changes; embedding the viewer into the main calibration chrome.
- Changing name-match strategy or restoring images on lookup.

## Approach (chosen)

**New table + replace file writer with best-effort INSERT + `GET /api/lookup-logs` + `public/lookup-logs.html` + `npm run import:lookup-logs`.**

Rejected:

- Keep JSONL only / SQL-only inspection — fails “方便看”.
- Embed in admin workspace — user chose a separate page.
- Strict write path now — deferred; start best-effort like JSONL.

## Architecture

```text
Caller ──► GET /api/v1/lookup?name=
              │
              ▼
         lookupByName
              │
              ├─► name search (unchanged)
              └─► INSERT lookup_query_logs (best-effort; country NULL)

Browser ──► /lookup-logs.html
              │
              ▼
         GET /api/lookup-logs?page=&pageSize=
              │
              ├─► COUNT + GROUP BY match_status  → summary
              └─► SELECT … ORDER BY queried_at DESC, id DESC LIMIT/OFFSET → items

One-shot: npm run import:lookup-logs
              │
              ▼
         read logs/lookup/*.jsonl → INSERT rows (country NULL)
```

### Table `lookup_query_logs`

| Column | Type | Notes |
|--------|------|--------|
| `id` | BIGINT UNSIGNED AI PK | |
| `queried_at` | DATETIME(3) NOT NULL | From log `ts` / request time |
| `name` | VARCHAR(512) NOT NULL | Raw query |
| `name_norm` | VARCHAR(512) NOT NULL | Normalized |
| `match_status` | ENUM('ok','miss','ambiguous') NOT NULL | |
| `result_count` | INT UNSIGNED NOT NULL | Pre-cap count |
| `qids` | JSON NOT NULL | e.g. `["Q243"]` |
| `duration_ms` | INT UNSIGNED NOT NULL | |
| `error` | VARCHAR(512) NULL | Truncated on exception path |
| `country` | VARCHAR(128) NULL | Reserved; lookup never sets |
| `created_at` | TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP | Insert wall time |

Indexes: `KEY idx_lookup_logs_queried_at (queried_at)`, `KEY idx_lookup_logs_match_status (match_status)`.

DDL lives in `src/schema.ts`; `npm run migrate` creates the table like other schema objects.

### Write path

- Add `src/services/lookupQueryLogs.ts` with best-effort `insertLookupQueryLog` (and the list/summary query used by the read API).
- `lookupByName` calls insert on success and on caught error paths; then return / rethrow as today.
- Insert failures: `console.error` and swallow — lookup HTTP success/error behavior unchanged.
- Remove `LookupLogWriter` / file JSONL path and delete unused `LOOKUP_LOG_DIR` / `LOOKUP_LOG_MAX_BYTES` from config and `.env.example`; README states logging is DB-backed.

### Read API

`GET /api/lookup-logs?page=1&pageSize=50`

- Mount under `/api/lookup-logs` in `createApp` (alongside other admin-oriented APIs).
- `page` default 1 (≥1); `pageSize` default 50, max 200.
- Order: `queried_at DESC, id DESC`.
- Response:

```json
{
  "summary": {
    "total": 153,
    "ok": 40,
    "miss": 100,
    "ambiguous": 13,
    "ok_rate": 0.261,
    "miss_rate": 0.654,
    "ambiguous_rate": 0.085
  },
  "page": 1,
  "pageSize": 50,
  "total": 153,
  "items": [
    {
      "id": 1,
      "queried_at": "2026-12-07T06:32:19.835Z",
      "name": "The Eiffel Tower",
      "name_norm": "eiffel tower",
      "match_status": "ok",
      "result_count": 1,
      "qids": ["Q243"],
      "duration_ms": 233,
      "error": null,
      "country": null
    }
  ]
}
```

- Rates: `status_count / total` when `total > 0`, else `0`. Round to **3 decimal places** (e.g. `0.261`); cover in tests.
- `summary` is always whole-table (no filters this phase).
- No auth beyond existing `optionalAuth` posture (writes elsewhere already unenforced).

### Viewer page

- `public/lookup-logs.html` (+ thin JS, reuse admin CSS tokens where practical).
- Top: summary strip (total + ok/miss/ambiguous counts and percentages).
- Table columns: `queried_at`, `name`, `name_norm`, `match_status`, `result_count`, `qids`, `duration_ms`, `error`, `country`.
- Footer: prev/next + page indicator; fetches `/api/lookup-logs`.
- No filter controls; no country editor.
- Calibration `index.html` need not link here unless requested later.

### Import script

- `npm run import:lookup-logs` → `tsx scripts/import-lookup-logs.ts`
- Default input: all `*.jsonl` under `logs/lookup/` (sorted by filename).
- Map each line’s fields into the table; `country` always NULL; tolerate optional `error`.
- Malformed / incomplete lines: skip and count.
- Append-only: re-running duplicates rows. Document “run once in prod”; support `--dry-run` for counts without insert.
- Print: files read, inserted, skipped.

### Testing

- Insert helper maps fields correctly; swallows DB errors without throwing.
- List API: pagination bounds, summary rates, empty table.
- Lookup path: non-blank query inserts a row; blank query does not; insert failure still returns lookup payload.
- Import: sample JSONL dry-run / insert assertions.

### Docs / cleanup

- README: document table purpose, viewer URL, import command; note JSONL logging superseded.
- Prior design’s “Non-goals: Persisting query history in MySQL” is superseded by this document for that bullet only; shared search behavior remains as already implemented.

## Success criteria

1. Non-blank lookup produces one `lookup_query_logs` row (including miss and error paths).
2. `/lookup-logs.html` paginates detail and shows whole-table hit rates.
3. Existing `logs/lookup/*.jsonl` can be imported in one command.
4. Lookup API surface stays `name` only; `country` never appears as a query/body param.
