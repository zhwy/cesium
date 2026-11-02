## Why

LoadVectorTile 已支持通过 `useBufferPrimitive` 为 fill 选择 BufferPolygon，但独立 line 和 fill outline 仍使用旧线图元。补齐 BufferPolyline 路径，让线与面轮廓能够在现有加载和调度体系内统一选择 Buffer 后端，并保持当前轮廓、样式和拾取行为。

## What Changes

- 为 `line + useBufferPrimitive: true` 新增独立 BufferPolyline bucket，保留 LineString、多片段线及 line 图层绘制 Polygon 外环和洞边界的能力。
- 为启用 Buffer 的 fill 将已配置的 outline 改为 BufferPolyline，与 BufferPolygon 共用图层开关；未启用 Buffer 的 fill 和 line 保持原路径。
- 在现有解码 Worker 中追加线几何准备，保留当前裁剪边界剔除、闭环、曲线、高度、过滤及 feature 映射语义；主线程按共享帧预算填充集合。
- 接入现有预热、ready、普通/贴地提交、颜色更新、feature-state、拾取及取消/清理契约。
- 扩充现有 HTML 验证和对比入口，覆盖独立线与带轮廓面，区分 Worker 准备、主线程填充、实际提交和稳定帧成本。
- 更新既有规格中“仅 fill 支持 Buffer”和“outline 继续使用旧线图元”的限制。保留当前线宽变更的结构重建语义。

## Capabilities

### New Capabilities

- `vector-tile-buffer-polyline-rendering`：独立线和 Buffer fill 轮廓的几何准备、集合构建、提交、样式、拾取与验证契约。

### Modified Capabilities

- `vector-style-document`：将 `useBufferPrimitive` 的有效路由范围扩展到 line，并明确 Buffer fill 的轮廓随同开关切换。
- `vector-tile-buffer-polygon-rendering`：将 Buffer fill 的轮廓从旧线图元迁移到 BufferPolyline，保持现有面与轮廓语义和验证约束。

## Impact

- Demo 新增 `VectorTileBufferPolylineBucket.js`、`VectorTileBufferPolylineGeometry.js` 和 `VectorTileBufferPolylinePrimitive.js`；调整工厂、BufferPolygon bucket、解码 Worker、初次加载/replacement 构建入口、主线程过滤重映射、内存核算及诊断。
- 调整样式字段说明、HTML 验证入口、benchmark、相关测试及 README。保留原有 `VectorTileLineBucket.js` 和 `VectorTileFillBucket.js` 实现。
- 使用现有 `BufferPolylineCollection`、`BufferPolylineMaterial` 和 `scene.vectorProvider`；不新增生产依赖，不接入 GLB、Model、Cesium3DTileset 或其他瓦片调度器。
- BufferPolyline 引擎代码先验证闭环接头等行为，仅在本次用例证明确有缺口时进行必要的局部修复，不预设引擎缺陷或重构集合体系。
- 现有 `index.html` 用户改动须保留。请求、PBF 缓存、并发调度、四叉树及 coverage 选择算法不变，circle/symbol 保持现有路径。
