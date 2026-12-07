# Lookup Shared Search + Local Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `GET /api/v1/lookup` share the admin homepage name-search strategy (alias_norm + LIKE), return identity-only results with `match_status`, and append size-rotated JSONL logs under `logs/lookup/`—without logging admin UI searches or returning images.

**Architecture:** Extract pure SQL/match helpers into `src/services/nameSearch.ts` used by attractions list builders and lookup. Rewrite `lookupByName` to run count + capped identity SELECT (no `attraction_images` / OSS). Add a best-effort `LookupLogWriter` (JSONL, UTC date + NNN rotation by max bytes). Config env knobs; gitignore `logs/`; update unit + e2e expectations.

**Tech Stack:** TypeScript, Express, mysql2, Vitest, Node `fs/promises`

**Spec:** `docs/superpowers/specs/2026-12-07-lookup-shared-search-logging-design.md`

## File map

| File | Role |
|------|------|
| `src/services/nameSearch.ts` | Shared name match WHERE/ORDER params + `classifyMatchStatus` + result cap constant |
| `src/services/attractions.ts` | Call `buildNameMatchParts` instead of inlined alias/LIKE SQL |
| `src/services/lookup.ts` | Identity-only lookup via shared match; `match_status`; write log |
| `src/services/lookupLog.ts` | JSONL append + size rotation |
| `src/config.ts` | `lookupLogDir`, `lookupLogMaxBytes` |
| `src/routes/lookup.ts` | Unchanged contract aside from service response shape (still `name` required) |
| `.gitignore` | Ignore `logs/` |
| `.env.example` | Document `LOOKUP_LOG_DIR`, `LOOKUP_LOG_MAX_BYTES` |
| `README.md` | Lookup test-phase behavior |
| `tests/name-search.test.ts` | Match parts + classify status |
| `tests/lookup.test.ts` | Replace old rank tests; cover status / no images (mocked pool or pure helpers) |
| `tests/lookup-log.test.ts` | Rotation + field shape (temp dir) |
| `tests/attractions-service.test.ts` | Keep green after extraction (SQL still alias-aware) |
| `tests/e2e-api.test.ts` | Lookup asserts identity + `match_status`, not images |

**Hard constraints:** Do **not** modify `public/*` for stats. Do **not** write lookup logs from `GET /api/attractions`. Do **not** query images/OSS inside lookup this phase.

---

### Task 1: Shared `nameSearch` helpers

**Files:**
- Create: `src/services/nameSearch.ts`
- Create: `tests/name-search.test.ts`
- Modify: `src/services/attractions.ts` (wire helpers in Task 2)

- [ ] **Step 1: Write the failing tests**

Create `tests/name-search.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  LOOKUP_RESULT_CAP,
  buildNameMatchParts,
  classifyMatchStatus,
} from '../src/services/nameSearch.js';

describe('buildNameMatchParts', () => {
  it('returns empty where when q blank', () => {
    const parts = buildNameMatchParts('  ');
    expect(parts.q).toBe('');
    expect(parts.whereSql).toBe('');
    expect(parts.params).toEqual({});
  });

  it('builds LIKE + alias_norm clause for LLM-style names', () => {
    const parts = buildNameMatchParts('The Eiffel Tower');
    expect(parts.q).toBe('The Eiffel Tower');
    expect(parts.qNorm).toBe('eiffel tower');
    expect(parts.whereSql).toMatch(/attraction_aliases/);
    expect(parts.whereSql).toMatch(/alias_norm = :qNorm/);
    expect(parts.params.qNorm).toBe('eiffel tower');
    expect(parts.params.qLike).toBe('%The Eiffel Tower%');
    expect(parts.params.qExact).toBe('The Eiffel Tower');
    expect(parts.orderBySql).toMatch(/a\.name_zh = :qExact/);
  });

  it('skips alias clause when normalized query is empty', () => {
    const parts = buildNameMatchParts('(Paris)');
    expect(parts.qNorm).toBe('');
    expect(parts.whereSql).not.toMatch(/attraction_aliases/);
    expect(parts.params.qNorm).toBeUndefined();
    expect(parts.params.qLike).toBe('%(Paris)%');
    expect(parts.orderBySql).toMatch(/tour_score DESC/);
    expect(parts.orderBySql).not.toMatch(/qExact/);
  });
});

describe('classifyMatchStatus', () => {
  it('maps 0/1/2+ to miss/ok/ambiguous', () => {
    expect(classifyMatchStatus(0)).toBe('miss');
    expect(classifyMatchStatus(1)).toBe('ok');
    expect(classifyMatchStatus(2)).toBe('ambiguous');
    expect(classifyMatchStatus(99)).toBe('ambiguous');
  });

  it('exports lookup cap of 5', () => {
    expect(LOOKUP_RESULT_CAP).toBe(5);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/name-search.test.ts`

