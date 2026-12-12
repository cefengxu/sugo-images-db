# Lookup Logs Miss Insert + Resolve Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `/lookup-logs.html`, let ops click **补录** on unresolved `miss` rows, expand a homepage-style create form (prefilled), `POST /api/attractions`, then `PATCH /api/lookup-logs/:id/resolve` so the log is marked resolved without leaving the list.

**Architecture:** Additive `resolved_at` / `resolved_qid` on `lookup_query_logs` (match_status and hit-rate summary unchanged). Reuse existing `createAttraction` API; new resolve service + route. Viewer copies the homepage create form markup into a row-expand panel and drives POST → PATCH (with 409 + same QID → resolve-only recovery).

**Tech Stack:** Express + TypeScript, mysql2, Vitest (mock `pool`), vanilla `public/lookup-logs.html` + `.js`

**Spec:** `docs/superpowers/specs/2026-12-12-lookup-logs-miss-insert-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `src/schema.ts` | DDL: `resolved_at`, `resolved_qid` on `lookup_query_logs` |
| `scripts/migrate.ts` | `ensureColumn` for existing DBs |
| `src/services/lookupQueryLogs.ts` | Row type + list SELECT/map; `resolveLookupQueryLog` |
| `src/routes/lookupLogs.ts` | `PATCH /:id/resolve` |
| `public/lookup-logs.html` | Styles for expand form + resolved badge |
| `public/lookup-logs.js` | 补录 button, expand form, prefill, submit, resolve |
| `README.md` | Document resolve + UI 补录; list fields; API table |
| `tests/migrate-sql.test.ts` | Assert DDL columns |
| `tests/lookup-query-logs.test.ts` | resolve + list field coverage |
| `tests/lookup-logs-route.test.ts` | PATCH route contract |

---

### Task 1: Schema + migrate

**Files:**
- Modify: `src/schema.ts`
- Modify: `scripts/migrate.ts`
- Modify: `tests/migrate-sql.test.ts`

- [ ] **Step 1: Write the failing schema assertions**

In `tests/migrate-sql.test.ts`, inside `it('creates lookup_query_logs', …)`, add:

```typescript
    expect(SCHEMA_SQL).toMatch(/\bresolved_at DATETIME\(3\) NULL/);
    expect(SCHEMA_SQL).toMatch(/\bresolved_qid VARCHAR\(32\) NULL/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: FAIL — `resolved_at` / `resolved_qid` not found in `SCHEMA_SQL`

- [ ] **Step 3: Update DDL + migrate**

In `src/schema.ts`, inside `lookup_query_logs`, add before `created_at`:

```sql
  resolved_at DATETIME(3) NULL,
  resolved_qid VARCHAR(32) NULL,
```

Full table should end like:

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
  resolved_at DATETIME(3) NULL,
  resolved_qid VARCHAR(32) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lookup_logs_queried_at (queried_at),
  KEY idx_lookup_logs_match_status (match_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

In `scripts/migrate.ts`, after the `name_zh` `ensureColumn` block, add:

```typescript
  await ensureColumn(
    'lookup_query_logs',
    'resolved_at',
    `ALTER TABLE lookup_query_logs
     ADD COLUMN resolved_at DATETIME(3) NULL AFTER country,
     ADD COLUMN resolved_qid VARCHAR(32) NULL AFTER resolved_at`,
    'added lookup_query_logs.resolved_at/resolved_qid columns',
  );
```

(Uses `resolved_at` as the probe column; both columns added together when missing.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/migrate-sql.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -f src/schema.ts scripts/migrate.ts tests/migrate-sql.test.ts
git commit -m "$(cat <<'EOF'
feat(schema): add lookup_query_logs resolved_at/resolved_qid

EOF
)"
```

---

### Task 2: Service — list fields + `resolveLookupQueryLog`

**Files:**
- Modify: `src/services/lookupQueryLogs.ts`
- Modify: `tests/lookup-query-logs.test.ts`

- [ ] **Step 1: Write failing tests**

In `tests/lookup-query-logs.test.ts`, extend the existing `listLookupQueryLogs` success fixture row with `resolved_at: null`, `resolved_qid: null`, and assert:

```typescript
    expect(out.items[0].resolved_at).toBeNull();
    expect(out.items[0].resolved_qid).toBeNull();
    expect(listSql).toMatch(/resolved_at/i);
    expect(listSql).toMatch(/resolved_qid/i);
```

Add a new describe block:

```typescript
describe('resolveLookupQueryLog', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('resolves a miss row', async () => {
    query
      .mockResolvedValueOnce([
        [{ id: 7, match_status: 'miss', resolved_at: null, resolved_qid: null }],
      ])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const out = await resolveLookupQueryLog(7, 'QL_abc');
    expect(out.ok).toBe(true);
    expect(out.id).toBe(7);
    expect(out.resolved_qid).toBe('QL_abc');
    expect(out.resolved_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const [updateSql, updateParams] = query.mock.calls[1] as [string, Record<string, unknown>];
    expect(updateSql).toMatch(/UPDATE lookup_query_logs/i);
    expect(updateSql).toMatch(/resolved_at IS NULL/i);
    expect(updateParams.resolved_qid).toBe('QL_abc');
    expect(updateParams.id).toBe(7);
  });

  it('is idempotent when already resolved', async () => {
    const when = new Date('2026-12-12T01:00:00.000Z');
    query.mockResolvedValueOnce([
      [{ id: 7, match_status: 'miss', resolved_at: when, resolved_qid: 'QL_old' }],
    ]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const out = await resolveLookupQueryLog(7, 'QL_new');
    expect(out).toEqual({
      ok: true,
      id: 7,
      resolved_at: '2026-12-12T01:00:00.000Z',
      resolved_qid: 'QL_old',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('rejects non-miss', async () => {
    query.mockResolvedValueOnce([
      [{ id: 7, match_status: 'ok', resolved_at: null, resolved_qid: null }],
    ]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    const { AppError } = await import('../src/errors.js');
    await expect(resolveLookupQueryLog(7, 'QL_x')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('throws NOT_FOUND when missing', async () => {
    query.mockResolvedValueOnce([[]]);
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(resolveLookupQueryLog(99, 'QL_x')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('rejects blank wikidata_qid', async () => {
    const { resolveLookupQueryLog } = await import('../src/services/lookupQueryLogs.js');
    await expect(resolveLookupQueryLog(7, '  ')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION',
    });
    expect(query).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: FAIL — `resolveLookupQueryLog` not exported / list missing fields

- [ ] **Step 3: Implement types, list mapping, and resolve**

In `src/services/lookupQueryLogs.ts`:

1. Extend `LookupQueryLogRow`:

```typescript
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
  resolved_at: string | null;
  resolved_qid: string | null;
};
```

2. Update `listLookupQueryLogs` SELECT to include `resolved_at, resolved_qid`, and map:

```typescript
    resolved_at: (row as any).resolved_at == null ? null : toIso((row as any).resolved_at),
    resolved_qid: (row as any).resolved_qid == null ? null : String((row as any).resolved_qid),
```

3. Add:

```typescript
export async function resolveLookupQueryLog(
  id: number,
  wikidata_qid: string,
): Promise<{ ok: true; id: number; resolved_at: string; resolved_qid: string }> {
  if (!Number.isFinite(id) || id <= 0) {
    throw new AppError(400, 'VALIDATION', 'invalid id');
  }
  const qid = String(wikidata_qid ?? '').trim();
  if (!qid) {
    throw new AppError(400, 'VALIDATION', 'wikidata_qid required');
  }
  if (qid.length > 32) {
    throw new AppError(400, 'VALIDATION', 'wikidata_qid too long');
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, match_status, resolved_at, resolved_qid
     FROM lookup_query_logs WHERE id = :id`,
    { id },
  );
  const row = rows[0] as RowDataPacket | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'lookup log not found');
  }
  if (String((row as any).match_status) !== 'miss') {
    throw new AppError(400, 'VALIDATION', 'only miss logs can be resolved');
  }
  if ((row as any).resolved_at != null) {
    return {
      ok: true,
      id,
      resolved_at: toIso((row as any).resolved_at),
      resolved_qid: String((row as any).resolved_qid ?? ''),
    };
  }

  const resolved_at = new Date();
  await pool.query<ResultSetHeader>(
    `UPDATE lookup_query_logs
     SET resolved_at = :resolved_at, resolved_qid = :resolved_qid
     WHERE id = :id AND resolved_at IS NULL`,
    { id, resolved_at, resolved_qid: qid },
  );

  return {
    ok: true,
    id,
    resolved_at: resolved_at.toISOString(),
    resolved_qid: qid,
  };
}
```

Do **not** change `buildLookupLogSummary` / GROUP BY logic.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/lookup-query-logs.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/lookupQueryLogs.ts tests/lookup-query-logs.test.ts
git commit -m "$(cat <<'EOF'
feat(lookup): resolve miss query logs and expose resolved fields

EOF
)"
```

---

### Task 3: Route `PATCH /api/lookup-logs/:id/resolve`

**Files:**
- Modify: `src/routes/lookupLogs.ts`
- Modify: `tests/lookup-logs-route.test.ts`

- [ ] **Step 1: Write failing route tests**

Update the mock at top of `tests/lookup-logs-route.test.ts`:

```typescript
const listLookupQueryLogs = vi.fn();
const deleteLookupQueryLog = vi.fn();
const resolveLookupQueryLog = vi.fn();

vi.mock('../src/services/lookupQueryLogs.js', () => ({
  listLookupQueryLogs: (...a: unknown[]) => listLookupQueryLogs(...a),
  deleteLookupQueryLog: (...a: unknown[]) => deleteLookupQueryLog(...a),
  resolveLookupQueryLog: (...a: unknown[]) => resolveLookupQueryLog(...a),
}));
```

In each `beforeEach`, also `resolveLookupQueryLog.mockReset()`.

Add:

```typescript
describe('PATCH /api/lookup-logs/:id/resolve', () => {
  beforeEach(() => {
    listLookupQueryLogs.mockReset();
    deleteLookupQueryLog.mockReset();
    resolveLookupQueryLog.mockReset();
    vi.resetModules();
  });

  it('resolves and returns payload', async () => {
    resolveLookupQueryLog.mockResolvedValueOnce({
      ok: true,
      id: 12,
      resolved_at: '2026-12-12T02:00:00.000Z',
      resolved_qid: 'QL_1',
    });
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp())
      .patch('/api/lookup-logs/12/resolve')
      .send({ wikidata_qid: 'QL_1' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      id: 12,
      resolved_at: '2026-12-12T02:00:00.000Z',
      resolved_qid: 'QL_1',
    });
    expect(resolveLookupQueryLog).toHaveBeenCalledWith(12, 'QL_1');
  });

  it('rejects invalid id', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp())
      .patch('/api/lookup-logs/abc/resolve')
      .send({ wikidata_qid: 'QL_1' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
    expect(resolveLookupQueryLog).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/lookup-logs-route.test.ts`

Expected: FAIL — 404 on PATCH (route missing) or mock not wired

- [ ] **Step 3: Implement route**

In `src/routes/lookupLogs.ts`:

```typescript
import {
  deleteLookupQueryLog,
  listLookupQueryLogs,
  resolveLookupQueryLog,
} from '../services/lookupQueryLogs.js';

// … existing GET and DELETE …

lookupLogsRouter.patch(
  '/:id/resolve',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    const wikidata_qid = req.body?.wikidata_qid;
    const data = await resolveLookupQueryLog(id, wikidata_qid);
    res.json(data);
  }),
);
```

Mount order: keep `GET /` and `DELETE /:id`; add `PATCH /:id/resolve` on the same router (Express matches method+path; no conflict with DELETE).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/lookup-logs-route.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/routes/lookupLogs.ts tests/lookup-logs-route.test.ts
git commit -m "$(cat <<'EOF'
feat(api): add PATCH /api/lookup-logs/:id/resolve

EOF
)"
```

---

### Task 4: Viewer UI — 补录 expand + submit

**Files:**
- Modify: `public/lookup-logs.html`
- Modify: `public/lookup-logs.js`

- [ ] **Step 1: Add CSS for resolved badge + expand form**

In `public/lookup-logs.html` `<style>`, add (reuse existing token vars):

```css
      .logs-table .badge--resolved {
        margin-left: 4px;
        background: color-mix(in srgb, var(--ink-soft) 18%, transparent);
        color: var(--ink-soft);
      }

      .logs-create-row td {
        padding: 10px 12px 14px;
        background: color-mix(in srgb, var(--paper) 92%, var(--ink) 8%);
        border-bottom: 1px solid color-mix(in srgb, var(--ink) 12%, transparent);
      }

      .logs-create-form {
        display: grid;
        gap: 8px;
        max-width: 52rem;
      }

      .logs-create-form .rail__create-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }

      .logs-create-form .rail__create-actions {
        display: flex;
        gap: 8px;
        align-items: center;
      }

      .logs-create-form .field__label {
        display: block;
        font-size: 12px;
        color: var(--ink-soft);
        margin-bottom: 2px;
      }

      .logs-create-error {
        margin: 0;
        color: #a33;
        font-size: 13px;
      }

      .logs-table .col-actions {
        white-space: nowrap;
      }

      .logs-table .col-actions .btn {
        margin-right: 4px;
      }
```

- [ ] **Step 2: Extend row render + actions**

In `public/lookup-logs.js`:

1. Track expand state and country cache:

```javascript
let expandedId = null;
let createCountries = [];
```

2. Update `statusBadge` usage in `renderRows` so resolved rows show an extra badge:

```javascript
function resolvedBadge(row) {
  if (!row.resolved_at) return '';
  const qid = row.resolved_qid || '';
  return `<span class="badge badge--resolved" title="${escapeHtml(qid)}">resolved</span>`;
}
```

In the status cell:

```javascript
          <td class="col-status">${statusBadge(row.match_status)}${resolvedBadge(row)}</td>
```

3. Actions cell — show 补录 only for unresolved miss:

```javascript
          <td class="col-actions">
            ${
              row.match_status === 'miss' && !row.resolved_at
                ? `<button type="button" class="btn btn--secondary js-create-log" data-id="${escapeHtml(row.id)}" aria-label="补录">补录</button>`
                : ''
            }
            <button type="button" class="btn btn--secondary js-delete-log" data-id="${escapeHtml(row.id)}" aria-label="删除">删</button>
          </td>
```

4. After building `rowsEl.innerHTML`, if `expandedId` is still on this page, re-open the expand for that id by reading row data from a `data-row` JSON attribute **or** keep a `lastItems` array:

```javascript
let lastItems = [];

function renderRows(items) {
  lastItems = items || [];
  // … existing map …
  // after setting innerHTML:
  if (expandedId != null) {
    const still = lastItems.find((r) => Number(r.id) === Number(expandedId));
    if (still && still.match_status === 'miss' && !still.resolved_at) {
      openCreateForm(still);
    } else {
      expandedId = null;
    }
  }
}
```

- [ ] **Step 3: Implement form open / close / prefill / submit**

Add helpers (same field set as homepage `create-attraction-form`; UNESCO toggle optional — include heritage select + unesco field like homepage):

```javascript
function closeCreateForm() {
  rowsEl.querySelectorAll('tr.logs-create-row').forEach((tr) => tr.remove());
  expandedId = null;
}

function typeOptions() {
  const types = [
    '国家公园',
    '城堡',
    '宫殿',
    '博物馆',
    '考古遗址',
    '美术馆',
    '主题公园',
    '动物园',
    '植物园',
    '自然',
    '水族馆',
    '文化',
    '地铁站',
  ];
  return types.map((t) => `<option value="${t}">${t}</option>`).join('');
}

function countryOptions(selected) {
  // facets countries are `{ name, continent, count }` (same as homepage `renderCreateCountryOptions`)
  const names = [...createCountries]
    .map((c) => c.name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'zh'));
  const opts = ['<option value="">请选择国家</option>'];
  for (const name of names) {
    opts.push(
      `<option value="${escapeHtml(name)}"${name === selected ? ' selected' : ''}>${escapeHtml(name)}</option>`,
    );
  }
  return opts.join('');
}

async function ensureCountries() {
  if (createCountries.length) return;
  const res = await fetch('/api/geo/facets');
  if (!res.ok) throw new Error(`国家列表加载失败 HTTP ${res.status}`);
  const data = await res.json();
  createCountries = data.countries || [];
}

function openCreateForm(row) {
  closeCreateForm();
  expandedId = Number(row.id);
  const dataTr = rowsEl.querySelector(`tr[data-id="${CSS.escape(String(row.id))}"]`);
  if (!dataTr) {
    expandedId = null;
    return;
  }

  const prefZh = row.name_zh || '';
  const prefEn = row.name || '';
  const prefCountry = row.country || '';

  const tr = document.createElement('tr');
  tr.className = 'logs-create-row';
  tr.dataset.forId = String(row.id);
  tr.innerHTML = `
    <td colspan="11">
      <form class="logs-create-form js-create-form">
        <label class="field">
          <span class="field__label">Wikidata QID（可空，空则自动 QL_）</span>
          <input type="text" name="wikidata_qid" class="input" placeholder="Q12345" autocomplete="off" />
        </label>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">中文名</span>
            <input type="text" name="name_zh" class="input" autocomplete="off" value="${escapeHtml(prefZh)}" />
          </label>
          <label class="field">
            <span class="field__label">英文名</span>
            <input type="text" name="name_en" class="input" autocomplete="off" value="${escapeHtml(prefEn)}" />
          </label>
        </div>
        <label class="field">
          <span class="field__label">国家（必填）</span>
          <select name="countries_zh" class="input js-create-country" required>
            ${countryOptions(prefCountry)}
          </select>
        </label>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">类型</span>
            <select name="type_zh" class="input">
              <option value="">（空）</option>
              ${typeOptions()}
            </select>
          </label>
          <label class="field">
            <span class="field__label">类型组</span>
            <select name="type_group" class="input">
              <option value="">（空）</option>
              <option value="core">core</option>
              <option value="museum">museum</option>
              <option value="arch">arch</option>
              <option value="historic">historic</option>
              <option value="garden">garden</option>
            </select>
          </label>
        </div>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">纬度</span>
            <input type="number" name="lat" class="input" step="any" />
          </label>
          <label class="field">
            <span class="field__label">经度</span>
            <input type="number" name="lon" class="input" step="any" />
          </label>
        </div>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">世界遗产</span>
            <select name="is_world_heritage" class="input js-create-heritage">
              <option value="false" selected>否</option>
              <option value="true">是</option>
            </select>
          </label>
          <label class="field js-unesco-field" hidden>
            <span class="field__label">UNESCO ID</span>
            <input type="text" name="unesco_id" class="input" placeholder="遗产编号" />
          </label>
        </div>
        <label class="field">
          <span class="field__label">游览热度分 tour_score（可空）</span>
          <input type="number" name="tour_score" class="input" step="1" placeholder="越高列表越靠前" />
        </label>
        <div class="rail__create-actions">
          <button type="submit" class="btn btn--primary">保存</button>
          <button type="button" class="btn btn--secondary js-create-cancel">取消</button>
        </div>
        <p class="rail__create-hint">中/英文名至少填一个；国家必选。保存后将标记本条日志为 resolved。</p>
        <p class="logs-create-error js-create-error" hidden></p>
      </form>
    </td>
  `;
  dataTr.after(tr);

  const form = tr.querySelector('.js-create-form');
  const heritage = form.querySelector('.js-create-heritage');
  const unescoField = form.querySelector('.js-unesco-field');
  const syncUnesco = () => {
    unescoField.hidden = String(heritage.value) !== 'true';
  };
  heritage.addEventListener('change', syncUnesco);
  syncUnesco();

  form.querySelector('.js-create-cancel').addEventListener('click', () => closeCreateForm());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCreateSubmit(form, row);
  });
}

async function resolveLog(id, wikidata_qid) {
  const res = await fetch(`/api/lookup-logs/${id}/resolve`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wikidata_qid }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return body;
}

async function handleCreateSubmit(form, row) {
  const errEl = form.querySelector('.js-create-error');
  errEl.hidden = true;
  errEl.textContent = '';

  const fd = new FormData(form);
  const name_zh = String(fd.get('name_zh') || '').trim();
  const name_en = String(fd.get('name_en') || '').trim();
  const countries_zh = String(fd.get('countries_zh') || '').trim();
  if (!name_zh && !name_en) {
    errEl.textContent = '请填写中文名或英文名';
    errEl.hidden = false;
    return;
  }
  if (!countries_zh) {
    errEl.textContent = '请填写国家';
    errEl.hidden = false;
    return;
  }

  const payload = {
    wikidata_qid: String(fd.get('wikidata_qid') || '').trim() || undefined,
    name_zh: name_zh || undefined,
    name_en: name_en || undefined,
    countries_zh,
    type_zh: String(fd.get('type_zh') || '').trim() || undefined,
    type_group: String(fd.get('type_group') || '').trim() || undefined,
    unesco_id: String(fd.get('unesco_id') || '').trim() || undefined,
    is_world_heritage: String(fd.get('is_world_heritage') || 'false'),
  };
  const lat = String(fd.get('lat') || '').trim();
  const lon = String(fd.get('lon') || '').trim();
  const tour_score = String(fd.get('tour_score') || '').trim();
  if (lat) payload.lat = Number(lat);
  if (lon) payload.lon = Number(lon);
  if (tour_score) payload.tour_score = Number(tour_score);

  let qid = payload.wikidata_qid;

  try {
    const res = await fetch('/api/attractions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409 && qid) {
      // attraction already exists with this QID — proceed to resolve only
    } else if (!res.ok) {
      const msg = body?.error?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    } else {
      qid = body.attraction?.wikidata_qid || qid;
      if (qid) {
        const qidInput = form.querySelector('input[name="wikidata_qid"]');
        if (qidInput) qidInput.value = qid;
      }
    }
    if (!qid) throw new Error('补录成功但未返回 QID');

    await resolveLog(row.id, qid);
    closeCreateForm();
    await load();
  } catch (err) {
    errEl.textContent = `补录失败: ${err.message}`;
    errEl.hidden = false;
  }
}
```

Wire click on `.js-create-log` (alongside existing delete handler):

```javascript
rowsEl.addEventListener('click', async (ev) => {
  const createBtn = ev.target.closest('.js-create-log');
  if (createBtn && rowsEl.contains(createBtn)) {
    const id = Number(createBtn.getAttribute('data-id'));
    const row = lastItems.find((r) => Number(r.id) === id);
    if (!row) return;
    if (expandedId === id) {
      closeCreateForm();
      return;
    }
    try {
      await ensureCountries();
      openCreateForm(row);
    } catch (err) {
      summaryEl.textContent = `补录表单打开失败: ${err.message}`;
    }
    return;
  }

  const btn = ev.target.closest('.js-delete-log');
  if (!btn || !rowsEl.contains(btn)) return;
  const id = Number(btn.getAttribute('data-id'));
  if (!Number.isFinite(id)) return;
  deleteLog(id);
});
```

- [ ] **Step 4: Manual smoke (optional)**

With migrated DB + `npm run dev`: open `/lookup-logs.html`, find a miss row, 补录 → prefill → save → row shows `resolved`, 补录 button gone; summary miss count unchanged.

- [ ] **Step 5: Commit**

```bash
git add public/lookup-logs.html public/lookup-logs.js
git commit -m "$(cat <<'EOF'
feat(ui): miss-row补录 form with resolve on lookup logs

EOF
)"
```

---

### Task 5: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document resolve + UI**

In 「`lookup_query_logs`」:

- Change the bullet that says no PUT/PATCH — note `PATCH /api/lookup-logs/:id/resolve` marks miss logs resolved after补录.
- UI bullet: miss 行可「补录」（页内展开，预填后 `POST /api/attractions` 再 resolve）；已 resolved 仍出现在列表；噪声继续「删」。
- Extend sample `items[]` JSON with `"resolved_at": null, "resolved_qid": null`.
- Note: `summary` 仍只按 `match_status`；resolved 不改变命中率口径。

In API 摘要 table, add:

```markdown
| PATCH | `/api/lookup-logs/:id/resolve` | 将 `miss` 日志标为已处理；body `{ "wikidata_qid" }`；幂等；详见「lookup_query_logs」 |
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "$(cat <<'EOF'
docs: document lookup-logs miss补录 and resolve API

EOF
)"
```

---

### Task 6: Full verification

- [ ] **Step 1: Typecheck + unit tests**

Run:

```bash
npm run typecheck
npx vitest run tests/migrate-sql.test.ts tests/lookup-query-logs.test.ts tests/lookup-logs-route.test.ts
```

Expected: all PASS; typecheck clean.

- [ ] **Step 2: Migrate against local DB (if `MYSQL_HOST` configured)**

Run: `npm run migrate`

Expected: `added lookup_query_logs.resolved_at/resolved_qid columns` or skip if present; ends with `migrate ok`.

- [ ] **Step 3: Final commit only if Step 1–2 left dirty fixes**

If verification forced small fixes, commit them; otherwise done.

---

## Spec coverage (self-review)

| Spec requirement | Task |
|------------------|------|
| Schema `resolved_at` / `resolved_qid` + migrate | Task 1 |
| List returns resolved fields; summary unchanged | Task 2 |
| `PATCH .../resolve` miss-only, idempotent, 404/400 | Tasks 2–3 |
| UI: 补录 button only unresolved miss; not row-click | Task 4 |
| Inline expand form; homepage field set; prefill A | Task 4 |
| POST attractions then PATCH resolve | Task 4 |
| Half-success: QID written back; 409 + same QID → resolve only | Task 4 |
| Resolved still listed; delete for noise | Task 4 (no hide; keep 删) |
| No ambiguous / alias / filter / ignore button | Not implemented |
| README | Task 5 |

**Placeholders:** none. **Types:** `resolved_at: string \| null`, `resolved_qid: string \| null` on list rows; resolve response always non-null strings after success.
