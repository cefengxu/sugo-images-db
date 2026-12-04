# Wikidata Major Catalog Tier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `catalog_tier` (light/medium/heavy), backfill existing rows as `light`, and insert-only import filtered Wikidata major attractions as `medium` with admin/API tier filters.

**Architecture:** Schema + migrate add indexed ENUM; pure helpers in `src/import/wikidataMajor.ts` own filter/heritage/meta mapping; dedicated CLI inserts only missing QIDs; list/facets/admin accept exact `tier` match. Lookup unchanged.

**Tech Stack:** TypeScript, Express, mysql2, xlsx, vitest

**Spec:** `docs/superpowers/specs/2026-12-04-wikidata-major-catalog-tier-design.md`

## File map

| File | Role |
|------|------|
| `src/schema.ts` | `catalog_tier` ENUM + index on `attractions` |
| `scripts/migrate.ts` | `ensureColumn` for existing DBs |
| `src/import/wikidataMajor.ts` | Medium filter, heritage derive, row → insert payload |
| `scripts/import-wikidata-major.ts` | CLI: dry-run / insert-only import |
| `scripts/import-attractions.ts` | INSERT sets `catalog_tier='light'`; UPDATE skips tier |
| `src/services/attractions.ts` | List/count `tier` where; SELECT `catalog_tier`; create INSERT includes tier default light |
| `src/routes/attractions.ts` | Validate `tier` query param |
| `src/services/geoFacets.ts` | Optional exact `tier` filter |
| `src/routes/geo.ts` | Pass `tier` to facets |
| `public/index.html` / `app.js` / `styles.css` | Tier select, list badge, detail strip |
| `package.json` / `README.md` | `import:wikidata-major` + docs |
| `tests/migrate-sql.test.ts` | Schema assertions |
| `tests/wikidata-major-import.test.ts` | Filter / heritage / payload |
| `tests/attractions-service.test.ts` | List `tier` SQL |
| `tests/geo-facets-tier.test.ts` | Facets tier where (optional small file) |

---

### Task 1: Schema `catalog_tier`

**Files:**
- Modify: `src/schema.ts`
- Modify: `scripts/migrate.ts`
- Modify: `tests/migrate-sql.test.ts`

- [ ] **Step 1: Write the failing test**

In `tests/migrate-sql.test.ts`, add expectations:

```ts
expect(SCHEMA_SQL).toMatch(/catalog_tier ENUM\('light','medium','heavy'\) NOT NULL DEFAULT 'light'/);
expect(SCHEMA_SQL).toMatch(/idx_attractions_catalog_tier/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: FAIL — `catalog_tier` not in `SCHEMA_SQL`

- [ ] **Step 3: Update schema + migrate**

In `src/schema.ts` `attractions` table, after `tour_score INT NULL,` add:

```sql
  catalog_tier ENUM('light','medium','heavy') NOT NULL DEFAULT 'light',
```

And with other KEY lines:

```sql
  KEY idx_attractions_catalog_tier (catalog_tier)
```

In `scripts/migrate.ts`, after existing `ensureColumn` calls, add:

```ts
  await ensureColumn(
    'attractions',
    'catalog_tier',
    `ALTER TABLE attractions
     ADD COLUMN catalog_tier ENUM('light','medium','heavy') NOT NULL DEFAULT 'light' AFTER tour_score,
     ADD KEY idx_attractions_catalog_tier (catalog_tier)`,
    'added catalog_tier column',
  );
```

Note: DEFAULT `'light'` backfills existing rows on ADD COLUMN in MySQL.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/schema.ts scripts/migrate.ts tests/migrate-sql.test.ts
git commit -m "feat: add attractions.catalog_tier column"
```

---

### Task 2: Wikidata major mapping helpers (TDD)

**Files:**
- Create: `src/import/wikidataMajor.ts`
- Create: `tests/wikidata-major-import.test.ts`

