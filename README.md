# sugo-images-db

TypeScript / Express 景点图库：从 xlsx 导入常用景点、本地上传 / Pexels·Unsplash 拉取与人工审核（pending → confirmed / rejected），并按中英文名只读查询已确认图片。图片写入阿里云 OSS（内网写、公网读）；管理页预览走 OSS 图片处理压缩。

## 本地启动

```bash
cp .env.example .env   # 填入 RDS + OSS（含 PUBLIC_ENDPOINT）；图库拉取需 Pexels/Unsplash keys
npm install
npm run migrate
npm run import:attractions
npm run dev
```

导入默认读取 `docs/data/tour_common_attractions.xlsx`（约 1.1 万条常用景点）。该文件目前未纳入 git，请从项目主目录或数据源拷贝到上述路径后再执行 `npm run import:attractions`；也可传入自定义路径：`npx tsx scripts/import-attractions.ts /path/to/file.xlsx`。

**扩名单导入（Wikidata 中度景点）**：`npm run import:wikidata-major` 默认读取 `docs/data/wikidata_major_attractions.xlsx`（同样未纳入 git，勿将 `docs/data/*.xlsx` 提交进仓库）。仅 **INSERT**：库中已有 QID 跳过、不更新；新行 `catalog_tier='medium'`。入库前过滤：`name_zh` 非空且 `sitelinks ≥ 6`。可先演练：`npm run import:wikidata-major -- --dry-run`（输出 JSON 含 `would_insert` 等计数，不写库）。自定义路径：`npm run import:wikidata-major -- --dry-run /path/to/file.xlsx`。

**跟团热门国重度扩名单（Wikidata SPARQL，B 档）**：`npm run import:wikidata-we-heavy` 在线查询 Wikidata，为 **欧洲经典**（英国、德国、法国、西班牙、希腊、瑞士、葡萄牙、奥地利、荷兰、比利时、捷克、匈牙利、波兰；意大利已在库，本轮不导入）+ **北美/俄罗斯**（美国、加拿大、俄罗斯）+ **中亚五斯坦**（哈萨克斯坦、乌兹别克斯坦、吉尔吉斯斯坦、塔吉克斯坦、土库曼斯坦）+ **非洲热门**（埃及、摩洛哥、南非、肯尼亚、坦桑尼亚）+ **热门海岛**（马尔代夫、毛里求斯、塞舌尔、斯里兰卡、斐济）+ **东亚/东南亚短线**（中华人民共和国、日本、韩国、泰国、马来西亚、新加坡、越南、印度尼西亚、柬埔寨、菲律宾）增量插入 `catalog_tier='heavy'`。不加 `--country` 即一次跑完全部上述国家。门槛：英文名非空、`sitelinks ≥ 6`；中文名有则填。收录博物馆、古迹、城堡教堂、公园、地标、市政厅、桥梁、广场、图书馆等；**排除**餐厅、酒吧、咖啡馆、夜店、酒店及演出/活动类实体（剧场等建筑场所可进）。仅 INSERT、已有 QID 跳过。演练：`npm run import:wikidata-we-heavy -- --dry-run`；单国：`--country=日本`；封顶：`--limit=100`。

**景点级别 `catalog_tier`**（管理台与列表 API 筛选用）：

| 值 | 含义 | 典型来源 |
|----|------|----------|
| `light` | 轻度 | 常用表 `import:attractions` 新插入行；存量行 migrate 后默认为 `light` |
| `medium` | 中度 | `import:wikidata-major` 新插入行 |
| `heavy` | 重度 | `import:wikidata-we-heavy` 跟团热门国（欧+短线）扩名单新插入行 |

常用表 upsert 时 INSERT 设 `light`，`ON DUPLICATE KEY UPDATE` **不修改**已有行的 `catalog_tier`。人工 `POST /api/attractions` 默认 `light`。

默认监听 **`0.0.0.0:1016`**（`HOST` / `PORT` 可覆盖）。本机打开 `http://127.0.0.1:1016/`；远程用服务器公网/内网 IP + 端口访问。

其他脚本：

