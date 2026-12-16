# 非贴地 Buffer 线面分屏

## Why

LoadVectorTile 已能在图层中保存 `splitDirection`，目前只有圆点和图标执行裁剪。对比同一地块的两套样式时，填充、边界和独立线仍在两侧显示和参与拾取，无法与图标沿同一条分隔线对齐。

## What Changes

- 为引擎 `BufferPolygonCollection` 和 `BufferPolylineCollection` 增加集合级分屏方向，默认关闭。非贴地集合依照场景竖直分隔线逐片元裁剪，显示与拾取使用同一边界。
- **BREAKING** 过去为非贴地 Buffer 图层显式设置且仅保存的 `left` 或 `right` 将生效。省略或配置 `none` 保持全屏。填充与其已配置轮廓使用相同方向，独立线遵循各自图层配置。
- 方向可原地切换，拖动仅更新场景比例并请求渲染。保留原有显隐、颜色、要素状态、异步填充和缓存同步行为。
- 保持实际贴地 Buffer、普通 Primitive、packed 线和文字的现有行为。沿用 Billboard 的分屏机制。特效扩展仅记录设计边界。
- 增补示例、支持范围和回归验证。源码修改完成后，按实际差异在 `Apps/Demos/LoadVectorTile/src/MIGRATION.md` 中逐目录、逐文件记录迁往 bdh-cesium 的清单。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `vector-tile-split` 规定两个集合的独立方向、非贴地线面与轮廓的裁剪、未接入路径、拖动和拾取行为。
- `vector-style-document` 更新方向字段往返场景中的生效范围，保留现有语法。
- `vector-tile-style-hot-update` 明确方向切换的资源复用及跨版本首次提交要求。

## Impact

涉及 `packages/engine/Source/Scene/` 下的两个集合和渲染器、`packages/engine/Specs/Scene/` 下的测试，以及 `Apps/Demos/LoadVectorTile/` 的样式接入、示例、测试和文档。沿用现有 Splitter、场景自动 uniform 和 Worker 几何协议。迁移时需同步引擎改动和矢量瓦片适配代码，本次不修改 bdh-cesium 仓库。
