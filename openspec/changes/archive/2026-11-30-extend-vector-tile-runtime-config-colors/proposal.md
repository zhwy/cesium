# 扩展矢量瓦片图层的运行时颜色配置

## Why

LoadVectorTile 当前只允许填充色读取运行时配置。同一份主题颜色或要素名单用于面轮廓、线、圆点和文字时，调用方还需通过 `setLayerStyle()` 分别更新这些图层。

## What Changes

- 将 `["config", "key"]` 扩展到 `fill`、`line`、`circle` 和 `symbol` 已有颜色热更新能力的字段。覆盖普通面、普通线、BufferPolygon 面及其轮廓、BufferPolyline 线，以及圆点和文字。
- 继续使用 `setConfigProperty()` 替换共享配置。仅更新依赖变更键的颜色字段，兼容的颜色变化复用已构建资源，渲染状态不兼容时沿用目标 bucket 重建回退。
- 让首次建桶、已提交点对象、重新进入视野的缓存瓦片和替换 bucket 都能同步最新配置。线表达式继续遵循现有 packed 回退规则。
- 将线宽、点半径、文字和图标内容及布局、过滤和其他涉及重建的字段纳入后续 `config` 支持计划。计划记录在设计中。

## Capabilities

### New Capabilities

### Modified Capabilities

- `vector-style-document` 定义四类图层可使用 `config` 的颜色字段及其校验、求值和序列化语义。
- `vector-tile-style-hot-update` 定义配置变更后的字段级失效、线面和共享点更新、渲染状态回退及瓦片版本同步。

## Impact

涉及 LoadVectorTile 的样式校验、图层配置依赖、线面与点渲染 bucket、四叉树提交、样式文档和回归验证。沿用现有 manager API、配置快照和数组成员索引。
