# 矢量瓦片图标与文字的布局、绘制和热更新

## Why

LoadVectorTile 的 `symbol` 图层需要分别控制 Billboard 和 Label 的显示距离与绘制效果。将图标、字号和偏移统一迁入 `paint` 后，调用方写入的 `layout` 字段在导出时改变了位置。按字段对几何、图像资源和点对象的实际影响选择更新策略，可以保留熟悉的样式结构，同时减少重建造成的闪烁。

## What Changes

- 参照 Mapbox Symbol 的字段归属，将内容、尺寸、锚点、偏移、旋转、放置方式和显隐放在 `layout`，将颜色、透明度、描边、背景绘制和相机距离控制放在 `paint`。保留 CSS 字体、像素偏移和 `polygon-center` 的既有语义。
- 为图标和文字分别增加距离显隐、距离缩放、距离透明度、距离像素偏移缩放和相机坐标偏移。图标支持乘色、透明度、旋转、对齐轴、米制尺寸和图像子区域。文字支持整体缩放、透明度、绘制模式和独立背景开关。
- **BREAKING** `getStyle()` 和 `getLayerStyle()` 按规范位置导出 symbol 字段，图层显隐导出为 `layout.visibility` 的 `visible` 或 `none`。已有 `paint` 布局字段和顶层布尔显隐仍可用于加载、替换和局部补丁。新增 `layout.icon-rotate` 使用顺时针角度，兼容的 `icon-rotation` 继续使用弧度。
- `setLayerStyle()` 支持混合更新两个分区。属性已驻留且对象组成、图像资源和几何选择兼容时，直接更新现有 Billboard 和 Label。图像或子区域变更、对象增删及缺少属性只重建目标 bucket。替换图像就绪后同步切换显示与拾取。`symbol-placement` 改变几何选择时重建 source。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `vector-style-document` 规定 symbol 字段归属、单位、默认值、兼容输入与公开样式导出。
- `vector-tile-style-hot-update` 规定按字段分类、跨分区补丁、依赖检查、对象复用和目标 bucket 替换。

## Impact

涉及 LoadVectorTile 的样式规范化和读写接口、样式差异分类、异步瓦片依赖检查、`VectorTileSymbolBucket` 与共享点集合。同步更新 `STYLE.md`、Demo 示例和测试。读取公开样式的调用方需要适配新的字段路径和显隐字符串。运行时继续使用布尔显隐及现有 Cesium API，沿用 `config` 和 `feature-state` 的字段限制。
