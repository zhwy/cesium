## Why

BufferPolygon 解码 Worker 为每个面准备组额外打包清理后的二维环坐标及两级偏移，普通填充、贴地填充和独立轮廓均不读取这份副本。主线程等待分帧填充时会持有整个准备组，因此这份副本同时增加了 Worker 分配、消息载荷和主线程驻留字节。

## What Changes

- 首次瓦片加载及目标 bucket 重建按本次解码任务的过滤方式选择面准备结果。Worker 能完成过滤时，省去二维环副本。需要主线程过滤时，提供筛选和重映射所需的数据。
- 用相同输入核对两种结果的几何、要素映射和可转移字节差，再用同一视角的真实瓦片验证待填充期间的内存收益。

## Capabilities

### New Capabilities

### Modified Capabilities

- `vector-tile-buffer-polygon-rendering` 增加面准备组按主线程过滤需求打包二维环的要求，覆盖初次解码和样式重建。

## Impact

涉及 `Apps/Demos/LoadVectorTile` 的 `VectorTileLayer`、解码 Worker 入口、`VectorTileBufferPolygonGeometry` 及相应测试。变更限于内部面准备载荷，样式文档和业务调用方无需配置。祖先预加载、缓存记账和通用 TypedArray 打包优化各自独立评估。
