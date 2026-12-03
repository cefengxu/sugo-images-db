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

默认监听 **`0.0.0.0:1016`**（`HOST` / `PORT` 可覆盖）。本机打开 `http://127.0.0.1:1016/`；远程用服务器公网/内网 IP + 端口访问。

其他脚本：

| 命令 | 说明 |
|------|------|
| `npm run build` | 编译到 `dist/` |
| `npm start` | 运行编译产物 |
| `npm test` | Vitest 单元与 API 测试 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run backfill:country` | 按 `countries_zh` 回填 `country_primary_zh`（migrate 后或存量数据） |
| `npm run migrate:oss` | 将本地 `uploads/` 存量图上传到 OSS 并删除本地副本 |

导入与回填会写入 `country_primary_zh`（取 `countries_zh` 中 `|` 分隔的第一段），供大洲/国家筛选索引。

### OSS 图片存储

- **写入**：上传 / 图库拉取时经内网 `OSS_ENDPOINT` 同步 `put`；`file_path` 存 object key（`{qid}/{uuid}.ext`）；成功后不保留本地主副本
- **读取**：公网 `OSS_PUBLIC_ENDPOINT` 直链；管理页缩略图/主预览带 `x-oss-process` 压缩；lookup 返回原图公网 URL
- **删除**：`DELETE /api/images/:id` 删库行并删除 OSS 对象
- **存量**：配齐 OSS 变量且 health 正常后执行 `npm run migrate:oss`

未配置 OSS 时上传会失败（不再静默只写本地）。

## API 摘要

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | MySQL 连通性与 OSS 探测 |
| GET | `/api/attractions` | 列表；返回 `items`、`total`、`totalPages`、`stats.attractions`、`stats.annotated`；查询 `q`、`filter`、`page`、`pageSize`、`continent`、`country` |
| GET | `/api/geo/facets` | 大洲/国家级联选项与计数；可选 `continent=` 只返回该洲国家 |
| GET | `/api/attractions/:qid` | 景点详情；`includeRejected=1` 含已拒绝图 |
| POST | `/api/attractions/:qid/images` | 上传图片（multipart `file` + 元数据字段） |
| POST | `/api/attractions/:qid/images/from-stock` | 从 Pexels/Unsplash 结果下载入库（pending） |
| GET | `/api/stock/search?q=&providers=` | 图库检索；`providers=pexels,unsplash` |
| POST | `/api/images/:id/confirm` | 确认图片 |
| POST | `/api/images/:id/reject` | 拒绝图片 |
| DELETE | `/api/images/:id` | 硬删除图片（删库行 + OSS 对象） |
| GET | `/api/v1/lookup?name=` | 按中/英文名匹配景点，**仅返回 `confirmed` 图片**（最多 5 个景点、每景点最多 10 张图） |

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
- 新图状态为 **pending**，经 confirm 后才出现在 lookup 中

## 本期非目标

- 登录 / JWT 强制鉴权（仅预留钩子）
- SerpApi / Google 图搜
- 私有桶签名 URL / 异步上传队列
- 多租户、批量自动审核、CDN 定制策略

## 测试

`npm test` 运行全部 Vitest 用例。`tests/e2e-api.test.ts` 在配置了 `MYSQL_HOST` 时会连真实数据库做端到端冒烟（使用 `QTEST_E2E` 并在结束时清理数据与 `uploads/QTEST_E2E`）。