Expected: FAIL — cannot resolve `../src/services/nameSearch.js`

- [ ] **Step 3: Implement `src/services/nameSearch.ts`**

```ts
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/name-search.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/nameSearch.ts tests/name-search.test.ts
git commit -m "$(cat <<'EOF'
feat(search): extract shared attraction name-match helpers

EOF
)"
```

---

### Task 2: Wire attractions list to shared helpers

**Files:**
- Modify: `src/services/attractions.ts`
- Test: `tests/attractions-service.test.ts` (existing; should stay green)

- [ ] **Step 1: Run existing attractions tests (baseline)**

Run: `npx vitest run tests/attractions-service.test.ts`

Expected: PASS (before edits)

- [ ] **Step 2: Replace inlined q-matching in `buildListParts` / `buildAttractionListQuery`**

In `src/services/attractions.ts`:

1. Add import:

```ts
import { buildNameMatchParts } from './nameSearch.js';
```

2. In `buildListParts`, replace the block that sets `q` / `qNorm` and the `if (q) { ... }` where push with:

```ts
  const nameMatch = buildNameMatchParts(input.q || '');
  const q = nameMatch.q;
  const qNorm = nameMatch.qNorm;

  const where: string[] = [];
  const params: NamedParams = {
    limit: pageSize,
    offset: (page - 1) * pageSize,
  };
  const countParams: NamedParams = {};

  if (nameMatch.whereSql) {
    where.push(nameMatch.whereSql);
    Object.assign(params, nameMatch.params);
    Object.assign(countParams, nameMatch.params);
  }
```

Remove the old `normalizeAttractionQuery` import **if** unused elsewhere in this file (it is still used? check `createAttraction` path — only `normalizeAttractionFields` / display aliases; remove unused `normalizeAttractionQuery` import).

3. In `buildAttractionListQuery`, replace the `orderBy` / `qExact` assignment with:

```ts
  const { page, pageSize, params, selectBody, q, qNorm } = buildListParts(input);
  const nameMatch = buildNameMatchParts(q);
  const orderBy = nameMatch.orderBySql;
  if (nameMatch.params.qExact != null) params.qExact = nameMatch.params.qExact;
  // qNorm already on params from buildListParts when present
```

**Better (avoid double `buildNameMatchParts`):** change `buildListParts` to return `nameMatch` (or `orderBySql`) and use that in `buildAttractionListQuery`:

```ts
  return { page, pageSize, params, countParams, selectBody, q, qNorm, orderBySql: nameMatch.orderBySql };
```

Then:

```ts
  const { page, pageSize, params, selectBody, orderBySql } = buildListParts(input);
  const sql = `
    SELECT ...
    ${selectBody}
    ${orderBySql}
    LIMIT :limit OFFSET :offset
  `;
```

Do **not** call `buildNameMatchParts` twice per request.

- [ ] **Step 3: Run attractions tests**

Run: `npx vitest run tests/attractions-service.test.ts`

Expected: PASS — same assertions on `alias_norm`, `qLike`, exact-first `ORDER BY`

- [ ] **Step 4: Commit**

```bash
git add src/services/attractions.ts
git commit -m "$(cat <<'EOF'
refactor(search): attractions list uses shared name-match helpers

EOF
)"
```

---

### Task 3: Lookup log writer (JSONL + size rotation)

**Files:**
- Create: `src/services/lookupLog.ts`
- Create: `tests/lookup-log.test.ts`
- Modify: `src/config.ts`
- Modify: `.gitignore`
- Modify: `.env.example`

- [ ] **Step 1: Add config + gitignore + env example**

Append to `src/config.ts` `config` object:

