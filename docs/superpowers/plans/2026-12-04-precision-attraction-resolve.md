# Precision Attraction Resolve Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an additive `attraction_aliases` table, Wikidata alias import, and `GET /api/v1/resolve` that returns at most one attraction via exact match—without changing admin frontend search or existing `/api/v1/lookup`.

**Architecture:** New aliases table stores normalized labels/aliases per QID. Resolve collects distinct QIDs from primary name equality and `alias_norm` equality; zero or multiple QIDs yield a null payload (miss preferred over wrong hit). Import script batches Wikidata `wbgetentities` and upserts aliases only. Old lookup and `public/` stay untouched.

**Tech Stack:** TypeScript, Express, mysql2, vitest, Wikidata Action API (`wbgetentities`), tsx scripts

**Spec:** `docs/superpowers/specs/2026-12-04-precision-attraction-resolve-design.md`

## File map

| File | Role |
|------|------|
| `src/schema.ts` | `CREATE TABLE attraction_aliases` |
| `scripts/migrate.ts` | Ensure aliases table exists on existing DBs |
| `src/normalize/queryNorm.ts` | Shared `normalizeAttractionQuery` |
| `src/services/resolve.ts` | Exact resolve → 0/1 QID |
| `src/routes/resolve.ts` | `GET /api/v1/resolve?name=` |
| `src/app.ts` | Mount resolve router (lookup mount unchanged) |
| `src/import/wikidataAliases.ts` | Pure helpers: filter, map entity → alias rows |
| `scripts/import-aliases-wikidata.ts` | CLI import + `--dry-run` |
| `scripts/eval-resolve-catalog-hit.ts` | Eval unique/ambiguous/miss rates |
| `package.json` | `import:aliases`, `eval:resolve-catalog` |
| `README.md` | Document resolve + rollback; note admin UI unchanged |
| `tests/migrate-sql.test.ts` | Schema assertions for aliases table |
| `tests/query-norm.test.ts` | Normalizer unit tests |
| `tests/resolve.test.ts` | Resolve selection unit tests (mocked pool or pure helper) |
| `tests/wikidata-aliases.test.ts` | Alias filter/map unit tests |

**Hard constraints:** Do **not** modify `public/index.html`, `public/app.js`, `public/styles.css`, or `src/services/lookup.ts` / `src/routes/lookup.ts` behavior.

---

### Task 1: Schema `attraction_aliases`

