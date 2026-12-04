# Wikidata 扩名单补录与景点级别（catalog_tier）设计

日期：2026-12-04  
状态：已评审待实现  
来源：brainstorming（`wikidata_major_attractions.xlsx` 补录可行性）

## 目标

从 `docs/data/wikidata_major_attractions.xlsx` 按规则**增量补录**景点元数据（不含图片），并为景点引入可长期维护的**级别**字段，便于管理台筛选，以及后续按级别提供查图 API。

## 背景与可行性结论

- 库内默认主数据来自 `tour_common_attractions.xlsx`（约 11,125 条）。
- `wikidata_major_attractions.xlsx` 约 67,908 条；与常用表列大体兼容（QID、中英名、国家、坐标等）。
- 现有 `scripts/import-attractions.ts` 为 **upsert**，若直接灌 major 全表会用较瘦字段**覆盖**常用行的 `tour_score` / `type_group` 等，不可取。
- major 表缺 `type_group`、`tour_score`、`is_world_heritage`；多余列可进 `meta_json`。
- 抽样：有中文名约 19.5k；相对常用表增量且 `name_zh`+数值 `sitelinks` 约 9.7k；其中 `sitelinks ≥ 6` 约 **+3.6k**。

**结论：可行。** 采用专用增量脚本 + 级别列，不复用 upsert 全量导入路径。

## 非目标（本期不做）

- 导入 `heavy`（重度）数据
- 修改 `GET /api/v1/lookup` 默认语义或实现 `tier` 查询参数
- 改图片上传 / OSS / 审核状态机
- 将 UNESCO 专项表并入本流程
- 把 `docs/data/*.xlsx` 纳入 git

## 级别模型

`attractions.catalog_tier`：

| 值 | 中文 | 含义 | 本期数据 |
|----|------|------|----------|
| `light` | 轻度 | 常用主表（旅行常用景点） | 已有行迁移/回填为 `light` |
| `medium` | 中度 | Wikidata 扩名单：`name_zh` 非空且 `sitelinks ≥ 6`，且 QID 原先不在库 | 由专用脚本 INSERT |
| `heavy` | 重度 | 更宽的 major 余量（规则待定，例如有中文名但不满足中度门槛） | **仅预留枚举，不导入** |

包含关系（供**后续** lookup API 约定，本期不实现）：

```text
light ⊂ medium ⊂ heavy
```

日后对外参数建议：`tier=light|medium|heavy` 表示「最多扩到该级」——例如 `tier=medium` 匹配 light+medium 景点。

管理台列表筛选的 `tier` 参数语义不同：**精确匹配**该级（见下）。

## 架构与数据流

```text
wikidata_major_attractions.xlsx
  → scripts/import-wikidata-major.ts
  → 过滤 name_zh 非空 且 sitelinks ≥ 6
  → 跳过已存在 wikidata_qid（INSERT only）
  → INSERT catalog_tier='medium' + meta 打标
  → 管理台 / GET /api/attractions?tier=… 可筛
  → lookup 现行行为不变（三级均可被名称命中）
```

组件：

- `scripts/import-wikidata-major.ts` + `npm run import:wikidata-major`
- 复用 `normalizeAttractionFields`（或薄封装）映射核心列
- `schema.ts` / migrate：新增 `catalog_tier`
- 管理台：级别筛选与行内标签
- 列表/详情 API：返回并支持 `tier` 精确过滤

## Schema

在 `attractions` 增加：

```sql
catalog_tier ENUM('light','medium','heavy') NOT NULL DEFAULT 'light',
KEY idx_attractions_catalog_tier (catalog_tier)
```

迁移要求：

- 已有行在加列后均为 `light`（DEFAULT 或显式 UPDATE）。
- 不删改其它列；无需回填 `tour_score`。

## 字段映射（medium 导入）

**写入列：**