```ts
  lookupLogDir: process.env.LOOKUP_LOG_DIR || 'logs/lookup',
  lookupLogMaxBytes: num(process.env.LOOKUP_LOG_MAX_BYTES, 10 * 1024 * 1024),
```

Append to `.gitignore`:

```
logs/
```

Append to `.env.example`:

```
LOOKUP_LOG_DIR=logs/lookup
LOOKUP_LOG_MAX_BYTES=10485760
```

- [ ] **Step 2: Write failing rotation tests**

Create `tests/lookup-log.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { LookupLogWriter, type LookupLogEntry } from '../src/services/lookupLog.js';

const sample = (over: Partial<LookupLogEntry> = {}): LookupLogEntry => ({
  ts: '2026-12-07T06:00:00.000Z',
  name: 'Eiffel Tower',
  name_norm: 'eiffel tower',
  match_status: 'ok',
  result_count: 1,
  qids: ['Q243'],
  duration_ms: 3,
  ...over,
});

describe('LookupLogWriter', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lookup-log-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('appends a JSON line and creates the directory', async () => {
    const writer = new LookupLogWriter({ dir, maxBytes: 10_000_000, now: () => new Date('2026-12-07T06:00:00.000Z') });
    await writer.append(sample());
    const files = await fs.readdir(dir);
    expect(files).toEqual(['lookup-20261207-001.jsonl']);
    const body = await fs.readFile(path.join(dir, files[0]), 'utf8');
    const row = JSON.parse(body.trim());
    expect(row.match_status).toBe('ok');
    expect(row.qids).toEqual(['Q243']);
    expect(row.name_norm).toBe('eiffel tower');
  });

  it('rotates to next NNN when file would exceed maxBytes', async () => {
    const writer = new LookupLogWriter({ dir, maxBytes: 120, now: () => new Date('2026-12-07T06:00:00.000Z') });
    await writer.append(sample({ name: 'first-query-padding________' }));
    await writer.append(sample({ name: 'second-query-padding_______' }));
    const files = (await fs.readdir(dir)).sort();
    expect(files.length).toBeGreaterThanOrEqual(2);
    expect(files[0]).toBe('lookup-20261207-001.jsonl');
    expect(files[1]).toBe('lookup-20261207-002.jsonl');
  });

  it('swallows write errors (best-effort)', async () => {
    const writer = new LookupLogWriter({
      dir: path.join(dir, 'missing-parent-as-file'),
      maxBytes: 10_000,
      now: () => new Date('2026-12-07T06:00:00.000Z'),
    });
    // Create a file where a directory is required so mkdir/append fails oddly:
    await fs.writeFile(path.join(dir, 'missing-parent-as-file'), 'not-a-dir');
    await expect(writer.append(sample())).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/lookup-log.test.ts`

Expected: FAIL — module missing

- [ ] **Step 4: Implement `src/services/lookupLog.ts`**

```ts
import fs from 'fs/promises';
import path from 'path';
import type { MatchStatus } from './nameSearch.js';

export type LookupLogEntry = {
  ts: string;
  name: string;
  name_norm: string;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  error?: string;
};

export type LookupLogWriterOptions = {
  dir: string;
  maxBytes: number;
  /** injectable clock for tests; default Date */
  now?: () => Date;
};

function utcStamp(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function padSeq(n: number): string {
  return String(n).padStart(3, '0');
}

export class LookupLogWriter {
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly now: () => Date;

  constructor(opts: LookupLogWriterOptions) {
    this.dir = opts.dir;
    this.maxBytes = Math.max(1, opts.maxBytes);
    this.now = opts.now ?? (() => new Date());
  }

  async append(entry: LookupLogEntry): Promise<void> {
    try {
      await fs.mkdir(this.dir, { recursive: true });
      const line = `${JSON.stringify(entry)}\n`;
      const filePath = await this.resolveFilePath(Buffer.byteLength(line, 'utf8'));
      await fs.appendFile(filePath, line, 'utf8');
    } catch (err) {
      console.error('[lookup-log] write failed', err);
    }
  }

  private async resolveFilePath(incomingBytes: number): Promise<string> {
    const stamp = utcStamp(this.now());
    const prefix = `lookup-${stamp}-`;
    const names = (await fs.readdir(this.dir)).filter(
      (n) => n.startsWith(prefix) && n.endsWith('.jsonl'),
    );
    let seq = 1;
    for (const name of names) {
      const m = /^lookup-\d{8}-(\d+)\.jsonl$/.exec(name);
      if (!m) continue;
      seq = Math.max(seq, Number.parseInt(m[1], 10));
    }
    let candidate = path.join(this.dir, `${prefix}${padSeq(seq)}.jsonl`);
    try {
      const st = await fs.stat(candidate);
      if (st.size + incomingBytes > this.maxBytes) {
        seq += 1;
        candidate = path.join(this.dir, `${prefix}${padSeq(seq)}.jsonl`);
      }
    } catch {
      // file does not exist yet — use seq (1 if empty dir)
    }
    if (!names.length) {
      candidate = path.join(this.dir, `${prefix}${padSeq(1)}.jsonl`);
    }
    return candidate;
  }
}
```

