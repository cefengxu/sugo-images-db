# 景点图片数据库（前期）设计

日期：2026-12-03  
来源：`docs/task157.md`  
状态：已评审待实现

## 目标

建设一个 TypeScript/npm 可部署的景点图片搜集与标定系统，服务后续 `tripgen` 行程插图与 `mk2html` 导出。

本期（前期）交付：

- MySQL 景点库（导入常用主表）
- 紧凑管理前端：浏览/搜索、人工上传、待核实 → 已确认
- 图片文件本地落盘
- 最小只读查图 API（按中/英文名）
- OSS 连通性探测（不写入正式对象）
- 预留 JWT 鉴权钩子（本期不强制登录）

## 非目标（本期不做）

- Pexels / Google Image 等外部拉图
- 正式写入 OSS 或本地迁 OSS
- 登录与多用户投票标定
- 导入 UNESCO 专项表或 `wikidata_major_attractions` 全表
- 对外批量原图下载或图库商品化分发

## 技术选型

采用 **Express + 静态管理页 + MySQL** 单仓方案：

- 语言：TypeScript，包管理：npm
- API：Express + `mysql2`
- 前端：轻量静态页（Vite 或等价），视觉对齐 `/root/mk2html/DESIGN.md` 紧凑纸质风
- 存储：RDS MySQL（`.env`）；图片文件 `uploads/`
- 默认端口：`1016`（可用环境变量 `PORT` 覆盖）
- 鉴权：预留 middleware + `JWT_SECRET`，本期写操作默认放行

不采用 Next.js 全栈或 Hono+React SPA：与周边 `tripgen` 栈不一致，对本期手动工具过重。

## 架构

```
[管理页] --HTTP--> [Express API] --SQL--> [MySQL RDS]
                       |                    attractions
                       |                    attraction_images
                       +--> [uploads/] 本地文件
                       +--> [OSS probe] 只读连通性检测（可选配置）
[tripgen/mk2html] ----lookup API----^
```

目录意向：

- `src/`：服务端（路由、db、导入、OSS probe、预留 auth）
- `web/` 或 `public/`：管理页
- `uploads/`：运行时图片（gitignore）
- `scripts/`：xlsx 导入、迁移
- `docs/data/tour_common_attractions.xlsx`：导入源

## 数据模型

### `attractions`

一行对应一个 `wikidata_qid`（来自 `tour_common_attractions.xlsx`，约 11,125 行）。

| 字段 | 说明 |
|------|------|
| `wikidata_qid` | 主键 |
| `name_zh` / `name_en` | 检索主字段，建索引 |
| `countries_zh` | 展示 |
| `type_zh` / `type_group` | 展示 |
| `lat` / `lon` | 坐标 |
| `is_world_heritage` / `unesco_id` | 遗产信息 |
| `tour_score` | 排序参考 |
| `meta_json` | 其余 Excel 列（来源、访客、链接、许可说明等） |
| `created_at` / `updated_at` | 审计 |

确认图数量：列表用聚合 `COUNT`（或可选缓存列 `confirmed_image_count`，实现时二选一，优先聚合以免不一致）。

### `attraction_images`

| 字段 | 说明 |
|------|------|
| `id` | 主键 |
| `wikidata_qid` | 外键 → attractions |
| `file_path` / `mime` / `bytes` | 本地文件元数据 |
| `source_platform` | 来源平台（必填） |
| `author` | 作者（必填） |
| `license` | 许可（必填） |
| `source_url` | 原页链接（选填） |
| `commercial_ok` | 是否可商用（必填，布尔） |
| `attribution_required` | 是否必须署名（选填，布尔） |
| `notes` | 人工备注 |
| `status` | `pending` \| `confirmed` \| `rejected` |
| `created_at` / `reviewed_at` / `reviewed_by` | 审核信息；本期 `reviewed_by` 可空或固定 `local` |

约束与规则：