| 列 | 规则 |
|----|------|
| `wikidata_qid` | 必填；空或非法则跳过该行 |
| `name_zh` / `name_en` | 过滤要求 `name_zh` 非空；`name_en` 可空 |
| `countries_zh` | 可空；有则派生 `country_primary_zh` |
| `type_zh` | 可空 |
| `type_group` | major 无列 → `NULL` |
| `lat` / `lon` | 可空；非法数字 → 跳过该行 |
| `unesco_id` | 可空 |
| `tour_score` | major 无列 → `NULL` |
| `is_world_heritage` | `unesco_id` 非空 **或** `matched_filters` 含 unesco 相关标记 → `1`，否则 `0` |
| `catalog_tier` | 固定 `'medium'` |
| `meta_json` | xlsx 非核心列原样收入，并追加下方审计字段 |

**`meta_json` 审计字段（强制）：**

- `source`: `"wikidata_major"`
- `import_filter`: `{ "name_zh": true, "sitelinks_gte": 6 }`
- `imported_at`: 写入时 ISO 时间戳

查询与产品筛选以 **`catalog_tier` 为准**；`meta_json.source` 仅供审计与排障。

## 写入与 CLI 语义

- 默认文件：`docs/data/wikidata_major_attractions.xlsx`（argv 可覆盖路径）。
- **只 INSERT**；已存在 `wikidata_qid` → skip，**永不 UPDATE**（保护 light 常用行不被降级或瘦字段覆盖）。
- 支持 `--dry-run`：完整过滤与计数，零写库。
- 建议汇总日志：`read` / `filtered_out` / `already_exists` / `inserted`（或 `would_insert`）/ `row_errors`。
- 单行映射失败：`row_errors++`，继续；连接/事务级失败：中止并回滚当前批次。
- 可重复执行：第二次对同一库 `inserted` 应为 0（除非源文件新增合格 QID）。

常用表导入脚本（`import:attractions`）本期一并小改：`INSERT` 新行时 `catalog_tier='light'`；`ON DUPLICATE KEY UPDATE` **不修改**已有行的 `catalog_tier`（避免把 medium 误盖回 light，也避免其它来源被冲掉）。

人工创建 `POST /api/attractions`：默认 `catalog_tier='light'`。

## 管理台与 API（本期）

**管理台**

- 列表增加级别筛选：全部 / 轻度 / 中度 / 重度。
- 列表行显示级别标签；可与现有图片状态、大洲/国家筛选叠加。
- 详情只读展示 `catalog_tier`。

**API**

- `GET /api/attractions`：可选 `tier=light|medium|heavy`，**精确匹配**；非法值 400。
- 列表与详情响应包含 `catalog_tier`。
- Geo facets：与列表共用同一 where（含 `tier`）时跟随过滤；若实现过重，允许 facets 忽略 `tier`（实现时优先跟随）。

**明确不做**

- lookup 的 `tier` 参数与「最多扩到」语义（仅文档约定）。

## 测试与验收

**单测**

- 过滤边界：无中文名、`sitelinks` 5 vs 6。
- `is_world_heritage` 派生。
- INSERT only：已存在 QID 不更新；新行 `catalog_tier='medium'`。
- 列表 `tier` 参数校验与过滤。

**有库验收**

1. migrate 后已有行为 `light`，列与索引存在。
2. dry-run 行数不变，计数合理（would_insert 约数千量级，随库内已有 QID 变化）。
3. 正式导入后新行为 `medium`；常用行仍为 `light` 且核心字段未被覆盖。
4. 管理台轻度/中度筛选可区分；二次导入插入数为 0。

**成功标准**

- 脚本可重入、不覆盖常用数据、不写入 heavy、lookup 默认行为不变。

## 后续（不在本期）

- 定义并导入 `heavy` 规则与脚本模式（可与 medium 共用过滤框架）。
- `GET /api/v1/lookup?tier=`「最多扩到」语义。
- 若 tier 筛选成为热点路径，保持 ENUM 列即可；无需再依赖 `meta_json`。

## 决策记录

- 补录策略：筛选子集，非整表。
- 过滤：`name_zh` + `sitelinks ≥ 6`。
- 冲突：只插入缺失 QID。
- 区分方式：正式列 `catalog_tier`（非仅 meta）；meta 保留 source 审计。
- 级别含义：A 方案（light=常用，medium=本次扩名单，heavy=更宽余量）。
- 本期范围：A（回填 light + 导入 medium；heavy 预留）。
- 实现入口：专用脚本（方案 2），不把 flag 缠进常用 upsert 导入。
