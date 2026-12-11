# Lookup Optional `name_zh` Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Accept optional `name_zh` on `GET /api/v1/lookup`, persist it on `lookup_query_logs` (nullable), and show it on `/lookup-logs.html` without changing match behavior.

**Architecture:** Add nullable column + migrate `ensureColumn`. Thread optional `name_zh` from the lookup route into `lookupByName` → `insertLookupQueryLog` (trim/truncate; blank → NULL). Extend list API mapping and the standalone logs viewer column. Matching / `nameSearch` unchanged.

**Tech Stack:** Express + TypeScript, mysql2, Vitest (mock `pool`), vanilla `public/lookup-logs.html` + `.js`

**Spec:** `docs/superpowers/specs/2026-12-11-lookup-name-zh-logging-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `src/schema.ts` | DDL: `name_zh VARCHAR(512) NULL` on `lookup_query_logs` |
| `scripts/migrate.ts` | `ensureColumn` for existing DBs |
| `src/services/lookupQueryLogs.ts` | Input/row types; normalize+insert; list SELECT/map; JSONL parse → `name_zh: null` |
| `src/services/lookup.ts` | `lookupByName(name, opts?)` passes `name_zh` into both insert paths |
| `src/routes/lookup.ts` | Parse optional query `name_zh` |
| `public/lookup-logs.html` | Table header + responsive column indices |
| `public/lookup-logs.js` | Render `name_zh` cell |
| `README.md` | Document optional log-only `name_zh` |
| `tests/migrate-sql.test.ts` | Assert DDL contains `name_zh` |
| `tests/lookup-query-logs.test.ts` | Insert/list/`lookupByName` coverage for `name_zh` |
| `tests/lookup-route.test.ts` | Create: route passes `name_zh` / omits blank |

---

### Task 1: Schema + migrate

**Files:**
- Modify: `src/schema.ts`
- Modify: `scripts/migrate.ts`
- Modify: `tests/migrate-sql.test.ts`

- [ ] **Step 1: Write the failing schema assertion**

In `tests/migrate-sql.test.ts`, inside `it('creates lookup_query_logs', …)`, add:

```typescript
    expect(SCHEMA_SQL).toMatch(/\bname_zh VARCHAR\(512\) NULL/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: FAIL — `name_zh VARCHAR(512) NULL` not found in `SCHEMA_SQL`

- [ ] **Step 3: Update DDL + migrate**

In `src/schema.ts`, inside `lookup_query_logs`, add after `name_norm`:

```sql
  name_zh VARCHAR(512) NULL,
```

Full relevant block should read:

```sql
CREATE TABLE IF NOT EXISTS lookup_query_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  queried_at DATETIME(3) NOT NULL,
  name VARCHAR(512) NOT NULL,
  name_norm VARCHAR(512) NOT NULL,
  name_zh VARCHAR(512) NULL,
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

In `scripts/migrate.ts`, after the existing `catalog_tier` `ensureColumn` call and before `console.log('migrate ok')`, add:

```typescript
  await ensureColumn(
    'lookup_query_logs',
    'name_zh',
    `ALTER TABLE lookup_query_logs
     ADD COLUMN name_zh VARCHAR(512) NULL AFTER name_norm`,
    'added lookup_query_logs.name_zh column',
  );
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/schema.ts scripts/migrate.ts tests/migrate-sql.test.ts
git commit -m "$(cat <<'EOF'
feat(schema): add lookup_query_logs.name_zh

EOF
)"
```

---

### Task 2: Insert + list service (`name_zh`)

**Files:**
- Modify: `src/services/lookupQueryLogs.ts`
- Modify: `tests/lookup-query-logs.test.ts`

- [ ] **Step 1: Write failing tests**

In `tests/lookup-query-logs.test.ts`:

1. Update the existing `insertLookupQueryLog` happy-path call to include `name_zh: null`, and assert `params.name_zh` is `null` and SQL mentions `name_zh`.

2. Add:

```typescript
  it('persists trimmed name_zh and truncates to 512', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const long = '中'.repeat(600);
    await insertLookupQueryLog({
      queried_at: new Date('2026-12-07T06:32:19.835Z'),
      name: 'The Eiffel Tower',
      name_norm: 'eiffel tower',
      name_zh: `  ${long}  `,
      match_status: 'ok',
      result_count: 1,
      qids: ['Q243'],
      duration_ms: 233,
      error: null,
    });
    const [, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(params.name_zh).toBe('中'.repeat(512));
  });

  it('stores blank name_zh as null', async () => {
    query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { insertLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await insertLookupQueryLog({
      queried_at: new Date('2026-12-07T06:32:19.835Z'),
      name: 'x',
      name_norm: 'x',
      name_zh: '   ',
      match_status: 'miss',
      result_count: 0,
      qids: [],
      duration_ms: 1,
      error: null,
    });
    const [, params] = query.mock.calls[0] as [string, Record<string, unknown>];
    expect(params.name_zh).toBeNull();
  });
```

3. In `listLookupQueryLogs` fixture row, add `name_zh: '埃菲尔铁塔'`, and assert `out.items[0].name_zh === '埃菲尔铁塔'`. Also assert the SELECT SQL includes `name_zh`.

4. In `parseLookupLogJsonlLine` success case, assert `row?.name_zh === null`.

5. Update every other `insertLookupQueryLog({…})` fixture in this file to include `name_zh: null` so TypeScript compiles once the type requires the field (or keep field optional — prefer **optional on input type**, required-normalized at insert).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: FAIL — `name_zh` not in INSERT/SELECT / params undefined

- [ ] **Step 3: Implement service changes**

In `src/services/lookupQueryLogs.ts`:

```typescript
export type LookupQueryLogInput = {
  queried_at: Date;
  name: string;
  name_norm: string;
  name_zh?: string | null;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
};

export type LookupQueryLogRow = {
  id: number;
  queried_at: string;
  name: string;
  name_norm: string;
  name_zh: string | null;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error: string | null;
  country: string | null;
};

/** Trim; empty → null; truncate to 512. */
export function normalizeLookupNameZh(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const t = String(raw).trim();
  if (!t) return null;
  return t.length > 512 ? t.slice(0, 512) : t;
}
```

Update `insertLookupQueryLog`:

```typescript
export async function insertLookupQueryLog(entry: LookupQueryLogInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO lookup_query_logs
        (queried_at, name, name_norm, name_zh, match_status, result_count, qids, duration_ms, error)
       VALUES
        (:queried_at, :name, :name_norm, :name_zh, :match_status, :result_count, CAST(:qids AS JSON), :duration_ms, :error)`,
      {
        queried_at: entry.queried_at,
        name: entry.name,
        name_norm: entry.name_norm,
        name_zh: normalizeLookupNameZh(entry.name_zh),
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

In `parseLookupLogJsonlLine` return object, add `name_zh: null`.

In `listLookupQueryLogs` SELECT, include `name_zh`:

```sql
SELECT id, queried_at, name, name_norm, name_zh, match_status, result_count, qids,
       duration_ms, error, country
FROM lookup_query_logs
…
```

Map:

```typescript
    name_zh: (row as any).name_zh == null ? null : String((row as any).name_zh),
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: PASS (existing `lookupByName persists` tests still pass with optional `name_zh` omitted → NULL)

- [ ] **Step 5: Commit**

```bash
git add src/services/lookupQueryLogs.ts tests/lookup-query-logs.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup-logs): persist and list optional name_zh

EOF
)"
```

---

### Task 3: `lookupByName` + route

**Files:**
- Modify: `src/services/lookup.ts`
- Modify: `src/routes/lookup.ts`
- Modify: `tests/lookup-query-logs.test.ts` (persist section)
- Create: `tests/lookup-route.test.ts`

- [ ] **Step 1: Write failing tests**

Append to `tests/lookup-query-logs.test.ts` under `lookupByName persists to DB`:

```typescript
  it('passes name_zh into INSERT params', async () => {
    query
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { lookupByName } = await import('../src/services/lookup.js');
    await lookupByName('Unknown Place XYZ', { name_zh: '未知景点' });
    const insertCall = query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lookup_query_logs'),
    ) as [string, Record<string, unknown>];
    expect(insertCall[1].name_zh).toBe('未知景点');
  });

  it('does not insert for blank name even with name_zh', async () => {
    const { lookupByName } = await import('../src/services/lookup.js');
    await lookupByName('   ', { name_zh: '中文' });
    expect(query).not.toHaveBeenCalled();
  });
```

Create `tests/lookup-route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

const lookupByName = vi.fn();

vi.mock('../src/services/lookup.js', () => ({
  lookupByName: (...args: unknown[]) => lookupByName(...args),
}));

import { createApp } from '../src/app.js';

describe('GET /api/v1/lookup', () => {
  beforeEach(() => {
    lookupByName.mockReset();
    lookupByName.mockResolvedValue({ results: [], match_status: 'miss' });
  });

  it('requires name', async () => {
    const res = await request(createApp()).get('/api/v1/lookup');
    expect(res.status).toBe(400);
    expect(lookupByName).not.toHaveBeenCalled();
  });

  it('passes optional name_zh', async () => {
    const res = await request(createApp())
      .get('/api/v1/lookup')
      .query({ name: 'Eiffel Tower', name_zh: '埃菲尔铁塔' });
    expect(res.status).toBe(200);
    expect(lookupByName).toHaveBeenCalledWith('Eiffel Tower', { name_zh: '埃菲尔铁塔' });
  });

  it('omits blank name_zh', async () => {
    const res = await request(createApp())
      .get('/api/v1/lookup')
      .query({ name: 'Eiffel Tower', name_zh: '  ' });
    expect(res.status).toBe(200);
    expect(lookupByName).toHaveBeenCalledWith('Eiffel Tower', { name_zh: undefined });
  });
});
```

(If `supertest` import style in repo differs, mirror `tests/lookup-logs-route.test.ts`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/lookup-query-logs.test.ts tests/lookup-route.test.ts`

Expected: FAIL — `lookupByName` arity / route not passing `name_zh`

- [ ] **Step 3: Implement**

`src/services/lookup.ts`:

```typescript
export async function lookupByName(
  name: string,
  opts?: { name_zh?: string | null },
): Promise<LookupResponse> {
  const started = Date.now();
  const parts = buildNameMatchParts(name);
  const name_zh = opts?.name_zh;

  // Blank query: no DB work, no logging
  if (!parts.q) {
    return { results: [], match_status: 'miss' };
  }

  // … unchanged search …

    await insertLookupQueryLog({
      queried_at: new Date(),
      name: parts.q,
      name_norm: parts.qNorm,
      name_zh,
      match_status,
      result_count,
      qids,
      duration_ms: Date.now() - started,
      error: null,
    });

  // … catch path likewise includes name_zh …
}
```

`src/routes/lookup.ts`:

```typescript
lookupRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    if (req.query.name == null || String(req.query.name).trim() === '') {
      throw new AppError(400, 'VALIDATION', 'name required');
    }
    const rawZh = req.query.name_zh;
    const name_zh =
      rawZh == null ? undefined : String(rawZh).trim() || undefined;
    const data = await lookupByName(String(req.query.name), { name_zh });
    res.json(data);
  }),
);
```

Do **not** change `buildNameMatchParts` / SQL matching.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/lookup-query-logs.test.ts tests/lookup-route.test.ts tests/lookup.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/lookup.ts src/routes/lookup.ts tests/lookup-query-logs.test.ts tests/lookup-route.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): accept optional name_zh for query logs

EOF
)"
```