Fix edge case carefully while implementing: if directory has no files, use `001`. If latest file exists and `size + incoming > maxBytes`, use `seq+1`. Prefer reading max seq among matches, then stat that file only.

Simplified `resolveFilePath` logic to implement:

```ts
  private async resolveFilePath(incomingBytes: number): Promise<string> {
    const stamp = utcStamp(this.now());
    const prefix = `lookup-${stamp}-`;
    const names = (await fs.readdir(this.dir)).filter(
      (n) => n.startsWith(prefix) && n.endsWith('.jsonl'),
    );
    let maxSeq = 0;
    for (const name of names) {
      const m = /^lookup-\d{8}-(\d+)\.jsonl$/.exec(name);
      if (!m) continue;
      maxSeq = Math.max(maxSeq, Number.parseInt(m[1], 10));
    }
    const seq = maxSeq > 0 ? maxSeq : 1;
    const current = path.join(this.dir, `${prefix}${padSeq(seq)}.jsonl`);
    if (maxSeq === 0) return current;
    try {
      const st = await fs.stat(current);
      if (st.size + incomingBytes > this.maxBytes) {
        return path.join(this.dir, `${prefix}${padSeq(seq + 1)}.jsonl`);
      }
    } catch {
      return current;
    }
    return current;
  }
```

- [ ] **Step 5: Run tests**

Run: `npx vitest run tests/lookup-log.test.ts`

Expected: PASS (tune `maxBytes` / padding in the test if a single line is already >120 bytes — adjust test `maxBytes` so first line fits and second triggers rotate)

- [ ] **Step 6: Commit**

```bash
git add src/services/lookupLog.ts src/config.ts .gitignore .env.example tests/lookup-log.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): add size-rotated local JSONL query logger

EOF
)"
```

---

### Task 4: Rewrite lookup service (shared search, no images, log)

**Files:**
- Modify: `src/services/lookup.ts`
- Modify: `tests/lookup.test.ts`
- Modify: `tests/e2e-api.test.ts` (Task 5 can own e2e; here focus unit)

- [ ] **Step 1: Rewrite unit tests for new lookup behavior**

Replace `tests/lookup.test.ts` with tests that do **not** depend on the old `rankAttractionMatches` export:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { classifyMatchStatus, LOOKUP_RESULT_CAP } from '../src/services/nameSearch.js';

// Pure shaping helper will be exported from lookup.ts for testability:
import { buildLookupResponse } from '../src/services/lookup.js';

describe('buildLookupResponse', () => {
  it('ok when exactly one row', () => {
    const rows = [{ wikidata_qid: 'Q1', name_zh: '故宫', name_en: 'Forbidden City' }];
    const out = buildLookupResponse(rows, 1);
    expect(out.match_status).toBe('ok');
    expect(out.results).toEqual(rows);
    expect(out.results[0]).not.toHaveProperty('images');
  });

  it('miss when zero', () => {
    expect(buildLookupResponse([], 0)).toEqual({ results: [], match_status: 'miss' });
  });

  it('ambiguous when pre-cap count >= 2; caps results', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      wikidata_qid: `Q${i}`,
      name_zh: `点${i}`,
      name_en: `P${i}`,
    }));
    const out = buildLookupResponse(many.slice(0, LOOKUP_RESULT_CAP), 8);
    expect(out.match_status).toBe('ambiguous');
    expect(out.results).toHaveLength(5);
    expect(classifyMatchStatus(8)).toBe('ambiguous');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lookup.test.ts`

Expected: FAIL — `buildLookupResponse` not exported

- [ ] **Step 3: Implement new `src/services/lookup.ts`**

```ts
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { config } from '../config.js';
import {
  LOOKUP_RESULT_CAP,
  buildNameMatchParts,
  classifyMatchStatus,
  type MatchStatus,
} from './nameSearch.js';
import { LookupLogWriter, type LookupLogEntry } from './lookupLog.js';

