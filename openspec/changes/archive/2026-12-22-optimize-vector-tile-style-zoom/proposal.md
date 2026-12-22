# Proposal

## Why

LoadVectorTile 在覆盖选择和图元提交时按图层重复查询相机正下方的地形高程。四层 MVT 同时显示时，一次渲染可触发 8 次相同的查询，天地图新瓦片上的网格求交会放大平移卡顿，即便图形已关闭贴地并使用 BufferPrimitive。

## What Changes

- 在一次矢量瓦片渲染或拾取调用中，按需共享同一相机位置和地球的地形高程，透视视图最多查询一次。正交视图直接采用视锥跨度。
- 各图层沿用各自的瓦片宽度与连续样式 zoom 公式。覆盖选择、共享点集合和图元提交使用一致的结果。
- 用查询次数和显示、拾取结果验收，再对照真实地形平移时的长帧。瓦片请求层级、建桶层级和祖先回退继续沿用现有规则。

## Capabilities

### New Capabilities

- `vector-tile-frame-style-zoom` 规定相机样式 zoom 的采样范围、图层差异、通道隔离与可见性边界。

### Modified Capabilities

无。

## Impact

变更限于 `Apps/Demos/LoadVectorTile` 下的 `VectorTileQuadtreePrimitive.js`、`VectorTileLayer.js`、`VectorTileStyleUtils.js` 和对应测试。沿用现有图层配置和调用方式，无需新增依赖。Cesium 核心、SDK 及 npm 发布与迁移均在本次范围之外。