- 仅 `confirmed` 对 lookup API 可见
- `rejected` 默认不在详情主列表展示，可通过参数查看
- 上传路径：`uploads/{qid}/{uuid}.{ext}`

## 管理页交互

单页结构：

1. **顶栏**：标题「景点图库」；MySQL / OSS 探测状态小字
2. **景点列表**：中英文搜索；过滤「有待审 / 有确认 / 无图」；行内展示确认数与 pending 角标；分页默认 50
3. **详情区**：元数据摘要；已确认缩略图；待核实大图 + 许可字段 + 确认/拒绝；上传表单（合规必填项未齐不可提交）

视觉：墨色字、浅纸底、深红主按钮、直角、小字号，参考 `mk2html` DESIGN tokens。

## API

统一错误体：`{ error: { code, message } }`。

### 管理/内部

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | MySQL 状态 + OSS 探测结果（未配置则标明） |
| GET | `/api/attractions` | `q`；`filter`=`all`\|`pending`\|`confirmed`\|`none`（默认 `all`）；`page`；`pageSize`（默认 50） |
| GET | `/api/attractions/:qid` | 详情与图片；`includeRejected=1` 可选 |
| POST | `/api/attractions/:qid/images` | multipart 上传 + 合规字段 → `pending` |
| POST | `/api/images/:id/confirm` | 确认 |
| POST | `/api/images/:id/reject` | 拒绝 |
| GET | `/uploads/...` | 本地静态图 |

上传限制：`jpeg` / `png` / `webp`；单文件 ≤ 10MB。超出分别返回 `415` / `413`。

鉴权：所有写接口挂空 auth 钩子；配置 `JWT_SECRET` 后可升级为强制校验，本期默认放行。

### 对外只读

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/v1/lookup?name=` | 按中或英名查已确认图 |

匹配顺序：精确中文 → 精确英文 → 模糊（最多返回 5 个景点；每个景点最多 10 张已确认图）。  
无命中：`200` + `{ results: [] }`。  
命中示例：

```json
{
  "results": [
    {
      "wikidata_qid": "Q80290",
      "name_zh": "故宫",
      "name_en": "Forbidden City",
      "images": [
        {
          "id": 1,
          "url": "/uploads/Q80290/....jpg",
          "license": "CC0",
          "author": "...",
          "attribution_required": false,
          "commercial_ok": true
        }
      ]
    }
  ]
}
```

## OSS 探测

- 本期不把业务图写入 OSS
- `.env` 需具备探测所需变量时才执行连通性检查；当前仓库 `.env` 仅有 MySQL/`JWT_SECRET` 时，health 返回「OSS 未配置」
- 探测失败不阻断上传/审核主流程，仅在 health / 顶栏标警告

## 导入

脚本读取 `docs/data/tour_common_attractions.xlsx`，upsert 到 `attractions`（按 `wikidata_qid`）。可重复执行。

## 错误处理

| 场景 | 状态码 |
|------|--------|
| 校验失败（缺字段等） | 400 |
| 景点/图片不存在 | 404 |
| 文件过大 | 413 |
| 类型不允许 | 415 |
| DB / 磁盘失败 | 500 |

## 测试

- 导入：样例或全量可进库；`wikidata_qid` 唯一；中英名可查
- 上传缺合规字段 → 400
- 确认后 lookup 命中；拒绝后 lookup 不可见
- 搜索：中文精确、英文精确、模糊各至少一案
- health：MySQL 通/不通可区分；OSS 配置有/无两种表现

## 成功标准

- 可浏览并搜索约 1.1 万常用景点
- 可手动上传并完成待核实 → 已确认
- 可按景点名查出已确认图链接
- 管理页紧凑可用
- OSS 在配置齐全时可探测连通性

## 后续（非本期）

- 外部图源 API 拉候选图
- 确认后写入 OSS，lookup 返回公网 URL
- 登录与多人标定
- 扩大景点名单（UNESCO / Wikidata 全表）