export type LookupAttraction = {
  wikidata_qid: string;
  name_zh: string | null;
  name_en: string | null;
};

export type LookupResponse = {
  results: LookupAttraction[];
  match_status: MatchStatus;
};

const defaultWriter = new LookupLogWriter({
  dir: config.lookupLogDir,
  maxBytes: config.lookupLogMaxBytes,
});

export function buildLookupResponse(
  cappedRows: LookupAttraction[],
  preCapCount: number,
): LookupResponse {
  return {
    results: cappedRows.map((r) => ({
      wikidata_qid: r.wikidata_qid,
      name_zh: r.name_zh,
      name_en: r.name_en,
    })),
    match_status: classifyMatchStatus(preCapCount),
  };
}

export async function lookupByName(
  name: string,
  opts?: { logWriter?: LookupLogWriter },
): Promise<LookupResponse> {
  const started = Date.now();
  const parts = buildNameMatchParts(name);
  if (!parts.q) {
    return { results: [], match_status: 'miss' };
  }

  const writer = opts?.logWriter ?? defaultWriter;
  let match_status: MatchStatus = 'miss';
  let result_count = 0;
  let qids: string[] = [];
  let response: LookupResponse = { results: [], match_status: 'miss' };

  try {
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM attractions a WHERE ${parts.whereSql}`,
      parts.params,
    );
    result_count = Number(countRows[0]?.total) || 0;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT a.wikidata_qid, a.name_zh, a.name_en
       FROM attractions a
       WHERE ${parts.whereSql}
       ${parts.orderBySql}
       LIMIT ${LOOKUP_RESULT_CAP}`,
      parts.params,
    );

    const capped = (rows as LookupAttraction[]).map((r) => ({
      wikidata_qid: String(r.wikidata_qid),
      name_zh: r.name_zh ?? null,
      name_en: r.name_en ?? null,
    }));
    response = buildLookupResponse(capped, result_count);
    match_status = response.match_status;
    qids = response.results.map((r) => r.wikidata_qid);

    const entry: LookupLogEntry = {
      ts: new Date().toISOString(),
      name: parts.q,
      name_norm: parts.qNorm,
      match_status,
      result_count,
      qids,
      duration_ms: Date.now() - started,
    };
    await writer.append(entry);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await writer.append({
      ts: new Date().toISOString(),
      name: parts.q,
      name_norm: parts.qNorm,
      match_status: 'miss',
      result_count: 0,
      qids: [],
      duration_ms: Date.now() - started,
      error: message.slice(0, 500),
    });
    throw err;
  }
}
```

Notes for implementer:

- Use bound `LIMIT :limit` if the codebase prefers named params everywhere — then set `params.limit = LOOKUP_RESULT_CAP`. Prefer named `:limit` for consistency with attractions list.
- Delete unused `rankAttractionMatches` and `readableUrl` imports.
- Route stays the same: `lookupByName(String(req.query.name))` then `res.json(data)`.

- [ ] **Step 4: Run unit tests**

Run: `npx vitest run tests/lookup.test.ts tests/name-search.test.ts tests/attractions-service.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/lookup.ts tests/lookup.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): shared name search, match_status, no images