**Exports:**
- `MEDIUM_MIN_SITELINKS = 6`
- `passesMediumCatalogFilter(row: Record<string, unknown>, minSitelinks?: number): boolean`
- `deriveIsWorldHeritage(row: Record<string, unknown>): boolean`
- `mapWikidataMajorRow(row: Record<string, unknown>, opts?: { importedAt?: Date }): (ReturnType of normalize + `{ catalog_tier: 'medium' }) | null`

- [ ] **Step 1: Write failing tests** in `tests/wikidata-major-import.test.ts`

```ts
import { describe, it, expect } from 'vitest';
import {
  MEDIUM_MIN_SITELINKS,
  passesMediumCatalogFilter,
  deriveIsWorldHeritage,
  mapWikidataMajorRow,
} from '../src/import/wikidataMajor.js';

describe('passesMediumCatalogFilter', () => {
  it('requires name_zh and sitelinks >= 6', () => {
    expect(passesMediumCatalogFilter({ name_zh: '故宫', sitelinks: 6 })).toBe(true);
    expect(passesMediumCatalogFilter({ name_zh: '故宫', sitelinks: 5 })).toBe(false);
    expect(passesMediumCatalogFilter({ name_zh: '', sitelinks: 10 })).toBe(false);
    expect(passesMediumCatalogFilter({ name_zh: '  ', sitelinks: 10 })).toBe(false);
    expect(passesMediumCatalogFilter({ name_zh: 'x', sitelinks: '6' })).toBe(true);
  });

  it('exposes default threshold 6', () => {
    expect(MEDIUM_MIN_SITELINKS).toBe(6);
  });
});

describe('deriveIsWorldHeritage', () => {
  it('true when unesco_id present', () => {
    expect(deriveIsWorldHeritage({ unesco_id: '439' })).toBe(true);
  });
  it('true when matched_filters mentions unesco', () => {
    expect(
      deriveIsWorldHeritage({ matched_filters: 'unesco_p1435_world_heritage | other' }),
    ).toBe(true);
  });
  it('false otherwise', () => {
    expect(deriveIsWorldHeritage({ unesco_id: '', matched_filters: 'sitelinks' })).toBe(false);
  });
});