| 命令 | 说明 |
|------|------|
| `npm run build` | 编译到 `dist/` |
| `npm start` | 运行编译产物 |
| `npm test` | Vitest 单元与 API 测试 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run backfill:country` | 按 `countries_zh` 回填 `country_primary_zh`（migrate 后或存量数据） |
| `npm run import:wikidata-major` | 从 Wikidata 扩名单 xlsx **仅插入**中度景点（见上文过滤与 `--dry-run`） |
| `npm run import:wikidata-we-heavy` | Wikidata SPARQL 跟团热门国（欧+美加俄+五斯坦+非洲+海岛+中国+日韩东南亚）**仅插入**重度景点（`--dry-run` / `--country=` / `--limit=`） |
| `npm run import:lookup-logs` | 从 `logs/lookup/*.jsonl` 导入 lookup 查询日志到 `lookup_query_logs`；`--dry-run` 仅预演；重复运行会重复插入 |
| `npm run migrate:oss` | 将本地 `uploads/` 存量图上传到 OSS 并删除本地副本 |

导入与回填会写入 `country_primary_zh`（取 `countries_zh` 中 `|` 分隔的第一段），供大洲/国家筛选索引。

### OSS 图片存储

- **写入**：上传 / 图库拉取时经内网 `OSS_ENDPOINT` 同步 `put`；`file_path` 存 object key（`{qid}/{uuid}.ext`）；成功后不保留本地主副本
- **读取**：私有桶用公网 endpoint **签名 URL**（约 2 小时有效）；管理页缩略图/主预览带 `x-oss-process`。注意：在本测试/阶段，`/api/v1/lookup` 不返回图片 URL（管理台详情与已确认图片的行为不变，仍使用签名 URL）；
- **删除**：`DELETE /api/images/:id` 删库行并删除 OSS 对象
- **存量**：配齐 OSS 变量且 health 正常后执行 `npm run migrate:oss`

未配置 OSS 时上传会失败（不再静默只写本地）。

## 名称查找与查询日志

### 管理台主页查找

- UI：`http://127.0.0.1:1016/` 搜索框
- API：`GET /api/attractions?q=&filter=&page=&pageSize=&continent=&country=&tier=`
- 匹配：主名 `LIKE`（`name_zh` / `name_en`）+ `attraction_aliases.alias_norm` 精确；精确命中优先
- **不**写入 `lookup_query_logs`

### 对外 lookup（身份检索）

- `GET /api/v1/lookup?name=&name_zh=`（`name` 必填；`name_zh` 可选）
- 与主页 `q=` 同一套名称匹配（`buildNameMatchParts`）；**不支持** `tier`
- `name_zh` 可选；**仅写入** `lookup_query_logs`，**不参与**匹配
- 本期不返回图片 URL
- **副作用**：非空查询在成功或异常路径均 best-effort `INSERT` 到 `lookup_query_logs`；日志行可包含可选 `name_zh`（未传时为 `NULL`）；表里仍保留可空 `country` 供后续回填，lookup **不**接收 `country`

**请求示例：**

```http
GET /api/v1/lookup?name=Eiffel%20Tower&name_zh=%E5%9F%83%E8%8F%B2%E5%B0%94%E9%93%81%E5%A1%94
```

也可只传英文名（兼容旧调用方）：

```http
GET /api/v1/lookup?name=Eiffel%20Tower
```

**响应示例（形状不变）：**

```json
{
  "results": [
    {
      "wikidata_qid": "Q243",
      "name_zh": "埃菲尔铁塔",
      "name_en": "Eiffel Tower"
    }
  ],
  "match_status": "ok"
}
```

- `match_status`：`ok`（恰 1 条）/ `miss`（0 条）/ `ambiguous`（≥2 条）；`results` 最多 5 条
- 缺 `name` 或空白 → `400` `{ "error": { "code": "VALIDATION", "message": "name required" } }`

### `lookup_query_logs`

- **写入**：`GET /api/v1/lookup`（主路径）；`npm run import:lookup-logs`（从 `logs/lookup/*.jsonl` 批量导入）
- **读取**：`GET /api/lookup-logs?page=&pageSize=` → `{ summary, page, pageSize, total, items }`（`summary` 含 `ok` / `miss` / `ambiguous` 计数与 3 位小数占比；仍只按 `match_status` 统计，`resolved` 不改变命中率口径）
- **处理**：`PATCH /api/lookup-logs/:id/resolve` → body `{ "wikidata_qid" }`；将 `miss` 日志标为已处理（写 `resolved_at` / `resolved_qid`）；幂等（已 resolved 再调仍成功）；仅 `miss` 可 resolve
- **删除**：`DELETE /api/lookup-logs/:id` → `{ ok: true }`；不存在则 404
- UI：`http://127.0.0.1:1016/lookup-logs.html`；`miss` 行可「补录」（页内展开，预填后 `POST /api/attractions` 再 resolve）；已 resolved 仍出现在列表；噪声继续「删」

**日志列表 `items[]` 字段（含新增 `name_zh`）：**

```json
{
  "id": 12,
  "queried_at": "2026-12-11T10:00:00.000Z",
  "name": "Eiffel Tower",
  "name_norm": "eiffel tower",
  "name_zh": "埃菲尔铁塔",
  "match_status": "ok",
  "result_count": 1,
  "qids": ["Q243"],
  "duration_ms": 42,
  "error": null,
  "country": null,
  "resolved_at": null,
  "resolved_qid": null
}
```

未传 / 空白 `name_zh` 时该字段为 `null`。

## API 摘要

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | MySQL 连通性与 OSS 探测 |
| GET | `/api/attractions` | 列表；返回 `items`（含 `catalog_tier`）、`total`、`totalPages`、`stats.attractions`、`stats.annotated`；查询 `q`、`filter`、`page`、`pageSize`、`continent`、`country`、`tier=light\|medium\|heavy`。名称匹配见上一节「管理台主页查找」 |
| POST | `/api/attractions` | 人工补录景点；必填 `countries_zh` 且 `name_zh`/`name_en` 至少一个；`wikidata_qid` 可空（空则生成 `QL_`）；派生 `country_primary_zh`；`meta_json.source=manual` |
| GET | `/api/geo/facets` | 大洲/国家级联选项与计数；可选 `continent=` 只返回该洲国家 |
| GET | `/api/attractions/:qid` | 景点详情；`includeRejected=1` 含已拒绝图；另返回 `aliases`（已过滤与主名重复项，zh→en→其他） |
| POST | `/api/attractions/:qid/images` | 上传图片（multipart `file` + 元数据字段） |
| POST | `/api/attractions/:qid/images/from-stock` | 从 Pexels/Unsplash 结果下载入库（pending） |
| GET | `/api/stock/search?q=&providers=` | 图库检索；`providers=pexels,unsplash` |
| POST | `/api/images/:id/confirm` | 确认图片 |
| POST | `/api/images/:id/reject` | 拒绝图片 |
| DELETE | `/api/images/:id` | 硬删除图片（删库行 + OSS 对象） |
| GET | `/api/v1/lookup?name=&name_zh=` | 对外身份检索并写入 `lookup_query_logs`；`name_zh` 可选，详见上一节「对外 lookup」 |
| GET | `/api/lookup-logs?page=&pageSize=` | 查询日志分页 + `summary`；详见上一节「lookup_query_logs」 |
| PATCH | `/api/lookup-logs/:id/resolve` | 将 `miss` 日志标为已处理；body `{ "wikidata_qid" }`；幂等；详见「lookup_query_logs」 |
| DELETE | `/api/lookup-logs/:id` | 硬删除一条查询日志；详见上一节「lookup_query_logs」 |

列表地理筛选：`country` 精确匹配 `country_primary_zh`；仅传 `continent` 时匹配该洲映射国家（`其他` 为未映射或空）。二者与 `q` / `filter` 可叠加。

`stats.annotated`：至少有一张 `confirmed` 图的景点数。顶栏展示为 `已标注 annotated/attractions`。

写接口挂载 `optionalAuth` 中间件；本期不校验 JWT，始终放行。

错误响应形如 `{ "error": { "code": "...", "message": "..." } }`，常见状态码：400 校验、404 未找到、413 超大文件、415 不支持的 MIME、500/502 内部或上游错误。

## 图库拉取环境变量

| 变量 | 说明 |
|------|------|
| `UNSPLASH_ACCESS_KEY` | Unsplash 搜索必需 |
| `UNSPLASH_APPLICATION_ID` / `UNSPLASH_SECRET_KEY` | 可选预留 |
| `PEXELS_API_KEY_1`（及 `_2`…） | 至少一个；按数字后缀轮询 |
| `SEARCH_PEXELS_PER_PAGE` | 默认 5（1–80） |
| `SEARCH_UNSPLASH_PER_PAGE` | 默认 5（1–30） |

拉取入库后仍为 **pending**，需人工确认；元数据自动填 `source_platform` / `author` / `license` 等。

## 上传限制

- **格式**：`image/jpeg`、`image/png`、`image/webp`
- **大小**：单文件最大 **10MB**
- **必填元数据**（本地上传）：`source_platform`、`author`、`license`、`commercial_ok`
- **可选**：`source_url`、`attribution_required`、`notes`
 - 新图状态为 **pending**；已 confirm 的图片在管理台详情中可见（并返回签名 URL），但本期 `lookup` 接口为身份优先阶段，仅返回景点身份信息，不包含图片字段

## 本期非目标

- 登录 / JWT 强制鉴权（仅预留钩子）
- SerpApi / Google 图搜
- 私有桶签名 URL / 异步上传队列
- 多租户、批量自动审核、CDN 定制策略

## 测试

`npm test` 运行全部 Vitest 用例。`tests/e2e-api.test.ts` 在配置了 `MYSQL_HOST` 时会连真实数据库做端到端冒烟（使用 `QTEST_E2E` 并在结束时清理数据与 `uploads/QTEST_E2E`）。