EOF
)"
```

---

### Task 5: Update e2e lookup expectations + README

**Files:**
- Modify: `tests/e2e-api.test.ts`
- Modify: `README.md`

- [ ] **Step 1: Update e2e tests that assert lookup images**

Replace the three lookup image cases with identity / `match_status` assertions. Example replacements:

```ts
  it('lookup returns identity match_status without images', async () => {
    const res = await request(app).get('/api/v1/lookup').query({ name: NAME_ZH });
    expect(res.status).toBe(200);
    expect(['ok', 'miss', 'ambiguous']).toContain(res.body.match_status);
    const hit = res.body.results.find(
      (row: { wikidata_qid: string }) => row.wikidata_qid === QID,
    );
    if (hit) {
      expect(hit).not.toHaveProperty('images');
      expect(hit.name_zh).toBeTruthy();
    }
  });

  it('after confirm lookup still has no images field (test phase)', async () => {
    const confirm = await request(app).post(`/api/images/${confirmedImageId}/confirm`);
    expect(confirm.status).toBe(200);

    const res = await request(app).get('/api/v1/lookup').query({ name: NAME_ZH });
    expect(res.status).toBe(200);
    const hit = res.body.results.find(
      (row: { wikidata_qid: string }) => row.wikidata_qid === QID,
    );
    expect(hit).toBeDefined();
    expect(hit).not.toHaveProperty('images');
    expect(res.body.match_status).toBe('ok');
  });
```

Remove or rewrite `rejected image id is omitted from lookup` so it no longer inspects `hit.images` — e.g. assert detail API still shows rejection, and lookup remains identity-only:

```ts
  it('lookup stays identity-only after reject', async () => {
    // ... existing upload + reject setup ...
    const res = await request(app).get('/api/v1/lookup').query({ name: NAME_ZH });
    const hit = res.body.results.find(
      (row: { wikidata_qid: string }) => row.wikidata_qid === QID,
    );
    expect(hit).toBeDefined();
    expect(hit).not.toHaveProperty('images');
  });
```

Keep confirm/reject/DELETE coverage on `/api/images` and attraction detail; only change lookup assertions.

- [ ] **Step 2: Run e2e if MySQL available, else unit suite**

Run: `npx vitest run tests/e2e-api.test.ts`

Expected: PASS when `MYSQL_HOST` set; otherwise skip/fail per existing e2e gating — follow whatever skip pattern the file already uses.

Also run: `npm test` (full unit) and `npm run typecheck`

Expected: PASS

- [ ] **Step 3: Update README lookup row + note**

In the API table, replace the lookup line with:

```markdown
| GET | `/api/v1/lookup?name=` | 按名称检索景点身份（与管理台 `q=` **同一套**策略：主名 `LIKE` + `alias_norm` 精确；精确优先）。返回 `{ results, match_status }`，`match_status` 为 `ok`（恰 1 条）/ `miss` / `ambiguous`；`results` 最多 5 条，**本期不返回图片**。每次请求追加 JSONL 至 `LOOKUP_LOG_DIR`（默认 `logs/lookup/`，按大小滚动）。**不支持** `tier` |
```

Near OSS “lookup 返回原图签名 URL” wording, clarify that **lookup test phase currently does not return image URLs**; admin detail / confirmed images unchanged.

- [ ] **Step 4: Commit**

```bash
git add tests/e2e-api.test.ts README.md
git commit -m "$(cat <<'EOF'
docs+test: align lookup e2e and README with identity-only phase

EOF
)"
```

---

### Task 6: Final verification

**Files:** none new

- [ ] **Step 1: Run full checks**

```bash
npm run typecheck
npm test
```

Expected: typecheck clean; vitest green (e2e per env).

- [ ] **Step 2: Manual smoke (optional if server + MySQL up)**

```bash
curl -s "http://127.0.0.1:1016/api/v1/lookup?name=The%20Eiffel%20Tower" | jq .
ls logs/lookup/
```

Expected: JSON with `results` / `match_status`; a `lookup-YYYYMMDD-001.jsonl` line appears; no `images` keys.

- [ ] **Step 3: Commit any leftover fixes** (only if Step 1–2 required code changes)

---

## Self-review vs spec

| Spec requirement | Task |
|------------------|------|
| Shared retrieval strategy admin ↔ lookup | Task 1–2, 4 |
| Lookup only `name` param | Task 4 (route unchanged) |
| No images / no OSS on lookup | Task 4–5 |
| `ok` / `miss` / `ambiguous` on pre-cap count | Task 1 `classifyMatchStatus`, Task 4 |
| Local JSONL with basic fields | Task 3–4 |
| Rotate when file too large | Task 3 |
| Admin UI search not logged | Task 4 (writer only in lookup) |
| README + gitignore logs | Task 3, 5 |
| e2e updated for no images | Task 5 |
| Resolve API not implemented | — out of scope (no task) |