**Files:**
- Modify: `src/schema.ts`
- Modify: `scripts/migrate.ts`
- Modify: `tests/migrate-sql.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `tests/migrate-sql.test.ts`:

```ts
expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attraction_aliases/);
expect(SCHEMA_SQL).toMatch(/alias_norm VARCHAR\(512\) NOT NULL/);
expect(SCHEMA_SQL).toMatch(/UNIQUE KEY uk_alias_norm_qid \(alias_norm\(191\), wikidata_qid\)/);
expect(SCHEMA_SQL).toMatch(/KEY idx_aliases_norm \(alias_norm\(191\)\)/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: FAIL — `attraction_aliases` not in `SCHEMA_SQL`

- [ ] **Step 3: Add table to schema + migrate ensure**

Append to `SCHEMA_SQL` in `src/schema.ts` (after `attraction_images` table, before closing backtick):

```sql
CREATE TABLE IF NOT EXISTS attraction_aliases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  wikidata_qid VARCHAR(32) NOT NULL,
  alias VARCHAR(512) NOT NULL,
  alias_norm VARCHAR(512) NOT NULL,
  lang VARCHAR(16) NULL,
  source VARCHAR(32) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_alias_norm_qid (alias_norm(191), wikidata_qid),
  KEY idx_aliases_norm (alias_norm(191)),
  KEY idx_aliases_qid (wikidata_qid),
  CONSTRAINT fk_aliases_attraction FOREIGN KEY (wikidata_qid)
    REFERENCES attractions(wikidata_qid) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

In `scripts/migrate.ts`, after existing `ensureColumn` calls, add table ensure:

```ts
async function ensureTable(table: string, createSql: string, label: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table`,
    { table },
  );
  if (!rows.length) {
    await pool.query(createSql);
    console.log(label);
  }
}
```

Call it with the same `CREATE TABLE IF NOT EXISTS attraction_aliases (...)` SQL (or rely on `SCHEMA_SQL` split already creating it—prefer keeping `SCHEMA_SQL` as source of truth so the loop at the start of `main` creates it; still add `ensureTable` only if you need a standalone path. Minimal approach: **only extend `SCHEMA_SQL`**; the existing `SCHEMA_SQL.split(';')` loop already runs all CREATE TABLE statements. Skip separate ensureTable if the loop covers new tables.)

Verify `migrate.ts` already executes every statement in `SCHEMA_SQL`—it does. So schema-only change is enough for migrate; still update the test.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/schema.ts tests/migrate-sql.test.ts
git commit -m "feat: add attraction_aliases table DDL"
```

---

### Task 2: Query normalizer

**Files:**
- Create: `src/normalize/queryNorm.ts`
- Create: `tests/query-norm.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/query-norm.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { normalizeAttractionQuery } from '../src/normalize/queryNorm.js';

describe('normalizeAttractionQuery', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeAttractionQuery('  Foo   Bar  ')).toBe('foo bar');
  });

  it('lowercases', () => {
    expect(normalizeAttractionQuery('Eiffel Tower')).toBe('eiffel tower');
  });

  it('strips combining marks / folds accents', () => {
    expect(normalizeAttractionQuery('Dōtonbori')).toBe('dotonbori');
    expect(normalizeAttractionQuery('São Vicente')).toBe('sao vicente');
  });

  it('returns empty for whitespace-only', () => {
    expect(normalizeAttractionQuery('   ')).toBe('');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/query-norm.test.ts`

Expected: FAIL — module not found

- [ ] **Step 3: Implement normalizer**

Create `src/normalize/queryNorm.ts`:

```ts
export function normalizeAttractionQuery(input: string): string {
  const collapsed = input.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  // NFD + strip combining marks folds accents (ō → o, á → a, etc.)
  return collapsed
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/query-norm.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/normalize/queryNorm.ts tests/query-norm.test.ts
git commit -m "feat: add attraction query normalizer"
```

---

### Task 3: Resolve selection helper + service

**Files:**
- Create: `src/services/resolve.ts`
- Create: `tests/resolve.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/resolve.test.ts` testing a pure helper exported for selection:

```ts
import { describe, it, expect } from 'vitest';
import { pickUniqueAttraction } from '../src/services/resolve.js';

describe('pickUniqueAttraction', () => {
  const rows = [
    { wikidata_qid: 'Q1', name_zh: '甲', name_en: 'A' },
    { wikidata_qid: 'Q2', name_zh: '乙', name_en: 'B' },
  ];

  it('returns the row when exactly one qid', () => {
    expect(pickUniqueAttraction([rows[0]!])).toEqual(rows[0]);
  });

  it('returns null when empty', () => {
    expect(pickUniqueAttraction([])).toBeNull();
  });

  it('returns null when multiple distinct qids', () => {
    expect(pickUniqueAttraction(rows)).toBeNull();
  });

  it('dedupes same qid appearing twice', () => {
    expect(pickUniqueAttraction([rows[0]!, { ...rows[0]! }])).toEqual(rows[0]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/resolve.test.ts`

Expected: FAIL — module not found

- [ ] **Step 3: Implement resolve service**

Create `src/services/resolve.ts`:

```ts
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { normalizeAttractionQuery } from '../normalize/queryNorm.js';

export type ResolveAttraction = {
  wikidata_qid: string;
  name_zh: string | null;
  name_en: string | null;
};

export function pickUniqueAttraction(
  rows: ResolveAttraction[],
): ResolveAttraction | null {
  const byQid = new Map<string, ResolveAttraction>();
  for (const r of rows) {
    if (!byQid.has(r.wikidata_qid)) byQid.set(r.wikidata_qid, r);
  }
  if (byQid.size !== 1) return null;
  return [...byQid.values()][0]!;
}

export async function resolveByName(name: string): Promise<{
  wikidata_qid: string | null;
  name_zh: string | null;
  name_en: string | null;
}> {
  const raw = name.trim();
  const empty = { wikidata_qid: null, name_zh: null, name_en: null };
  if (!raw) return empty;

  const qNorm = normalizeAttractionQuery(raw);
  if (!qNorm) return empty;

  const [primary] = await pool.query<RowDataPacket[]>(
    `SELECT wikidata_qid, name_zh, name_en FROM attractions
     WHERE name_zh = :raw OR name_en = :raw`,
    { raw },
  );

  const [aliased] = await pool.query<RowDataPacket[]>(
    `SELECT a.wikidata_qid, a.name_zh, a.name_en
     FROM attraction_aliases al
     INNER JOIN attractions a ON a.wikidata_qid = al.wikidata_qid
     WHERE al.alias_norm = :qNorm`,
    { qNorm },
  );

  const picked = pickUniqueAttraction([
    ...(primary as ResolveAttraction[]),
    ...(aliased as ResolveAttraction[]),
  ]);

  if (!picked) return empty;
  return {
    wikidata_qid: picked.wikidata_qid,
    name_zh: picked.name_zh,
    name_en: picked.name_en,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/resolve.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/resolve.ts tests/resolve.test.ts
git commit -m "feat: add exact unique attraction resolve service"
```

---

### Task 4: Resolve route + app mount

**Files:**
- Create: `src/routes/resolve.ts`
- Modify: `src/app.ts`
- Create: `tests/resolve-route.test.ts` (optional if no app test harness—prefer lightweight route handler test via createApp + supertest **only if** other route tests already use it; otherwise skip HTTP test and rely on service unit tests + manual curl)

Check: repo has `supertest` in package.json. Prefer a small test:

```ts
// tests/resolve-route.test.ts — only if createApp can boot without live MySQL for this path.
// If createApp always needs DB for other middleware, skip and document manual curl in Step 4.
```

**Preferred minimal path without flaky DB e2e:**

- [ ] **Step 1: Add route file**

Create `src/routes/resolve.ts`:

```ts
import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { resolveByName } from '../services/resolve.js';

export const resolveRouter = Router();

resolveRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    if (req.query.name == null || String(req.query.name).trim() === '') {
      throw new AppError(400, 'VALIDATION', 'name required');
    }
    const data = await resolveByName(String(req.query.name));
    res.json(data);
  }),
);
```

- [ ] **Step 2: Mount in `src/app.ts`**

Add import:

```ts
import { resolveRouter } from './routes/resolve.js';
```

After lookup mount:

```ts
  app.use('/api/v1/lookup', lookupRouter);
  app.use('/api/v1/resolve', resolveRouter);
```

Do **not** change lookup mount or static `public` wiring.

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`

Expected: PASS

- [ ] **Step 4: Manual smoke (when MySQL up)**

```bash
npm run migrate
npm run dev
# other terminal:
curl -s 'http://127.0.0.1:1016/api/v1/resolve?name=Eiffel%20Tower'
```

Expected JSON shape: either real qid if present, or all-null fields. Empty name → 400 VALIDATION.

- [ ] **Step 5: Commit**

```bash
git add src/routes/resolve.ts src/app.ts
git commit -m "feat: expose GET /api/v1/resolve"
```

---

### Task 5: Wikidata alias mapping helpers

**Files:**
- Create: `src/import/wikidataAliases.ts`
- Create: `tests/wikidata-aliases.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import {
  ALIAS_MIN_LEN,
  aliasesFromWbEntity,
  shouldKeepAlias,
} from '../src/import/wikidataAliases.js';
import { normalizeAttractionQuery } from '../src/normalize/queryNorm.js';

describe('wikidataAliases', () => {
  it('rejects short aliases', () => {
    expect(shouldKeepAlias('ab')).toBe(false);
    expect(shouldKeepAlias('abc')).toBe(true);
  });

  it('maps labels and aliases with lang and source', () => {
    const rows = aliasesFromWbEntity('Q243', {
      labels: { en: { language: 'en', value: 'Eiffel Tower' } },
      aliases: {
        en: [{ language: 'en', value: 'The Eiffel Tower' }],
      },
    });
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          wikidata_qid: 'Q243',
          alias: 'Eiffel Tower',
          alias_norm: normalizeAttractionQuery('Eiffel Tower'),
          lang: 'en',
          source: 'wikidata_label',
        },
        {
          wikidata_qid: 'Q243',
          alias: 'The Eiffel Tower',
          alias_norm: normalizeAttractionQuery('The Eiffel Tower'),
          lang: 'en',
          source: 'wikidata_alias',
        },
      ]),
    );
  });

  it('exports min length constant >= 3', () => {
    expect(ALIAS_MIN_LEN).toBeGreaterThanOrEqual(3);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/wikidata-aliases.test.ts`

Expected: FAIL — module not found

- [ ] **Step 3: Implement helpers**

Create `src/import/wikidataAliases.ts`:

```ts
import { normalizeAttractionQuery } from '../normalize/queryNorm.js';

export const ALIAS_MIN_LEN = 3;

export const DEFAULT_ALIAS_LANGS = ['en', 'zh', 'it', 'es', 'pt', 'ja', 'th'] as const;

export type AliasRow = {
  wikidata_qid: string;
  alias: string;
  alias_norm: string;
  lang: string | null;
  source: 'wikidata_label' | 'wikidata_alias';
};

export function shouldKeepAlias(alias: string): boolean {
  const norm = normalizeAttractionQuery(alias);
  return norm.length >= ALIAS_MIN_LEN;
}

type WbEntity = {
  labels?: Record<string, { language: string; value: string }>;
  aliases?: Record<string, Array<{ language: string; value: string }>>;
};

export function aliasesFromWbEntity(qid: string, entity: WbEntity): AliasRow[] {
  const out: AliasRow[] = [];
  const seen = new Set<string>();

  const push = (alias: string, lang: string | null, source: AliasRow['source']) => {
    if (!shouldKeepAlias(alias)) return;
    const alias_norm = normalizeAttractionQuery(alias);
    const key = `${alias_norm}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ wikidata_qid: qid, alias: alias.trim(), alias_norm, lang, source });
  };

  for (const lab of Object.values(entity.labels ?? {})) {
    push(lab.value, lab.language ?? null, 'wikidata_label');
  }
  for (const list of Object.values(entity.aliases ?? {})) {
    for (const a of list) {
      push(a.value, a.language ?? null, 'wikidata_alias');
    }
  }
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/wikidata-aliases.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/import/wikidataAliases.ts tests/wikidata-aliases.test.ts
git commit -m "feat: map Wikidata labels/aliases into alias rows"
```

---

### Task 6: Import CLI `import:aliases`

**Files:**
- Create: `scripts/import-aliases-wikidata.ts`
- Modify: `package.json`

- [ ] **Step 1: Implement CLI**

Create `scripts/import-aliases-wikidata.ts` that:

1. Parses `--dry-run` and optional `--limit N` (for smoke).
2. Selects `wikidata_qid` from `attractions` where `wikidata_qid` REGEXP `^Q[0-9]+$` (skip `QL_` manual ids).
3. Batches QIDs (e.g. 40 per request) to  
   `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=...&props=labels|aliases&languages=en|zh|it|es|pt|ja|th&format=json`
4. Sets a descriptive `User-Agent` header (required by Wikimedia).
5. For each entity, `aliasesFromWbEntity` then upsert:

```sql
INSERT INTO attraction_aliases (wikidata_qid, alias, alias_norm, lang, source)
VALUES (:wikidata_qid, :alias, :alias_norm, :lang, :source)
ON DUPLICATE KEY UPDATE
  alias = VALUES(alias),
  lang = VALUES(lang),
  source = VALUES(source)
```

6. Prints JSON summary: `{ qids, fetched, upserted, skipped, dry_run }`.
7. `pool.end()` in `finally`.
8. On HTTP/partial failures: log batch error, continue next batch (do not mutate `attractions`).

Skeleton:

```ts
import { pool } from '../src/db.js';
import {
  DEFAULT_ALIAS_LANGS,
  aliasesFromWbEntity,
} from '../src/import/wikidataAliases.js';

const dryRun = process.argv.includes('--dry-run');
// parse --limit N similarly
// ... fetch + upsert loop ...
```

Use `fetch` (Node 18+) or existing `axios` dependency.

- [ ] **Step 2: Add npm script**

In `package.json` scripts:

```json
"import:aliases": "tsx scripts/import-aliases-wikidata.ts"
```

- [ ] **Step 3: Dry-run smoke**

Run: `npm run import:aliases -- --dry-run --limit 5`

Expected: exits 0, prints counts, no DB writes (or writes skipped when dry-run).

- [ ] **Step 4: Commit**

```bash
git add scripts/import-aliases-wikidata.ts package.json
git commit -m "feat: add Wikidata attraction alias import script"
```

---

### Task 7: Resolve eval script

**Files:**
- Create: `scripts/eval-resolve-catalog-hit.ts`
- Modify: `package.json`

- [ ] **Step 1: Implement eval**

Mirror `scripts/eval-lookup-catalog-hit.ts` structure but call `resolveByName` (or same SQL as resolve). Metrics:

- `raw_count`, `unique_count`
- `unique_hits` (qid non-null)
- `misses` (null)
- Note: ambiguous is already folded into miss by resolve; optionally run a separate SQL count of multi-QID queries for `ambiguous_rate` by duplicating candidate collection without `pickUniqueAttraction`.

Minimal report fields:

```ts
{
  unique_hit_rate,
  miss_rate,
  by: { unique_hits, misses },
  miss_list,
  hit_samples: first 20 hits with qid
}
```

Write `docs/resolve-catalog-hit-report.json`.

- [ ] **Step 2: npm script**

```json
"eval:resolve-catalog": "tsx scripts/eval-resolve-catalog-hit.ts"
```

- [ ] **Step 3: Run after a small alias import (optional in CI)**

```bash
npm run migrate
npm run import:aliases -- --limit 50   # or full import when ready
npm run eval:resolve-catalog
```

Expected: JSON summary printed; report file written.

- [ ] **Step 4: Commit**

```bash
git add scripts/eval-resolve-catalog-hit.ts package.json
git commit -m "feat: add resolve catalog hit evaluation script"
```

---

### Task 8: README + AGENTS note

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md` (short pointer only)

- [ ] **Step 1: Document API and rollback**

In README API table add:

```markdown
| GET | `/api/v1/resolve?name=` | 精确唯一解析景点（主名等值 + `attraction_aliases.alias_norm`）；0 或多 QID 时返回 `wikidata_qid: null`；**不含图片**；**不改变**管理台检索与 `/api/v1/lookup` |
```

Document commands:

```bash
npm run migrate
npm run import:aliases -- --dry-run
npm run import:aliases
npm run eval:resolve-catalog
```

Rollback levels L1–L3 from the spec (disable resolve clients → delete aliases → drop table).

Explicit: **管理台 `public/` 检索行为不变。**

- [ ] **Step 2: AGENTS.md one-liner**

Under 硬约束 or 改哪里 table, add resolve/aliases pointer; state lookup + admin UI unchanged.

- [ ] **Step 3: Commit**

```bash
git add README.md AGENTS.md
git commit -m "docs: document resolve API, alias import, and rollback"
```

---

### Task 9: Final verification

- [ ] **Step 1: Unit tests**

Run:

```bash
npx vitest run tests/migrate-sql.test.ts tests/query-norm.test.ts tests/resolve.test.ts tests/wikidata-aliases.test.ts
npm run typecheck
```

Expected: all PASS

- [ ] **Step 2: Confirm untouched frontend/lookup**

Run:

```bash
git diff --name-only origin/master...HEAD 2>/dev/null || git log --name-only --pretty=format: -5
```

Verify plan commits did **not** change `public/*`, `src/services/lookup.ts`, `src/routes/lookup.ts`.

- [ ] **Step 3: Done**

No further commit unless verification found fixes.

---

## Spec coverage checklist

| Spec item | Task |
|-----------|------|
| `attraction_aliases` DDL | Task 1 |
| `normalizeAttractionQuery` | Task 2 |
| Exact unique resolve | Task 3 |
| `GET /api/v1/resolve` | Task 4 |
| Wikidata auto aliases | Tasks 5–6 |
| Eval unique/miss metrics | Task 7 |
| Rollback docs | Task 8 |
| Admin UI / lookup unchanged | Tasks 4, 8, 9 |
| Images out of scope | Tasks 3–4 (payload has no images) |

## Placeholder / consistency review

- Normalizer path locked: `src/normalize/queryNorm.ts` → `normalizeAttractionQuery`
- Resolve picker locked: `pickUniqueAttraction`
- npm scripts locked: `import:aliases`, `eval:resolve-catalog`
- No TBD left in steps
