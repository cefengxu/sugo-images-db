# AGENTS.md

给在本仓库里改代码的代理用。架构以当前 `src/` 与 `public/` 为准；`PRODUCT.md`、早期 design spec 若与代码不一致，以代码和 `README.md` 为准。

## 项目概览

`sugo-images-db` 是景点图片搜集与标定服务：Express + TypeScript + MySQL，图片写入阿里云 OSS。运营在管理台人工上传 / 从 Pexels·Unsplash 拉取，经 `pending → confirmed | rejected` 审核后，`GET /api/v1/lookup` 按中英文名只读返回已确认图（供 tripgen / mk2html 使用）。

默认监听 `0.0.0.0:1016`。管理台为无打包静态页：`public/`。

## 硬约束（先读）

- **OSS 必配**：入库（本地上传、图库拉取）走 OSS `put`；未配置则 `502 OSS_NOT_CONFIGURED`，无静默「只写本地」主路径。
- **`file_path` = OSS object key**（`{qid}/{uuid}.ext`），不是持久本地路径；`/uploads` 静态与 URL 回退仅为兼容。
- **签名 URL ~2h**（`SIGN_EXPIRES_SEC = 7200`）：不要当永久链接。
- **`optionalAuth` 本期始终放行**（`src/middleware/auth.ts`）；写接口未强制 JWT。
- **lookup 只见 `confirmed`**；pending/rejected 不出现在 `/api/v1/lookup`；lookup **不按** `catalog_tier` 筛选（列表/地理 facets 可用 `tier=`）。
- **级别列 `catalog_tier`**：`light` / `medium` / `heavy`（轻度/中度/重度）；中度扩名单见 `npm run import:wikidata-major`；跟团热门国（欧+短线）重度见 `npm run import:wikidata-we-heavy`（`src/import/wikidataWeHeavy.ts`），勿提交 `docs/data/*.xlsx`。
- **本期非目标**：强制登录、SerpApi/Google 图搜、多租户、批量自动审核、异步上传队列。

## 目录地图

```
src/server.ts              # 入口：ensure uploadDir → createApp → listen
src/app.ts                 # Express 装配：JSON、静态、路由、errorHandler
src/config.ts              # dotenv + 类型化 env（MySQL / OSS / 图库）
src/schema.ts              # attractions / attraction_images DDL
src/db.ts                  # mysql2 pool
src/errors.ts              # AppError、asyncHandler、统一 JSON 错误形

src/routes/                # 薄路由：校验 / multer / 调 service
  health.ts                # GET /api/health
  stock.ts                 # GET /api/stock/search
  attractions.ts           # 列表/详情/上传/from-stock
  geo.ts                   # GET /api/geo/facets
  images.ts                # confirm / reject / DELETE
  lookup.ts                # GET /api/v1/lookup

src/services/              # 业务 + SQL
  attractions.ts           # 列表筛选、stats、详情+图
  images.ts                # 校验、OSS put、状态变更、删除
  lookup.ts                # 名称匹配排序 + 仅 confirmed
  geoFacets.ts             # 大洲/国家级联计数
  stockImport.ts           # 图库 URL 下载入库（pending）

src/oss/                   # ali-oss 写客户端、签名读 URL、health probe
src/stock/                 # Pexels / Unsplash 搜索与选图
src/geo/regions.ts         # 国家→大洲映射、primaryCountry
src/import/                # xlsx 行 → attraction 字段映射
src/middleware/auth.ts     # optionalAuth 桩

public/                    # 管理台（index.html / app.js / styles.css）
scripts/                   # migrate / import / backfill / migrate-local-to-oss
tests/                     # Vitest；e2e-api 在有 MYSQL_HOST 时连真库
docs/                      # 设计稿、任务、xlsx 数据源
```

路由挂载顺序见 `src/app.ts`：`/api/health` → `/api/stock` → `/api/attractions` → `/api/geo` → `/api/images` → `/api/v1/lookup`。

## 改哪里（快捷索引）

| 意图 | 优先看 |
|------|--------|
| 列表搜索 / `filter` / 大洲国家 | `services/attractions.ts`、`services/geoFacets.ts`、`geo/regions.ts` |
| 上传校验 / OSS 写入 / 删图 | `services/images.ts`、`oss/*`、`routes/attractions.ts`、`routes/images.ts` |
| 图库搜索与入库 | `stock/*`、`services/stockImport.ts`、`routes/stock.ts` |
| lookup 匹配与返回形 | `services/lookup.ts`、`routes/lookup.ts` |
| 表结构 / 迁移 | `schema.ts`、`scripts/migrate.ts` |
| 扩名单 / `catalog_tier` | `import/wikidataMajor.ts`、`import/wikidataWeHeavy.ts`、`scripts/import-wikidata-major.ts`、`scripts/import-wikidata-we-heavy.ts`、`scripts/import-attractions.ts` |
| 管理台 UI / 快捷键 | `public/app.js`、`public/styles.css`、`.impeccable/surfaces/admin.md` |

## 开发命令

```bash
cp .env.example .env   # MySQL + OSS（含 PUBLIC_ENDPOINT）；图库需 Pexels/Unsplash
npm install
npm run migrate
npm run import:attractions   # 默认 docs/data/tour_common_attractions.xlsx（常未入 git）
npm run import:wikidata-major   # 默认 docs/data/wikidata_major_attractions.xlsx；--dry-run 不写库
npm run import:wikidata-we-heavy # Wikidata SPARQL 跟团热门国 heavy（欧+美加俄+五斯坦+非洲+海岛+中国+日韩东南亚）；--dry-run / --country=日本 / --limit=N
npm run dev                  # tsx watch src/server.ts → http://127.0.0.1:1016/
npm test
npm run typecheck
npm run build && npm start
npm run backfill:country     # 回填 country_primary_zh
npm run migrate:oss          # 本地 uploads/ 存量上云并删本地副本
```

单测：`npx vitest run tests/<file>.test.ts`。e2e 使用 QID `QTEST_E2E`，结束后清理。

## 架构与数据流

```text
[管理台 public/]
    │  上传 multipart / 图库搜索+from-stock / confirm|reject
    ▼
routes → services
    │  put object（内网 OSS_ENDPOINT）
    ▼
OSS  object key = file_path
    +
MySQL attraction_images.status = pending
    │  POST confirm | reject
    ▼
confirmed ──► GET /api/v1/lookup?name=  （签名公网 URL，约 2h）
rejected  ──► 管理详情可 includeRejected=1；lookup 不可见
```

领域要点：

- 景点主键 `wikidata_qid`；地理筛选用 `country_primary_zh`（`countries_zh` 的 `|` 首段）；列表 `tier=` 精确匹配 `catalog_tier`。
- 新图一律 `pending`；本地上传必填许可元数据；图库拉取自动填 `source_platform` / `author` / `license` 等，仍需人工确认。
- 错误响应：`{ "error": { "code", "message" } }`（见 `errors.ts`）。

## 文档指针

- 人读启动与完整 API 表：[`README.md`](README.md)
- 表 DDL：[`src/schema.ts`](src/schema.ts)
- 产品意图（可能滞后）：[`PRODUCT.md`](PRODUCT.md)
- 设计史：[`docs/superpowers/specs/`](docs/superpowers/specs/)（早期「仅本地盘 / OSS 仅探测」已过时）
- 管理台视觉契约：[`.impeccable/surfaces/admin.md`](.impeccable/surfaces/admin.md)