---

### Task 4: Viewer UI

**Files:**
- Modify: `public/lookup-logs.html`
- Modify: `public/lookup-logs.js`

- [ ] **Step 1: Add table column**

In `public/lookup-logs.html` `<thead>`, after 查询名, insert:

```html
              <th class="col-name-zh" scope="col">中文名</th>
```

Update responsive `nth-child` rules so they still hide **归一化** and **错误** (and on small screens **耗时** / **国家**):

After inserting one column at position 3, indices shift +1 for everything after 查询名:

- 900px: hide norm (now 4) and error (now 9) — prefer class selectors already present (`.col-norm`, `.col-error`); keep or fix `td:nth-child` to `4` and `9`, or remove redundant `nth-child` if classes suffice on both `th`/`td`.
- 640px: hide ms (now 8) and country (now 10) — update `.col-ms` / `.col-country` companions to `nth-child(8)` and `nth-child(10)`, or drop `nth-child` and rely on classes only (preferred if cells have the same classes).

Ensure `renderRows` cells use `class="col-name-zh"` so class-based media queries work.

Optional CSS (inside the page `<style>`):

```css
.logs-table .col-name-zh {
  max-width: 10rem;
}
```

- [ ] **Step 2: Render cell in JS**

In `public/lookup-logs.js` `renderRows`, after the 查询名 `<td class="col-name" …>`, add:

```javascript
          <td class="col-name-zh" title="${escapeHtml(row.name_zh ?? '')}">${escapeHtml(row.name_zh ?? '')}</td>
```

- [ ] **Step 3: Manual smoke (optional if no browser)**

With server + migrated DB: open `/lookup-logs.html` and confirm header/column exist; or skip if offline and rely on code review.

- [ ] **Step 4: Commit**

```bash
git add public/lookup-logs.html public/lookup-logs.js
git commit -m "$(cat <<'EOF'
feat(ui): show name_zh on lookup logs viewer

EOF
)"
```

---

### Task 5: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document the param**

In 「对外 lookup」:

- Change the endpoint line to mention optional `name_zh`.
- Add a bullet: `name_zh` 可选；**仅写入** `lookup_query_logs`，**不参与**匹配。
- In side-effect bullet, note log rows may include `name_zh` (NULL if omitted).

In API 摘要 table, update the lookup row to `GET /api/v1/lookup?name=&name_zh=` (note `name_zh` optional).

In 「`lookup_query_logs`」 section, mention items include `name_zh`.

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "$(cat <<'EOF'
docs: document optional lookup name_zh logging

EOF
)"
```

---

### Task 6: Full verification

- [ ] **Step 1: Typecheck + unit tests**

Run:

```bash
npm run typecheck
npx vitest run tests/migrate-sql.test.ts tests/lookup-query-logs.test.ts tests/lookup-route.test.ts tests/lookup.test.ts tests/lookup-logs-route.test.ts
```

Expected: all PASS; typecheck clean.

- [ ] **Step 2: Migrate against local DB (if `MYSQL_HOST` configured)**

Run: `npm run migrate`

Expected: either `added lookup_query_logs.name_zh column` or silent skip if already present; ends with `migrate ok`.

- [ ] **Step 3: Final commit only if Step 1 left dirty fixes**

If verification forced small fixes, commit them; otherwise done.

---

## Spec coverage (self-review)

| Spec requirement | Task |
|------------------|------|
| Optional GET `name_zh` | Task 3 |
| Match unchanged / name-only search | Task 3 (explicit non-change) |
| Persist on success + error insert paths | Task 3 |
| Blank `name` → no log even with `name_zh` | Task 3 test |
| Column + migrate existing DBs | Task 1 |
| Truncate to 512 / blank → NULL | Task 2 |
| List API + viewer column | Tasks 2, 4 |
| JSONL import → `name_zh` NULL | Task 2 (`parseLookupLogJsonlLine`) |
| README | Task 5 |
| Non-goals (POST, required zh, rename `name`, matching) | Not implemented |

**Placeholders:** none. **Types:** `name_zh?: string \| null` on input; `string \| null` on row; route uses `undefined` when absent/blank.
