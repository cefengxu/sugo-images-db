# Lookup Query Logs DB + Viewer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace lookup JSONL logging with a MySQL `lookup_query_logs` table (nullable `country` reserved), expose a paginated read API with whole-table hit-rate summary, ship `/lookup-logs.html`, and import existing `logs/lookup/*.jsonl`.

**Architecture:** Add `src/services/lookupQueryLogs.ts` for best-effort INSERT + list/summary. Wire `lookupByName` to insert instead of `LookupLogWriter`. Mount `GET /api/lookup-logs`. Standalone static viewer. One-shot `npm run import:lookup-logs`. Delete file-logger config and module.

**Tech Stack:** Express + TypeScript, mysql2 pool, Vitest (mock `pool` for unit tests), vanilla `public/` HTML/JS, `tsx` scripts.

**Spec:** `docs/superpowers/specs/2026-12-07-lookup-query-logs-db-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `src/schema.ts` | DDL for `lookup_query_logs` |
| `src/services/lookupQueryLogs.ts` | Types, `insertLookupQueryLog`, `buildLookupLogSummary`, `listLookupQueryLogs`, JSONL line parse helper for import |
| `src/services/lookup.ts` | Call insert; drop file writer |
| `src/routes/lookupLogs.ts` | `GET /` → list API |
| `src/app.ts` | Mount `/api/lookup-logs` |
| `scripts/import-lookup-logs.ts` | Import `logs/lookup/*.jsonl` |
| `public/lookup-logs.html` | Viewer page |
| `public/lookup-logs.js` | Fetch + render summary/table/pagination |
| `src/config.ts`, `.env.example`, `README.md` | Remove JSONL config; document DB logs + viewer + import |
| Delete: `src/services/lookupLog.ts`, `tests/lookup-log.test.ts` | File logger retired |
| Tests: `tests/migrate-sql.test.ts`, `tests/lookup-query-logs.test.ts`, `tests/lookup.test.ts` (extend if needed) | Schema + service coverage |

---

### Task 1: Schema DDL

**Files:**
- Modify: `src/schema.ts`
- Modify: `tests/migrate-sql.test.ts`

- [ ] **Step 1: Write the failing schema assertion**

Append to `tests/migrate-sql.test.ts`:

```typescript
  it('creates lookup_query_logs', () => {
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS lookup_query_logs/i);
    expect(SCHEMA_SQL).toMatch(/queried_at DATETIME\(3\) NOT NULL/);
    expect(SCHEMA_SQL).toMatch(/match_status ENUM\('ok','miss','ambiguous'\) NOT NULL/);
    expect(SCHEMA_SQL).toMatch(/\bcountry VARCHAR\(128\) NULL/);
    expect(SCHEMA_SQL).toMatch(/idx_lookup_logs_queried_at/);
    expect(SCHEMA_SQL).toMatch(/idx_lookup_logs_match_status/);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: FAIL — `lookup_query_logs` not in `SCHEMA_SQL`

- [ ] **Step 3: Add DDL to `src/schema.ts`**

Append before the closing backtick of `SCHEMA_SQL` (after `attraction_aliases` table, still inside the template string; keep statement separators as `;`):

```sql
CREATE TABLE IF NOT EXISTS lookup_query_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  queried_at DATETIME(3) NOT NULL,
  name VARCHAR(512) NOT NULL,
  name_norm VARCHAR(512) NOT NULL,
  match_status ENUM('ok','miss','ambiguous') NOT NULL,
  result_count INT UNSIGNED NOT NULL,
  qids JSON NOT NULL,
  duration_ms INT UNSIGNED NOT NULL,
  error VARCHAR(512) NULL,
  country VARCHAR(128) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lookup_logs_queried_at (queried_at),
  KEY idx_lookup_logs_match_status (match_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/schema.ts tests/migrate-sql.test.ts
git commit -m "$(cat <<'EOF'
feat(schema): add lookup_query_logs table

EOF
)"
```

---

### Task 2: `lookupQueryLogs` insert + summary helpers

**Files:**
- Create: `src/services/lookupQueryLogs.ts`
- Create: `tests/lookup-query-logs.test.ts`

- [ ] **Step 1: Write failing unit tests**

Create `tests/lookup-query-logs.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { query } = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../src/db.js', () => ({
  pool: {
    query: (...args: unknown[]) => query(...args),
  },
}));

describe('buildLookupLogSummary', () => {
  it('computes rates to 3 decimals; zero total → 0 rates', async () => {
    const { buildLookupLogSummary } = await import('../src/services/lookupQueryLogs.js');
    expect(buildLookupLogSummary({ ok: 40, miss: 100, ambiguous: 13 })).toEqual({
      total: 153,
      ok: 40,
      miss: 100,
      ambiguous: 13,
      ok_rate: 0.261,
      miss_rate: 0.654,
      ambiguous_rate: 0.085,
    });
    expect(buildLookupLogSummary({ ok: 0, miss: 0, ambiguous: 0 })).toEqual({
      total: 0,
      ok: 0,
      miss: 0,
      ambiguous: 0,
      ok_rate: 0,
      miss_rate: 0,
      ambiguous_rate: 0,
    });
  });
});

describe('insertLookupQueryLog', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('inserts without country column value', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await insertLookupQueryLog({
      queried_at: new Date('2026-12-07T06:32:19.835Z'),
      name: 'The Eiffel Tower',
      name_norm: 'eiffel tower',
      match_status: 'ok',
      result_count: 1,
      qids: ['Q243'],
      duration_ms: 233,
      error: null,
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(sql).toMatch(/INSERT INTO lookup_query_logs/i);
    expect(sql).not.toMatch(/\bcountry\b/i);
    expect(params.name).toBe('The Eiffel Tower');
    expect(params.qids).toBe(JSON.stringify(['Q243']));
    expect(params.error).toBeNull();
  });

  it('swallows DB errors (best-effort)', async () => {
    query.mockRejectedValueOnce(new Error('db down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(
      insertLookupQueryLog({
        queried_at: new Date('2026-12-07T06:00:00.000Z'),
        name: 'x',
        name_norm: 'x',
        match_status: 'miss',
        result_count: 0,
        qids: [],
        duration_ms: 1,
        error: null,
      }),
    ).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: FAIL — module / exports missing

- [ ] **Step 3: Implement `src/services/lookupQueryLogs.ts` (insert + summary)**

```typescript
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import type { MatchStatus } from './nameSearch.js';

export type LookupQueryLogInput = {
  queried_at: Date;
  name: string;
  name_norm: string;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
};

export type LookupLogSummary = {
  total: number;
  ok: number;
  miss: number;
  ambiguous: number;
  ok_rate: number;
  miss_rate: number;
  ambiguous_rate: number;
};

export type LookupQueryLogRow = {
  id: number;
  queried_at: string;
  name: string;
  name_norm: string;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
  country: string | null;
};

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function buildLookupLogSummary(counts: {
  ok: number;
  miss: number;
  ambiguous: number;
}): LookupLogSummary {
  const ok = counts.ok || 0;
  const miss = counts.miss || 0;
  const ambiguous = counts.ambiguous || 0;
  const total = ok + miss + ambiguous;
  if (total === 0) {
    return { total: 0, ok: 0, miss: 0, ambiguous: 0, ok_rate: 0, miss_rate: 0, ambiguous_rate: 0 };
  }
  return {
    total,
    ok,
    miss,
    ambiguous,
    ok_rate: round3(ok / total),
    miss_rate: round3(miss / total),
    ambiguous_rate: round3(ambiguous / total),
  };
}

export async function insertLookupQueryLog(entry: LookupQueryLogInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO lookup_query_logs
        (queried_at, name, name_norm, match_status, result_count, qids, duration_ms, error)
       VALUES
        (:queried_at, :name, :name_norm, :match_status, :result_count, CAST(:qids AS JSON), :duration_ms, :error)`,
      {
        queried_at: entry.queried_at,
        name: entry.name,
        name_norm: entry.name_norm,
        match_status: entry.match_status,
        result_count: entry.result_count,
        qids: JSON.stringify(entry.qids),
        duration_ms: entry.duration_ms,
        error: entry.error,
      },
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[lookup-query-logs] insert failed', err);
  }
}
```

(Leave `listLookupQueryLogs` / parse helpers for later tasks; tests above only need insert + summary.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/lookupQueryLogs.ts tests/lookup-query-logs.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): add DB insert helper for query logs

EOF
)"
```

---

### Task 3: Wire lookup to DB; remove JSONL writer

**Files:**
- Modify: `src/services/lookup.ts`
- Delete: `src/services/lookupLog.ts`
- Delete: `tests/lookup-log.test.ts`
- Modify: `src/config.ts`
- Modify: `.env.example`
- Optionally extend: `tests/lookup.test.ts` (pure helpers already covered; add mocked insert path if desired)

- [ ] **Step 1: Write failing test for lookup insert wiring**

Append to `tests/lookup-query-logs.test.ts` (or create a focused block in same file) a test that mocks DB for search + insert. Prefer a dedicated describe that dynamically imports `lookupByName` with mocked `pool.query` sequencing:

```typescript
describe('lookupByName persists to DB', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('inserts a miss row after empty search', async () => {
    // COUNT(*) → 0, then INSERT
    query
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { lookupByName } = await import('../src/services/lookup.js');
    const out = await lookupByName('Unknown Place XYZ');
    expect(out.match_status).toBe('miss');
    expect(query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO lookup_query_logs'))).toBe(
      true,
    );
  });

  it('still returns result when insert fails', async () => {
    query
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockRejectedValueOnce(new Error('insert boom'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { lookupByName } = await import('../src/services/lookup.js');
    const out = await lookupByName('Unknown Place XYZ');
    expect(out.match_status).toBe('miss');
    errSpy.mockRestore();
  });
});
```

Note: blank-name early return must still skip insert — optional third test:

```typescript
  it('does not insert for blank name', async () => {
    const { lookupByName } = await import('../src/services/lookup.js');
    await lookupByName('   ');
    expect(query).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run tests — expect fail** (still uses file writer / no INSERT)

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: FAIL on INSERT assertion

- [ ] **Step 3: Rewrite `src/services/lookup.ts` logging**

Replace file-writer imports/usage with:

```typescript
import { insertLookupQueryLog } from './lookupQueryLogs.js';
```

Remove `LookupLogWriter`, `defaultWriter`, and `opts?.logWriter`.

After computing success entry fields (and on error path), call:

```typescript
await insertLookupQueryLog({
  queried_at: new Date(),
  name: parts.q,
  name_norm: parts.qNorm,
  match_status,
  result_count,
  qids,
  duration_ms: Date.now() - started,
  error: null, // or message.slice(0, 500) on error path
});
```

Keep blank-query early return unchanged (no insert).

Remove unused `config` import if it was only for log dir.

- [ ] **Step 4: Delete file logger + config keys**

- Delete `src/services/lookupLog.ts`
- Delete `tests/lookup-log.test.ts`
- Remove `lookupLogDir` / `lookupLogMaxBytes` from `src/config.ts`
- Remove `LOOKUP_LOG_DIR` / `LOOKUP_LOG_MAX_BYTES` from `.env.example`

- [ ] **Step 5: Run tests**

Run:

```bash
npx vitest run tests/lookup-query-logs.test.ts tests/lookup.test.ts
npm run typecheck
```

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/services/lookup.ts src/config.ts .env.example \
  tests/lookup-query-logs.test.ts
git rm -f src/services/lookupLog.ts tests/lookup-log.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): persist query logs to MySQL instead of JSONL

EOF
)"
```

---

### Task 4: List API service (`listLookupQueryLogs`)

**Files:**
- Modify: `src/services/lookupQueryLogs.ts`
- Modify: `tests/lookup-query-logs.test.ts`

- [ ] **Step 1: Add failing list tests**

```typescript
describe('listLookupQueryLogs', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('returns summary + page items; clamps pageSize', async () => {
    query
      .mockResolvedValueOnce([
        [
          { match_status: 'ok', cnt: 2 },
          { match_status: 'miss', cnt: 1 },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 2,
            queried_at: new Date('2026-12-07T07:00:00.000Z'),
            name: 'B',
            name_norm: 'b',
            match_status: 'ok',
            result_count: 1,
            qids: ['Q2'],
            duration_ms: 10,
            error: null,
            country: null,
          },
        ],
      ]);
    const { listLookupQueryLogs } = await import('../src/services/lookupQueryLogs.js');
    const out = await listLookupQueryLogs({ page: 1, pageSize: 999 });
    expect(out.pageSize).toBe(200);
    expect(out.page).toBe(1);
    expect(out.total).toBe(3);
    expect(out.summary.ok).toBe(2);
    expect(out.summary.miss).toBe(1);
    expect(out.summary.ok_rate).toBe(0.667);
    expect(out.items).toHaveLength(1);
    expect(out.items[0].queried_at).toBe('2026-12-07T07:00:00.000Z');
    expect(out.items[0].qids).toEqual(['Q2']);
    const [, listParams] = query.mock.calls[1] as [string, Record<string, unknown>];
    expect(listParams.limit).toBe(200);
    expect(listParams.offset).toBe(0);
  });
});
```

- [ ] **Step 2: Run — expect fail**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: FAIL — `listLookupQueryLogs` missing

- [ ] **Step 3: Implement list + row mapping in `lookupQueryLogs.ts`**

Append:

```typescript
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

function parseQids(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const s = String(value ?? '');
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

export async function listLookupQueryLogs(opts?: {
  page?: number;
  pageSize?: number;
}): Promise<{
  summary: LookupLogSummary;
  page: number;
  pageSize: number;
  total: number;
  items: LookupQueryLogRow[];
}> {
  const page = Math.max(1, Number(opts?.page) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(opts?.pageSize) || DEFAULT_PAGE_SIZE),
  );
  const offset = (page - 1) * pageSize;

  const [statusRows] = await pool.query<RowDataPacket[]>(
    `SELECT match_status, COUNT(*) AS cnt FROM lookup_query_logs GROUP BY match_status`,
  );
  const counts = { ok: 0, miss: 0, ambiguous: 0 };
  for (const r of statusRows as RowDataPacket[]) {
    const k = String(r.match_status) as MatchStatus;
    if (k === 'ok' || k === 'miss' || k === 'ambiguous') {
      counts[k] = Number(r.cnt) || 0;
    }
  }
  const summary = buildLookupLogSummary(counts);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, queried_at, name, name_norm, match_status, result_count, qids,
            duration_ms, error, country
     FROM lookup_query_logs
     ORDER BY queried_at DESC, id DESC
     LIMIT :limit OFFSET :offset`,
    { limit: pageSize, offset },
  );

  const items: LookupQueryLogRow[] = (rows as RowDataPacket[]).map((r) => ({
    id: Number(r.id),
    queried_at: toIso(r.queried_at),
    name: String(r.name),
    name_norm: String(r.name_norm),
    match_status: r.match_status as MatchStatus,
    result_count: Number(r.result_count) || 0,
    qids: parseQids(r.qids),
    duration_ms: Number(r.duration_ms) || 0,
    error: r.error == null ? null : String(r.error),
    country: r.country == null ? null : String(r.country),
  }));

  return { summary, page, pageSize, total: summary.total, items };
}
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/lookupQueryLogs.ts tests/lookup-query-logs.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): list query logs with hit-rate summary

EOF
)"
```

---

### Task 5: Route + app mount

**Files:**
- Create: `src/routes/lookupLogs.ts`
- Modify: `src/app.ts`
- Create or extend: `tests/lookup-logs-route.test.ts` (supertest + mocked service, or mock pool)

Prefer mocking the service for a thin route test:

- [ ] **Step 1: Write failing route test**

Create `tests/lookup-logs-route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

const listLookupQueryLogs = vi.fn();

vi.mock('../src/services/lookupQueryLogs.js', () => ({
  listLookupQueryLogs: (...a: unknown[]) => listLookupQueryLogs(...a),
}));

describe('GET /api/lookup-logs', () => {
  beforeEach(() => {
    listLookupQueryLogs.mockReset();
    vi.resetModules();
  });

  it('returns payload from service', async () => {
    listLookupQueryLogs.mockResolvedValueOnce({
      summary: {
        total: 1,
        ok: 1,
        miss: 0,
        ambiguous: 0,
        ok_rate: 1,
        miss_rate: 0,
        ambiguous_rate: 0,
      },
      page: 1,
      pageSize: 50,
      total: 1,
      items: [],
    });
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).get('/api/lookup-logs').query({ page: 1, pageSize: 50 });
    expect(res.status).toBe(200);
    expect(res.body.summary.total).toBe(1);
    expect(listLookupQueryLogs).toHaveBeenCalledWith({ page: 1, pageSize: 50 });
  });
});
```

- [ ] **Step 2: Run — expect fail** (404)

Run: `npx vitest run tests/lookup-logs-route.test.ts`

Expected: FAIL status not 200

- [ ] **Step 3: Add route and mount**

`src/routes/lookupLogs.ts`:

```typescript
import { Router } from 'express';
import { asyncHandler } from '../errors.js';
import { listLookupQueryLogs } from '../services/lookupQueryLogs.js';

export const lookupLogsRouter = Router();

lookupLogsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = req.query.page != null ? Number(req.query.page) : undefined;
    const pageSize = req.query.pageSize != null ? Number(req.query.pageSize) : undefined;
    const data = await listLookupQueryLogs({ page, pageSize });
    res.json(data);
  }),
);
```

In `src/app.ts`, import and mount **before** error handler:

```typescript
import { lookupLogsRouter } from './routes/lookupLogs.js';
// ...
app.use('/api/lookup-logs', lookupLogsRouter);
```

(Place near other `/api/*` mounts; order relative to lookup is unimportant.)

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/lookup-logs-route.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/lookupLogs.ts src/app.ts tests/lookup-logs-route.test.ts
git commit -m "$(cat <<'EOF'
feat(api): add GET /api/lookup-logs

EOF
)"
```

---

### Task 6: JSONL import script

**Files:**
- Create: `scripts/import-lookup-logs.ts`
- Modify: `package.json` (add script)
- Modify: `src/services/lookupQueryLogs.ts` (add pure `parseLookupLogJsonlLine`)
- Modify: `tests/lookup-query-logs.test.ts`

- [ ] **Step 1: Failing parse tests**

```typescript
describe('parseLookupLogJsonlLine', () => {
  it('maps a valid line; country always null', async () => {
    const { parseLookupLogJsonlLine } = await import('../src/services/lookupQueryLogs.js');
    const row = parseLookupLogJsonlLine(
      JSON.stringify({
        ts: '2026-12-07T06:32:19.835Z',
        name: 'The Eiffel Tower',
        name_norm: 'eiffel tower',
        match_status: 'ok',
        result_count: 1,
        qids: ['Q243'],
        duration_ms: 233,
      }),
    );
    expect(row).toMatchObject({
      name: 'The Eiffel Tower',
      match_status: 'ok',
      qids: ['Q243'],
      error: null,
    });
    expect(row?.queried_at.toISOString()).toBe('2026-12-07T06:32:19.835Z');
  });

  it('returns null for malformed / incomplete lines', async () => {
    const { parseLookupLogJsonlLine } = await import('../src/services/lookupQueryLogs.js');
    expect(parseLookupLogJsonlLine('{')).toBeNull();
    expect(parseLookupLogJsonlLine(JSON.stringify({ name: 'x' }))).toBeNull();
  });
});
```

- [ ] **Step 2: Run — expect fail**

- [ ] **Step 3: Implement parser**

In `lookupQueryLogs.ts`:

```typescript
export function parseLookupLogJsonlLine(line: string): LookupQueryLogInput | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  const name = typeof obj.name === 'string' ? obj.name : null;
  const name_norm = typeof obj.name_norm === 'string' ? obj.name_norm : null;
  const match_status = obj.match_status;
  if (!name || !name_norm) return null;
  if (match_status !== 'ok' && match_status !== 'miss' && match_status !== 'ambiguous') return null;
  const ts = typeof obj.ts === 'string' ? new Date(obj.ts) : null;
  if (!ts || Number.isNaN(ts.getTime())) return null;
  const result_count = Number(obj.result_count);
  const duration_ms = Number(obj.duration_ms);
  if (!Number.isFinite(result_count) || !Number.isFinite(duration_ms)) return null;
  const qids = Array.isArray(obj.qids) ? obj.qids.map(String) : [];
  const error =
    obj.error == null || obj.error === ''
      ? null
      : String(obj.error).slice(0, 500);
  return {
    queried_at: ts,
    name,
    name_norm,
    match_status,
    result_count,
    qids,
    duration_ms,
    error,
  };
}
```

- [ ] **Step 4: Implement `scripts/import-lookup-logs.ts`**

```typescript
import fs from 'fs/promises';
import path from 'path';
import { pool } from '../src/db.js';
import { parseLookupLogJsonlLine } from '../src/services/lookupQueryLogs.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const dir = path.resolve('logs/lookup');
  let names: string[] = [];
  try {
    names = (await fs.readdir(dir))
      .filter((n) => n.endsWith('.jsonl'))
      .sort();
  } catch (err) {
    console.error(`cannot read ${dir}`, err);
    process.exit(1);
  }

  let inserted = 0;
  let skipped = 0;
  for (const name of names) {
    const body = await fs.readFile(path.join(dir, name), 'utf8');
    const lines = body.split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      const row = parseLookupLogJsonlLine(line);
      if (!row) {
        skipped += 1;
        continue;
      }
      if (!dryRun) {
        // Throwing INSERT (not best-effort) so import fails loudly on DB errors.
        await pool.query(
          `INSERT INTO lookup_query_logs
            (queried_at, name, name_norm, match_status, result_count, qids, duration_ms, error)
           VALUES
            (:queried_at, :name, :name_norm, :match_status, :result_count, CAST(:qids AS JSON), :duration_ms, :error)`,
          {
            queried_at: row.queried_at,
            name: row.name,
            name_norm: row.name_norm,
            match_status: row.match_status,
            result_count: row.result_count,
            qids: JSON.stringify(row.qids),
            duration_ms: row.duration_ms,
            error: row.error,
          },
        );
      }
      inserted += 1;
    }
  }

  console.log(
    JSON.stringify(
      { dryRun, files: names.length, inserted, skipped, dir },
      null,
      2,
    ),
  );
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
```

Note: import uses **throwing** INSERT (not best-effort) so operators see failures. Do not import unused `insertLookupQueryLog` if using direct `pool.query` — remove that import.

Add to `package.json` scripts:

```json
"import:lookup-logs": "tsx scripts/import-lookup-logs.ts"
```

- [ ] **Step 5: Run unit tests**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: PASS

- [ ] **Step 6: Manual dry-run** (if MySQL available; otherwise skip and note)

```bash
npm run migrate
npm run import:lookup-logs -- --dry-run
```

Expected: prints `files` ≥ 1, `inserted` ≈ line count of JSONL, `skipped` 0 for current sample file.

Then (once): `npm run import:lookup-logs` without dry-run.

- [ ] **Step 7: Commit**

```bash
git add scripts/import-lookup-logs.ts package.json \
  src/services/lookupQueryLogs.ts tests/lookup-query-logs.test.ts
git commit -m "$(cat <<'EOF'
feat(scripts): import lookup JSONL into lookup_query_logs

EOF
)"
```

---

### Task 7: Standalone viewer page

**Files:**
- Create: `public/lookup-logs.html`
- Create: `public/lookup-logs.js`
- Optionally light CSS in HTML or reuse `/styles.css` tokens

- [ ] **Step 1: Create `public/lookup-logs.html`**

Minimal page: title, summary strip (`#summary`), table (`#rows`), pagination (`#pager` with prev/next), script tag for `/lookup-logs.js`. Link `/styles.css` for fonts/colors. Body should allow scroll (`overflow: auto` override if needed — admin `body` uses `overflow: hidden`; override on this page with inline style or a page class).

Skeleton:

```html
<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Lookup 查询日志</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600;700&display=swap"
      rel="stylesheet"
    />
    <link rel="stylesheet" href="/styles.css" />
    <style>
      body { overflow: auto; height: auto; min-height: 100%; }
      .logs { max-width: 1200px; margin: 0 auto; padding: 16px; }
      .logs__summary { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
      .logs__table { width: 100%; border-collapse: collapse; }
      .logs__table th, .logs__table td {
        border-bottom: 1px solid var(--rule); padding: 6px 8px; text-align: left;
        vertical-align: top; font-weight: 500;
      }
      .logs__pager { display: flex; gap: 12px; align-items: center; margin-top: 16px; }
      .mono { font-variant-numeric: tabular-nums; }
    </style>
  </head>
  <body>
    <main class="logs">
      <h1>Lookup 查询日志</h1>
      <div id="summary" class="logs__summary" aria-live="polite">加载中…</div>
      <table class="logs__table">
        <thead>
          <tr>
            <th>queried_at</th>
            <th>name</th>
            <th>name_norm</th>
            <th>match_status</th>
            <th>result_count</th>
            <th>qids</th>
            <th>duration_ms</th>
            <th>error</th>
            <th>country</th>
          </tr>
        </thead>
        <tbody id="rows"></tbody>
      </table>
      <div id="pager" class="logs__pager"></div>
    </main>
    <script src="/lookup-logs.js" type="module"></script>
  </body>
</html>
```

- [ ] **Step 2: Create `public/lookup-logs.js`**

```javascript
const pageSize = 50;
let page = 1;

const summaryEl = document.getElementById('summary');
const rowsEl = document.getElementById('rows');
const pagerEl = document.getElementById('pager');

function pct(rate) {
  return `${(Number(rate) * 100).toFixed(1)}%`;
}

function renderSummary(s) {
  summaryEl.innerHTML = `
    <span>total <strong class="mono">${s.total}</strong></span>
    <span>ok <strong class="mono">${s.ok}</strong> (${pct(s.ok_rate)})</span>
    <span>miss <strong class="mono">${s.miss}</strong> (${pct(s.miss_rate)})</span>
    <span>ambiguous <strong class="mono">${s.ambiguous}</strong> (${pct(s.ambiguous_rate)})</span>
  `;
}

function renderRows(items) {
  rowsEl.innerHTML = items
    .map(
      (r) => `<tr>
      <td class="mono">${escapeHtml(r.queried_at)}</td>
      <td>${escapeHtml(r.name)}</td>
      <td>${escapeHtml(r.name_norm)}</td>
      <td>${escapeHtml(r.match_status)}</td>
      <td class="mono">${r.result_count}</td>
      <td class="mono">${escapeHtml((r.qids || []).join(', '))}</td>
      <td class="mono">${r.duration_ms}</td>
      <td>${escapeHtml(r.error ?? '')}</td>
      <td>${escapeHtml(r.country ?? '')}</td>
    </tr>`,
    )
    .join('');
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderPager(total, pageSizeNow) {
  const totalPages = Math.max(1, Math.ceil(total / pageSizeNow));
  pagerEl.innerHTML = '';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn--secondary';
  prev.textContent = '上一页';
  prev.disabled = page <= 1;
  prev.onclick = () => {
    page -= 1;
    load();
  };
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--secondary';
  next.textContent = '下一页';
  next.disabled = page >= totalPages;
  next.onclick = () => {
    page += 1;
    load();
  };
  const info = document.createElement('span');
  info.className = 'mono';
  info.textContent = `${page} / ${totalPages}`;
  pagerEl.append(prev, info, next);
}

async function load() {
  summaryEl.textContent = '加载中…';
  const res = await fetch(`/api/lookup-logs?page=${page}&pageSize=${pageSize}`);
  if (!res.ok) {
    summaryEl.textContent = `加载失败 HTTP ${res.status}`;
    return;
  }
  const data = await res.json();
  renderSummary(data.summary);
  renderRows(data.items || []);
  renderPager(data.total || 0, data.pageSize || pageSize);
}

load();
```

- [ ] **Step 3: Smoke-check in browser** (dev server if available)

```bash
npm run migrate   # ensure table exists
npm run dev
# open http://127.0.0.1:1016/lookup-logs.html
```

Expected: summary + rows (empty OK if not imported yet); pagination controls work.

- [ ] **Step 4: Commit**

```bash
git add public/lookup-logs.html public/lookup-logs.js
git commit -m "$(cat <<'EOF'
feat(ui): add standalone lookup query logs viewer

EOF
)"
```

---

### Task 8: README + AGENTS polish

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md` only if it mentions JSONL lookup logs (update pointer)

- [ ] **Step 1: Update README API table row for lookup**

Replace JSONL sentence with: 每次非空查询写入表 `lookup_query_logs`（best-effort；含可空 `country` 供后续回填，lookup **不**接收该参数）。

Add API row:

| GET | `/api/lookup-logs?page=&pageSize=` | lookup 查询日志分页；含全表 `summary`（ok/miss/ambiguous 计数与 3 位小数占比） |

Document viewer: `http://127.0.0.1:1016/lookup-logs.html`

Document script: `npm run import:lookup-logs`（`--dry-run`；默认导入 `logs/lookup/*.jsonl`；重复跑会重复插入）

Remove any `LOOKUP_LOG_*` env docs.

- [ ] **Step 2: Run full unit suite + typecheck**

```bash
npm test
npm run typecheck
```

Expected: PASS (e2e still gated on `MYSQL_HOST`)

- [ ] **Step 3: Commit**

```bash
git add README.md AGENTS.md
git commit -m "$(cat <<'EOF'
docs: document DB-backed lookup logs and viewer

EOF
)"
```

---

## Spec coverage checklist

| Spec requirement | Task |
|------------------|------|
| Table `lookup_query_logs` + `country` NULL | Task 1 |
| Best-effort INSERT from lookup | Tasks 2–3 |
| Stop JSONL / delete config | Task 3 |
| `GET /api/lookup-logs` + whole-table summary (3 dp) | Tasks 4–5 |
| `/lookup-logs.html` paginated viewer | Task 7 |
| Import all `logs/lookup/*.jsonl` | Task 6 |
| README / docs | Task 8 |
| Blank name not logged | Task 3 tests |
| No country param on lookup | Tasks 2–3 (INSERT omits country) |

## Self-review notes

- No dual-write; import uses throwing INSERT; runtime lookup uses swallowing insert — intentional.
- `listLookupQueryLogs` clamps `pageSize` to 200; route passes raw numbers through.
- Rates use `Math.round(n * 1000) / 1000` (3 decimals).
- File logger module/tests deleted in Task 3 so CI does not keep dead tests.
