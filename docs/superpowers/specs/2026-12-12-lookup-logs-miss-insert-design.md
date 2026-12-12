# Lookup logs miss → 补录 + resolved

**Date:** 2026-12-12  
**Status:** Approved for planning  
**Source:** brainstorming; page `/lookup-logs.html`  
**Goal:** 运营在查询日志页对 `miss` 行一键打开与首页同款的补录表单（预填日志字段），创建景点后把该日志标为 `resolved`，从而用人工操作迭代景点库；列表不隐藏已处理行。

## Context

`GET /api/v1/lookup` 将每次非空查询写入 `lookup_query_logs`，`match_status` 为 `ok` / `miss` / `ambiguous`。独立页 `/lookup-logs.html` 已支持分页浏览、全表命中率摘要与硬删除。

今日痛点：`miss` 表示库中无命中，但运营无法在日志页直接补库；只能另开标定台手工补录，且日志与补录结果无关联，难以闭环「看 miss → 改库 → 记下已处理」。

已有能力可复用：

- `POST /api/attractions` 人工补录（可空 QID → `QL_`；必填国家；中/英名至少一个）
- 首页 `public/index.html` 补录表单字段集
- `GET /api/geo/facets` 国家选项

## Product decisions

| Topic | Decision |
|-------|----------|
| 触发方式 | 仅按钮「补录」，不点整行 |
| 覆盖状态 | **仅 `miss`**；`ambiguous` / `ok` 本期不做 |
| 表单位置 | 日志页内、该行下方展开；样式对齐首页补录 |
| 预填 | `name_zh` ← 日志 `name_zh`；`name_en` ← 日志 `name`；国家 ← 日志 `country`（常空则手选） |
| 写库路径 | 复用 `POST /api/attractions`，再 `PATCH` 标记 resolved |
| 已处理表示 | `resolved_at` + `resolved_qid`；**不**改 `match_status` |
| 列表 | 已 resolved **仍显示**；噪声继续用现有「删」 |
| 忽略按钮 | 不提供；删即丢弃 |

## Requirements

- `miss` 且未 resolved 的行显示「补录」按钮；已 resolved 或非 miss 不显示。
- 点「补录」展开行内表单（字段对齐首页）；同时最多展开一行。
- 提交：先创建景点，成功后再 resolve 该日志；成功后收起表单并更新该行（resolved 标记、去掉补录按钮）。
- `GET /api/lookup-logs` 的 `items` 返回 `resolved_at` / `resolved_qid`（可空）；`summary` 仍只按 `match_status` 计 ok/miss/ambiguous。
- Schema + migrate：新建库与已有库都能加上两列。
- Resolve 对已处理行幂等成功，不覆盖已有值。

## Non-goals

- `ambiguous` 消歧、选 QID、写别名。
- 把查询名自动写入 `attraction_aliases`（本期只建景点主名）。
- 按 resolved / miss 筛选 API 或 UI 开关。
- 取消 resolved、改绑 `resolved_qid`。
- 改变命中率口径或把 resolved 算进 `match_status`。
- 抽共享前端组件库；改首页补录行为。
- 强制登录 / JWT。

## Approach (chosen)

**方案 1：复用 `POST /api/attractions` + 独立 `PATCH /api/lookup-logs/:id/resolve`。**

拒绝：

- 原子「从日志创建景点」单接口 — 与首页补录路径分叉，事务耦合更大。
- 跳转首页深链补录 — 与「页内展开」产品选择不符，resolved 回写别扭。

半成功（景点已建、resolve 失败）：UI 提示错误，并把已返回的 `wikidata_qid` 写回表单 QID 字段；再次提交若遇同 QID `409`，则只补 resolve（避免空 QID 重试又新建一条）。

## Architecture

```text
Browser  /lookup-logs.html
  │  miss 行 [补录] → 行下展开表单（预填 name_zh、name_en←name、country）
  │
  ├─► POST /api/attractions          （现有 createAttraction）
  │     └─► attractions INSERT
  │
  └─► PATCH /api/lookup-logs/:id/resolve  { wikidata_qid }
        └─► lookup_query_logs SET resolved_at, resolved_qid
              （仅 match_status=miss；已 resolved 幂等）
```

### Schema

`lookup_query_logs` 增量列：

| Column | Type | Notes |
|--------|------|--------|
| `resolved_at` | `DATETIME(3) NULL` | 非空 = 已处理 |
| `resolved_qid` | `VARCHAR(32) NULL` | 补录得到的 QID |

- `src/schema.ts` 的 `CREATE TABLE` 含这两列。
- `scripts/migrate.ts` 对已有表 `ADD COLUMN`（与 `name_zh` 迁移同模式）。
- 不必为 resolved 单独建索引（本期列表仍按 `queried_at` 翻页；无筛选）。

### Resolve API

`PATCH /api/lookup-logs/:id/resolve`

Request:

```json
{ "wikidata_qid": "QL_xxx" }
```

Response `200`:

```json
{
  "ok": true,
  "id": 123,
  "resolved_at": "2026-12-12T03:00:00.000Z",
  "resolved_qid": "QL_xxx"
}
```

| Condition | Result |
|-----------|--------|
| id 不存在 | `404` |
| `match_status !== 'miss'` | `400 VALIDATION` |
| 缺/空 `wikidata_qid` | `400 VALIDATION` |
| 已有 `resolved_at` | `200` 幂等，返回已有值，不覆盖 |
| QID 是否存在于 `attractions` | 本期不校验 |

挂载：现有 `lookupLogsRouter`（`optionalAuth` 与 DELETE 一致即可）。

### List API

`GET /api/lookup-logs`：`items[]` 增加可空 `resolved_at`、`resolved_qid`；排序与 `summary` 不变。

### UI (`public/lookup-logs.html` + `lookup-logs.js`)

- 操作列：条件显示「补录」；保留「删」。
- 状态列：原 `match_status` badge；若 resolved 再显示轻量 `resolved`（`title` 可含 qid）。
- 展开行：复制首页补录字段集；国家选项 `GET /api/geo/facets`；预填规则见上。
- 取消 / 切换行：收起当前展开。
- 客户端校验对齐首页（中英至少一个 + 国家必填）。
- 成功路径：POST → PATCH resolve → 收起并刷新当前页或就地更新行。
- 错误：短文案；不静默吞掉 resolve 失败。

## Error handling

| Scenario | Behavior |
|----------|----------|
| 表单校验失败 | 不发请求 |
| POST attractions 失败 | 不调 resolve；日志保持未 resolved |
| POST 成功、resolve 失败 | 提示；QID 写回表单；可重试（409 + 同 QID → 只 resolve） |
| DELETE | 硬删整行（含 resolved 元数据） |

Lookup 主路径写日志行为不变；本功能不触碰 `lookupByName`。

## Testing

- Unit/service：`resolveLookupQueryLog` — 成功、非 miss 拒绝、幂等、404。
- Route：`PATCH .../resolve` 状态码与 body。
- Schema/migrate：两列出现在 DDL / migrate 断言。
- List：返回字段含 `resolved_at` / `resolved_qid`。
- 不做浏览器 e2e（与现仓 vitest 习惯一致）。

## Implementation notes

- 服务层放在 `src/services/lookupQueryLogs.ts`；路由 `src/routes/lookupLogs.ts`。
- README：补充 resolve 与日志页补录说明；注明 `summary` 不含 resolved 维度。
- 前端允许复制表单 markup，不强制与 `app.js` 抽共享模块。
