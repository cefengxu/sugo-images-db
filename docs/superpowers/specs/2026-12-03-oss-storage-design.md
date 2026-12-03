# OSS 图片存储与压缩预览设计

日期：2026-12-03  
状态：已评审待写实现计划  
来源：brainstorming（进库写 OSS、内网写/公网读、OSS 图片处理预览）

## 目标

- 景点图片写入阿里云 OSS，换机器部署后文件不丢失
- 服务端用内网 `OSS_ENDPOINT` 写入；浏览器与 lookup 用公网 `OSS_PUBLIC_ENDPOINT` 读取
- 管理页预览使用 OSS 图片处理参数生成压缩图，避免拉原图过慢
- 写入成功后不保留本机 `uploads/` 主副本

## 非目标

- CDN 定制域名之外的复杂分发策略
- 私有桶签名 URL
- 本地长期双写或异步上传队列
- 服务端 sharp / imagemagick 等压图管线
- 改变确认工作流（确认仍只更新 `status`）

## 已定决策

| 项 | 选择 |
|----|------|
| 何时写 OSS | 上传 / stock 拉图进库时立即写入（pending 也上云） |
| 读 URL | 公网 `OSS_PUBLIC_ENDPOINT` 直链 |
| 预览压缩 | OSS `x-oss-process` 即时处理，不另存缩略图文件 |
| 本地文件 | put 成功后删除；不长期保留 |
| 实现形态 | 同步直传 OSS（缓冲 → put → 写库） |

## 架构

```
[管理页/浏览器] --公网 URL(+x-oss-process)--> [OSS public endpoint]
[Express] --内网 put/delete--> [OSS_ENDPOINT internal]
[Express] --SQL--> [MySQL]  file_path = object key
[tripgen/mk2html] --lookup 原图公网 URL--> [OSS public]
```

## 存储模型

- **Object key：** `{wikidata_qid}/{uuid}.{ext}`，与现有 `file_path` 形态一致
- **DB：** 继续使用 `attraction_images.file_path` 存 key，不新增 `oss_key` 列
- **URL 模块：** `src/oss/urls.ts`（名称可微调）统一提供：
  - `publicUrl(key)` → 公网原图
  - `previewUrl(key, width)` → 公网 URL + `x-oss-process=image/resize,w_{width}/format,webp`
- **建议宽度：** 列表缩略图 `w_240`；主预览 `w_1280`；lookup /「原图」用无 process 的原图
- **公网 URL 形态：** 默认虚拟主机 `https://{bucket}.{OSS_PUBLIC_ENDPOINT}/{key}`（`OSS_PUBLIC_ENDPOINT` 不含协议与 bucket）。若 `OSS_PUBLIC_ENDPOINT` 以 `http://` 或 `https://` 开头，则视为完整公网基址，使用 `{base}/{key}`。拼装只允许在 `urls.ts`，禁止散落拼接
- **配置：** 写依赖 `OSS_BUCKET` / `OSS_ENDPOINT` / `OSS_ACCESS_KEY_*`（及 region）；读额外要求 `OSS_PUBLIC_ENDPOINT`。未配齐时上传失败并返回明确错误，不再静默只写本地

## 读写流程

### 写入（本地上传与 stock 共用）

1. 现有 mime / 元数据校验不变
2. 内存 buffer → 生成 key
3. 内网 OSS client `put(key, buffer, Content-Type=mime)`
4. 成功后 `INSERT`（`file_path=key`，`status=pending`）
5. put 失败：不写库，返回 502 / `OSS_UPLOAD_FAILED`；不留半成品本地文件

### 读取

- 景点详情 API：每条 image **必须**下发 `url`（原图）、`preview_url`（`w_1280`）、`thumb_url`（`w_240`）
- 管理页：主预览用 `preview_url`；缩略图用 `thumb_url`；提供「原图」链到 `url`
- lookup：仅 confirmed；`url` 为公网**原图**（无 process），供导出下载

### 删除

- `DELETE /api/images/:id`：删库行后 `delete(key)`；OSS 已不存在则忽略
- 不再以本地 `unlink` 为主路径

### Health

- 保留现有 OSS probe
- `OSS_PUBLIC_ENDPOINT` 未配置时在 health/oss 结果中标明警告（读路径不完整）

## 存量迁移

脚本：`npm run migrate:oss` → `scripts/migrate-local-to-oss.ts`

1. 遍历 `attraction_images`
2. 若本地 `uploads/{file_path}` 存在 → 内网 put 同 key → 成功后删本地文件
3. 本地不存在：skip（可选 head 探测 OSS 是否已有并记日志）
4. 汇总：`uploaded / skipped / failed`

运维顺序：配齐 `.env` → health OSS ok → 跑迁移 → 抽查管理页预览与 lookup。

迁移完成前，若个别对象仅本地存在，允许短暂 `/uploads/` 兜底；迁移跑通后主路径只认公网 OSS。不做长期双读状态机。

## 测试

- 单元：`publicUrl` / `previewUrl` 拼装
- 上传：mock OSS — 成功入库且无本地残留；失败不入库
- 删除：mock — 删库后调用 OSS delete
- e2e：有真实 OSS 时可选；无则 skip
- lookup：confirmed 的 `url` 为公网原图，不以 `/uploads/` 开头

## 成功标准

- 换机器部署后，已入库图仍可预览与 lookup
- 管理页列表/主预览明显快于直接拉原图
- 删除同步清理 OSS 对象

## 涉及文件（实现期意向）

- 新建：`src/oss/client.ts`（或扩展现有 probe）、`src/oss/urls.ts`、`scripts/migrate-local-to-oss.ts`、相关测试
- 修改：`src/services/images.ts`、`src/services/stockImport.ts`（若直接写文件）、`src/services/lookup.ts`、`src/routes/images.ts`、详情序列化处、`public/app.js`、`README.md`、`package.json`、`.env.example`
