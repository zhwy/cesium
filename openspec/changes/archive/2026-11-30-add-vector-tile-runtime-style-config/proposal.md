# 运行时矢量瓦片样式配置

## Why

LoadVectorTile 每次替换地块的离散着色名单时，都把名单嵌入 `fill-color` 表达式再调用 `setLayerStyle()`。10 万个 ID 会随样式快照复制到缓存瓦片，逐实例求值时还会反复线性扫描名单，造成周期性长帧。

## What Changes

- 采用 Mapbox 的 `["config", "key"]` 取值语法，首期在 `fill` 图层的 `paint.fill-color` 使用，可与 `get`、`in`、`case` 和 `feature-state` 组合。
- 提供 `VectorTileLayerManager.setConfigProperty(key, value)`，使调用方能独立替换布尔值、数值、字符串或数组等样式输入。以空数组清空地块名单。
- 每批名单共享一份数组快照和成员索引。仅刷新引用变更配置的填充颜色，优先更新正在绘制的瓦片，并让新瓦片和重新进入视野的缓存瓦片读取最新值。
- 将 Demo 的 `_test()` 改为一次配置固定表达式，再周期性替换离散的 `plot_id` 名单，用于验证热更性能和颜色结果。

## Capabilities

### New Capabilities

### Modified Capabilities

- `vector-style-document` 增加 `config` 的取值、校验、依赖收集及数组成员查询语义。
- `vector-tile-style-hot-update` 增加按配置键更新填充颜色的 API 和瓦片同步要求。

## Impact

涉及 LoadVectorTile 的表达式和样式校验、manager 运行时配置、填充色求值、bucket 热更新，以及 Demo、样式文档和相关测试。