describe('mapWikidataMajorRow', () => {
  it('returns null without qid', () => {
    expect(mapWikidataMajorRow({ name_zh: 'x', sitelinks: 9 })).toBeNull();
  });

  it('maps medium row with audit meta and heritage', () => {
    const at = new Date('2026-12-04T00:00:00.000Z');
    const mapped = mapWikidataMajorRow(
      {
        wikidata_qid: 'Q38095',
        name_zh: '加拉帕戈斯群岛',
        name_en: 'Galapagos Islands',
        countries_zh: '厄瓜多尔',
        type_zh: '群岛',
        lat: '-0.66',
        lon: '-90.55',
        unesco_id: '1',
        sitelinks: 134,
        matched_filters: 'unesco_p757',
        source: 'Wikidata',
      },
      { importedAt: at },
    );
    expect(mapped).not.toBeNull();
    expect(mapped!.catalog_tier).toBe('medium');
    expect(mapped!.wikidata_qid).toBe('Q38095');
    expect(mapped!.tour_score).toBeNull();
    expect(mapped!.type_group).toBeNull();
    expect(mapped!.is_world_heritage).toBe(1);
    expect(mapped!.country_primary_zh).toBe('厄瓜多尔');
    const meta = JSON.parse(mapped!.meta_json);
    expect(meta.source).toBe('wikidata_major');
    expect(meta.import_filter).toEqual({ name_zh: true, sitelinks_gte: 6 });
    expect(meta.imported_at).toBe('2026-12-04T00:00:00.000Z');
    expect(meta.sitelinks).toBe(134);
  });

  it('returns null on invalid lat', () => {
    expect(
      mapWikidataMajorRow({
        wikidata_qid: 'Q1',
        name_zh: 'x',
        lat: 'nope',
        lon: '1',
      }),
    ).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/wikidata-major-import.test.ts`

Expected: FAIL — module missing

- [ ] **Step 3: Implement `src/import/wikidataMajor.ts`**

```ts
import { normalizeAttractionFields, type NormalizedAttraction } from './normalizeAttractionFields.js';

export const MEDIUM_MIN_SITELINKS = 6;

export type MediumAttractionRow = NormalizedAttraction & { catalog_tier: 'medium' };

export function passesMediumCatalogFilter(
  row: Record<string, unknown>,
  minSitelinks = MEDIUM_MIN_SITELINKS,
): boolean {
  const nameZh = String(row.name_zh ?? '').trim();
  if (!nameZh) return false;
  const sl = Number(row.sitelinks);
  return Number.isFinite(sl) && sl >= minSitelinks;
}

export function deriveIsWorldHeritage(row: Record<string, unknown>): boolean {
  if (String(row.unesco_id ?? '').trim()) return true;
  const filters = String(row.matched_filters ?? '').toLowerCase();
  return filters.includes('unesco');
}

export function mapWikidataMajorRow(
  row: Record<string, unknown>,
  opts: { importedAt?: Date } = {},
): MediumAttractionRow | null {
  try {
    const normalized = normalizeAttractionFields({
      ...row,
      is_world_heritage: deriveIsWorldHeritage(row) ? 'yes' : 'no',
    });
    if (!normalized) return null;

    const meta = JSON.parse(normalized.meta_json) as Record<string, unknown>;
    meta.source = 'wikidata_major';
    meta.import_filter = { name_zh: true, sitelinks_gte: MEDIUM_MIN_SITELINKS };
    meta.imported_at = (opts.importedAt ?? new Date()).toISOString();

    return {
      ...normalized,
      catalog_tier: 'medium',
      meta_json: JSON.stringify(meta),
    };
  } catch {
    return null;
  }
}
```

Also ensure `ATTRACTION_CORE_KEYS` in `normalizeAttractionFields.ts` does **not** need `catalog_tier` (tier is set only on the mapped result, not from xlsx). No change required unless tests put `catalog_tier` on raw rows into meta — they should not.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/wikidata-major-import.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/import/wikidataMajor.ts tests/wikidata-major-import.test.ts
git commit -m "feat: add wikidata major medium-row mapping helpers"
```

---

### Task 3: Import CLI `import-wikidata-major`

**Files:**
- Create: `scripts/import-wikidata-major.ts`
- Modify: `package.json`
- Modify: `scripts/import-attractions.ts` (catalog_tier on common import)

- [ ] **Step 1: Implement CLI** `scripts/import-wikidata-major.ts`

Behavior:
- Default path `docs/data/wikidata_major_attractions.xlsx`
- Args: optional file path; `--dry-run` flag (anywhere in argv)
- Read sheet → for each row: if `!passesMediumCatalogFilter` → `filtered_out++`; else `mapWikidataMajorRow` → if null `row_errors++`; else candidate
- Load existing QIDs: `SELECT wikidata_qid FROM attractions` into a `Set` (one query)
- For each candidate: if qid in set → `already_exists++`; else if dry-run → `would_insert++`; else INSERT including `catalog_tier`, then add qid to set, `inserted++`
- Use a transaction for non-dry-run inserts; on failure rollback
- Log JSON or clear line summary: `read`, `filtered_out`, `row_errors`, `already_exists`, `inserted` / `would_insert`

INSERT SQL shape:

```sql
INSERT INTO attractions (
  wikidata_qid, name_zh, name_en, countries_zh, country_primary_zh, type_zh, type_group,
  lat, lon, is_world_heritage, unesco_id, tour_score, catalog_tier, meta_json
) VALUES (
  :wikidata_qid, :name_zh, :name_en, :countries_zh, :country_primary_zh, :type_zh, :type_group,
  :lat, :lon, :is_world_heritage, :unesco_id, :tour_score, :catalog_tier, CAST(:meta_json AS JSON)
)
```

Do **not** use `ON DUPLICATE KEY UPDATE`.

- [ ] **Step 2: Add npm script**

In `package.json` scripts:

```json
"import:wikidata-major": "tsx scripts/import-wikidata-major.ts"
```

- [ ] **Step 3: Patch common import** `scripts/import-attractions.ts`

Add `catalog_tier` to INSERT column list and values as `:catalog_tier` / bind `'light'` (or spread `{ ...m, catalog_tier: 'light' }`).

Keep `ON DUPLICATE KEY UPDATE` **without** `catalog_tier=VALUES(catalog_tier)`.

- [ ] **Step 4: Smoke dry-run (optional if MySQL available)**

```bash
npm run migrate
npm run import:wikidata-major -- --dry-run
```

Expected: summary with `would_insert` in thousands if DB already has tour_common; no row count change.

- [ ] **Step 5: Commit**

```bash
git add scripts/import-wikidata-major.ts scripts/import-attractions.ts package.json
git commit -m "feat: add insert-only wikidata major medium import CLI"
```

---

### Task 4: List API `tier` filter + create INSERT

**Files:**
- Modify: `src/services/attractions.ts`
- Modify: `src/routes/attractions.ts`
- Modify: `tests/attractions-service.test.ts`
- Modify: `tests/create-attraction.test.ts` (assert INSERT SQL includes catalog_tier if you change the SQL string)

- [ ] **Step 1: Write failing list tests**

Append to `tests/attractions-service.test.ts`:

```ts
  it('filters by exact catalog_tier', () => {
    const { sql, params } = buildAttractionListQuery({ tier: 'medium', page: 1 });
    expect(sql).toMatch(/a\.catalog_tier = :tier/);
    expect(sql).toMatch(/a\.catalog_tier/); // selected
    expect(params.tier).toBe('medium');
  });

  it('count query includes tier', () => {
    const { sql, params } = buildAttractionCountQuery({ tier: 'light' });
    expect(sql).toMatch(/a\.catalog_tier = :tier/);
    expect(params.tier).toBe('light');
  });
```

Export type:

```ts
export type CatalogTier = 'light' | 'medium' | 'heavy';
```

Extend `buildListParts` / list / count / `listAttractions` input with optional `tier?: CatalogTier`.

- [ ] **Step 2: Run tests — expect FAIL**

Run: `npx vitest run tests/attractions-service.test.ts`

- [ ] **Step 3: Implement service + route**

In `buildListParts`, after geo:

```ts
  if (input.tier) {
    where.push('a.catalog_tier = :tier');
    params.tier = input.tier;
    countParams.tier = input.tier;
  }
```

Add `a.catalog_tier` to the SELECT list in `buildAttractionListQuery`.

In `createAttraction` INSERT, include `catalog_tier` column with value `'light'` (literal bind).

In `src/routes/attractions.ts` GET `/`:

```ts
    const tierRaw = req.query.tier ? String(req.query.tier) : undefined;
    let tier: CatalogTier | undefined;
    if (tierRaw) {
      if (!['light', 'medium', 'heavy'].includes(tierRaw)) {
        throw new AppError(400, 'VALIDATION', 'invalid tier');
      }
      tier = tierRaw as CatalogTier;
    }
    // pass tier into listAttractions(...)
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npx vitest run tests/attractions-service.test.ts tests/create-attraction.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/services/attractions.ts src/routes/attractions.ts tests/attractions-service.test.ts tests/create-attraction.test.ts
git commit -m "feat: filter attractions list by catalog_tier"
```

---

### Task 5: Geo facets follow `tier`

**Files:**
- Modify: `src/services/geoFacets.ts`
- Modify: `src/routes/geo.ts`
- Create: `tests/geo-facets-tier.test.ts` (unit-test SQL builder **or** extract where clause helper)

Prefer: change `getGeoFacets(continentFilter?: string, tier?: CatalogTier)` and add WHERE when tier set:

```sql
SELECT country_primary_zh AS name, COUNT(*) AS count
FROM attractions
WHERE country_primary_zh IS NOT NULL AND country_primary_zh <> ''
  AND catalog_tier = :tier
GROUP BY ...
```

When no tier, keep current SQL.

- [ ] **Step 1: Write a small test** that imports a thin exported helper OR mocks `pool.query` and asserts bound `:tier` (mirror `create-attraction.test.ts` style).

Example with mock:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../src/db.js', () => ({ pool: { query: (...a: unknown[]) => query(...a) } }));

describe('getGeoFacets tier', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('binds catalog_tier when tier provided', async () => {
    query.mockResolvedValueOnce([[]]);
    const { getGeoFacets } = await import('../src/services/geoFacets.js');
    await getGeoFacets(undefined, 'medium');
    const [sql, params] = query.mock.calls[0];
    expect(String(sql)).toMatch(/catalog_tier = :tier/);
    expect(params).toMatchObject({ tier: 'medium' });
  });
});
```

- [ ] **Step 2: Implement service + route validation** (same invalid tier → 400 as attractions)

Pass `tier` from `req.query.tier` in `src/routes/geo.ts`.

- [ ] **Step 3: Run tests**

```bash
npx vitest run tests/geo-facets-tier.test.ts
```

- [ ] **Step 4: Commit**

```bash
git add src/services/geoFacets.ts src/routes/geo.ts tests/geo-facets-tier.test.ts
git commit -m "feat: geo facets respect catalog_tier filter"
```

---

### Task 6: Admin UI tier filter + labels

**Files:**
- Modify: `public/index.html`
- Modify: `public/app.js`
- Modify: `public/styles.css` (minimal badge style if needed)

- [ ] **Step 1: HTML** — after `#filter` select, add:

```html
<select id="tier" class="input input--select" aria-label="级别">
  <option value="">级别·全部</option>
  <option value="light">轻度</option>
  <option value="medium">中度</option>
  <option value="heavy">重度</option>
</select>
```

- [ ] **Step 2: State + loadList**

In `state`, add `tier: ''`.

In `loadList`, if `state.tier` set `params.set('tier', state.tier)`.

In `loadGeoFacets` URL builder, if `state.tier` append `tier` query param.

Wire `#tier` change → reset page 1, clear selection, reload list + facets (same pattern as `#filter`).

- [ ] **Step 3: List row badge**

Helper:

```js
function tierLabel(tier) {
  if (tier === 'light') return '轻度';
  if (tier === 'medium') return '中度';
  if (tier === 'heavy') return '重度';
  return '';
}
```

In `renderListItems` badges span, if `tierLabel(item.catalog_tier)` show `<span class="badge badge--tier">...</span>`.

- [ ] **Step 4: Detail strip**

In `renderDetail` meta-strip, add:

```js
<span>级别 ${escapeHtml(tierLabel(a.catalog_tier) || a.catalog_tier || '—')}</span>
```

- [ ] **Step 5: Minimal CSS** for `.badge--tier` (reuse existing badge spacing; distinct muted color — follow admin tokens in `styles.css`, no new purple theme).

- [ ] **Step 6: Commit**

```bash
git add public/index.html public/app.js public/styles.css
git commit -m "feat: admin UI catalog tier filter and badges"
```

---

### Task 7: Docs + verification

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md` (brief pointer under 改哪里 / 开发命令)

- [ ] **Step 1: README**

Document:
- `catalog_tier` light/medium/heavy
- `npm run import:wikidata-major` / `--dry-run`
- Filter: name_zh + sitelinks≥6, insert-only
- List query `?tier=`
- Lookup **does not** take tier yet

- [ ] **Step 2: AGENTS.md**

Add script line and note: 扩名单导入见 `import:wikidata-major`；级别列 `catalog_tier`.

- [ ] **Step 3: Full unit suite**

```bash
npm test
npm run typecheck
```

Expected: all pass

- [ ] **Step 4: Manual DB path (when `.env` MySQL ready)**

```bash
npm run migrate
npm run import:wikidata-major -- --dry-run
npm run import:wikidata-major
npm run import:wikidata-major   # second run: inserted=0
```

Spot-check: `SELECT catalog_tier, COUNT(*) FROM attractions GROUP BY catalog_tier;`

- [ ] **Step 5: Commit**

```bash
git add README.md AGENTS.md
git commit -m "docs: document catalog_tier and wikidata major import"
```

---

## Spec coverage checklist

| Spec item | Task |
|-----------|------|
| `catalog_tier` ENUM + index + existing → light | 1 |
| Medium filter name_zh + sitelinks≥6 | 2 |
| Heritage derive + meta audit + medium payload | 2 |
| Insert-only CLI + dry-run + npm script | 3 |
| Common import INSERT light / UPDATE skips tier | 3 |
| List exact `tier` + response field | 4 |
| Manual create default light | 4 |
| Facets follow tier | 5 |
| Admin filter + badges + detail | 6 |
| Docs; no lookup tier; no heavy import | 7 / explicit non-goals |

## Out of scope (do not implement)

- Importing `heavy` rows
- `GET /api/v1/lookup?tier=`
- Committing `docs/data/*.xlsx`
