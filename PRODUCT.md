# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

内部运营/内容同学：在行程插图入库前，按景点人工上传、核对许可并确认图片。高频桌面使用；远程服务器部署。

## Product Purpose

景点图片搜集与标定工具。手动上传与审核后，服务 tripgen / mk2html 按景点名取已确认图。

成功标准：整屏紧凑界面中快速搜景点、审核待定图、上传合规图。

## Positioning

以 Wikidata 常用景点主表为底，强调许可字段人工判断与「确认后才对外可见」。

## Operating Context

- 桌面浏览器全屏工作台
- 本地 uploads/ + MySQL RDS；OSS 仅探测
- 视觉绑定 mk2html 纸质紧凑风

## Capabilities and Constraints

- 列表搜索/筛选/分页；详情；上传 → pending → confirm/reject
- lookup 只读已确认图；本期无登录、无外部拉图、无正式写 OSS
- 交互：密列表 + 较大审核区；快捷键辅助（j/k、c、r、/）
- 默认 0.0.0.0:1016

## Brand Commitments

产品名「景点图库」。mk2html tokens：纸色底、深红主操作、直角、Barlow Condensed。

## Evidence on Hand

docs/task157.md；tour_common_attractions.xlsx；现有 Express API 与 public/ 页。

## Product Principles

1. 待审图优先占可视面积。
2. 密度服务速度。
3. 许可不清不入库。
4. 键盘与指针等价。
5. 不提前引入登录与抓图。
