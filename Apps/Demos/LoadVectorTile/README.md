# Cesium 矢量瓦片加载框架

## Billboard 与非贴地线面分屏示例

普通 Primitive 和 Buffer 的非贴地线面、轮廓及 packed 线共用 `splitDirection`。packed 线保留原材质且不参与拾取。已有左右方向会直接生效，设为 `none` 恢复全屏。

按下方说明构建 Worker，启动仓库开发服务器后打开 [分屏模式](./index.html?split)，也可在普通页面点“分屏示例”。需能访问 `res_parent_plot` 和 `res_parent_plot_label` 业务瓦片服务。示例定位到地块近景，沿用地块标注的过滤和贴地配置。退出时恢复进入前的相机、场景比例和所选示例后端。

- 左侧青色圆点为 `res_parent_plot-circle-left`，右侧橙色圆点为 `res_parent_plot-circle-right`。拖动滑杆穿过同一个点，圆点会随分隔线变色。
- 左侧 `plot-fill-left` 显示青色填充和轮廓，右侧 `plot-fill-right` 显示橙色填充，独立线图层 `plot-line-right` 绘制橙色地块边界。拖动时观察跨线地块、洞边界与圆点是否同步。分隔线处不会生成额外轮廓。滑到两端后应只剩对应一侧的样式。
- 点击两侧地块内部查看填充图层，边界有叠放时用下述单像素逐层拾取检查轮廓或独立线。可在控制台执行 `_vectorTileManager.setLayerStyle("plot-fill-left", { splitDirection: "none" })` 验证恢复全屏，再改回 `"left"`。实际贴地集合不参与裁剪。
- 分屏模式开启拾取。点击两侧圆点，通过 `layerId` 区分图层。同一地块在两侧共用 `plot_no` 作为要素身份。
- 示例在分隔线附近使用单像素点击和悬浮拾取。直接调用多像素 `scene.pick` 或 `scene.drillPick` 时，范围内可包含两侧的有效像素。需要精确验证单点时，用 `scene.pick(position, 1, 1)` 或 `scene.drillPick(position, 8, 1, 1)`。
- 配置详见 [分屏字段](./STYLE.md#按图层左右分屏)。

## 加载框架

本目录是一套基于 Cesium 四叉树调度的实验性 MVT/PBF 矢量瓦片加载框架。它不使用 `ImageryProvider` 把矢量绘制到 Canvas，而是将 MVT 几何转换为 Cesium `Primitive`，直接参与场景渲染、裁剪和拾取。

fill 和 line 图层可在顶层设置 `useBufferPrimitive: true`。填充面使用 BufferPolygon，已配置的面轮廓和独立线使用 BufferPolyline。该字段默认关闭。完整配置与透明拾取限制见 [BufferPolygon / BufferPolyline 样式说明](./STYLE.md#按图层启用-bufferpolygon--bufferpolyline)。

启动演示前，在仓库根目录构建解码 Worker：

```sh
node Apps/Demos/LoadVectorTile/build-worker.mjs
```

该命令使用项目已有的 esbuild，将 `src/createDecodeVectorTileTask.js` 及其 Cesium 源码依赖打包到 `Build/LoadVectorTile/createDecodeVectorTileTask.js`，并生成 source map。Worker 源文件直接引用 `packages/engine/Source` 和 `packages/core/Source`，不再引用预构建的 `Build/CesiumUnminified/Workers` 或单独的 `BufferPolygonMath.js`。解码器加载打包后的 Worker，因为 Worker 不继承页面 import map，无法直接解析源码中的裸模块依赖。原有 MVT 解码器的两个 CDN 模块仍由浏览器加载。

开发时可开启自动重建，修改 Worker 或其本地依赖后刷新页面即可使用新代码：

```sh
node Apps/Demos/LoadVectorTile/build-worker.mjs --watch
```

单次构建后修改源码、或清理 Build 后，需要重新构建。无论是否启用 Buffer 面，都需要该 Worker 产物；旧的 `BufferPolygonMath.js` 不再使用。页面的 Cesium 静态资源及其他引擎 Worker 仍使用原有 `Build/CesiumUnminified`，本构建器仅处理本演示的解码 Worker。缺少 Worker 资源或面准备结果会明确报错，不会退回主线程剖分。

Buffer 面的环清理、坐标转换及非贴地投影、剖分、椭球细分在现有解码 Worker 中执行。同一任务内相同 sourceLayer、实际贴地模式及高度复用准备结果，过滤回退同步压缩并重映射结果。贴地只保留环、洞和三维坐标，不分配三角形；非零 heightOffset 继续走既有非贴地回退。未配置 `fill-outline-color` 时不创建面桶的额外轮廓位置数组，配置后仍使用原有线图元。

主线程通过既有隐藏预热逐帧填充集合，同一 manager 共享每帧 4 ms 软预算，同帧重复 update/pick 不重置。所有实例和必要资源完成前保持 not-ready，沿用祖先覆盖或旧 replacement；颜色、显隐和 feature-state 更新不重做数值准备。该预算在完整处理一个面后检查，单个大面的 add、GPU 上传以及贴地打包/烘焙仍可能造成长帧；ready 不代表贴地纹理已经烘焙。

诊断与 benchmark 中，`workerPrepare` 是 Worker 内数值准备时长，`add` 是主线程填充的实际 CPU 片段，`ready` 是适配对象创建至可提交的墙钟时长；`workerDecodeRoundTrip` 还包含排队、模块加载和传输。`pending` 和 `preparedBytes` 分别统计未填充面及共享准备缓冲字节，可能包含尚未被选中预热的缓存祖先桶。分析性能时同时查看 load/steady 的 frameInterval、longTasks、总加载时间及工作量，不以同步 build 时间代替掉帧测量。

`index.html` 右上角的“BufferPolygon / BufferPolyline 对比”面板可在当前视野对比指定 fill 或 line 图层的加载时间、稳定帧耗时、绘制命令数和瓦片数。对比使用可见测试色并清空内存 PBF 缓存，结束后恢复原配置。完整结果保存在 `window._bufferPolygonComparison`。其中 `buffer.buffer.polyline` 记录 Buffer 后端的线和轮廓指标，`submissions` 按帧累计提交次数。

可在浏览器控制台进行同一调度链的面后端对比：

```js
await window._vectorTileBenchmark.compareBufferPolygons(
  ["res_parent_plot-fill"],
  "close",
  { fillColor: "#3388ff80", clampToGround: true, cold: true },
);
```

将 `clampToGround` 改为 false 可验证非贴地，将 `cold` 改为 false 可保留内存 PBF 缓存。对比会临时隔离指定图层，结束后恢复原配置。示例使用地块数据覆盖的近景，也可以传入 `"current"` 测量当前视野。返回值包含 Buffer 激活计数、CPU 缓冲容量、构建耗时、瓦片工作量和帧 CPU/command 指标。比较两组耗时前先确认 `comparable` 为 true。

新后端的针对性测试：

```sh
node --test Apps/Demos/LoadVectorTile/test/VectorTileBufferPolygonPreparation.test.js Apps/Demos/LoadVectorTile/test/VectorTileBufferPolygonBucket.test.js Apps/Demos/LoadVectorTile/test/VectorTileBufferPolygonBenchmark.test.js Apps/Demos/LoadVectorTile/test/VectorTileBufferPolylineGeometry.test.js
```

当前框架包含：

- XYZ/TMS 和 WMTS 地址生成；
- Cesium 四叉树可见瓦片选择；
- 有界网络、解码、建模任务队列；
- Web Worker MVT 解码；
- 瓦片 buffer 线面裁剪；
- `GeometryInstance` 和实验性 packed Geometry 两种线渲染后端；
- 父级回退、LOD 去重、无缝样式刷新、渲染缓存和 manager 级原始 PBF 内存缓存；
- 性能诊断和 A/B 基准测试。

## 文件结构与入口

当前目录已经从早期 `src_test` 结构整理为更接近 Demo 模块的布局：

```text
Apps/Demos/LoadVectorTile/
├── index.html              # Demo 页面入口
├── README.md               # 当前说明文档
├── STYLE.md                # 完整样式参考
├── TODO.txt                # 临时待办记录
├── src/                    # 运行时模块（节选）
│   ├── CommonUtils.js
│   ├── SharedPointCollections.js
│   ├── TileType.js
│   ├── TileVectorTile.js
│   ├── VectorSurfaceTile.js
│   ├── VectorTile.js
│   ├── VectorTileBucketFallbackReason.js
│   ├── VectorTileBucketUtils.js
│   ├── VectorTileCache.js
│   ├── VectorTileCircleBucket.js
│   ├── VectorTileCoverageState.js
│   ├── VectorTileDecoder.js
│   ├── VectorTileDiagnostics.js
│   ├── VectorTileFeatureStateStore.js
│   ├── VectorTileFeatureStateUtils.js
│   ├── VectorTileFillBucket.js
│   ├── VectorTileGeometryPlacementUtils.js
│   ├── VectorTileGeometryUtils.js
│   ├── VectorTileLayer.js
│   ├── VectorTileLayerCollection.js
│   ├── VectorTileLayerManager.js
│   ├── VectorTileLodSelectionUtils.js
│   ├── VectorTileLineBucket.js
│   ├── VectorTilePbfCache.js
│   ├── VectorTilePickRegistry.js
│   ├── VectorTilePrimitiveBucket.js
│   ├── VectorTilePropertyProjectionUtils.js
│   ├── VectorTileProvider.js
│   ├── VectorTileQuadtreePrimitive.js
│   ├── VectorTileQuadtreeProvider.js
│   ├── VectorTileStyleExpressionUtils.js
│   ├── VectorTileStyleRule.js
│   ├── VectorTileStyleUpdateType.js
│   ├── VectorTileStyleUtils.js
│   ├── VectorTileSymbolBucket.js
│   ├── VectorTileTaskCancelledError.js
│   ├── VectorTileTaskScheduler.js
│   ├── WMTSGeoVectorTileProvider.js
│   ├── WMTSVectorTileProvider.js
│   ├── XYZVectorTileProvider.js
│   ├── createDecodeVectorTileTask.js
│   ├── createVectorTileBenchmark.js
│   ├── createVectorTilePrimitiveBucket.js
│   ├── decodeVectorTile.js
│   └── destroyVectorTileObject.js
├── test/                   # Node 单元测试（节选）
│   ├── SharedPointCollections.test.js
│   ├── VectorStyleExpression.test.js
│   ├── VectorTile.test.js
│   ├── VectorTileBucketUtils.test.js
│   ├── VectorTileCache.test.js
│   ├── VectorTileCircleBucket.test.js
│   ├── VectorTileDecodedResidency.test.js
│   ├── VectorTileDiagnostics.test.js
│   ├── VectorTileFeatureState.test.js
│   ├── VectorTileFillBucket.test.js
│   ├── VectorTileGeometry.test.js
│   ├── VectorTileGeometryPlacement.test.js
│   ├── VectorTileLayer.test.js
│   ├── VectorTileLayerCollection.test.js
│   ├── VectorTileLayerManager.test.js
│   ├── VectorTileLineBucket.test.js
│   ├── VectorTileLodSelection.test.js
│   ├── VectorTilePbfCache.test.js
│   ├── VectorTilePickRegistry.test.js
│   ├── VectorTilePrimitiveBucket.test.js
│   ├── VectorTilePrimitiveBucketState.test.js
│   ├── VectorTilePropertyProjection.test.js
│   ├── VectorTileProvider.test.js
│   ├── VectorTileQuadtreePrimitive.test.js
│   ├── VectorTileQuadtreeProvider.test.js
│   ├── VectorTileStyle.test.js
│   ├── VectorTileStyleHotUpdate.test.js
│   ├── VectorTileStyleUpdateUtils.test.js
│   ├── VectorTileStyleZoom.test.js
│   └── VectorTileSymbolBucket.test.js
└── legacy/                # 旧实验版本备份，仅作对照
```

日常调试入口是 `index.html`。运行时代码统一放在 `src/`，测试统一放在 `test/`；`legacy/` 不参与当前主链路。

## 代码规范与源码迁移约定

`src/` 代码需要保持接近 Cesium 源码目录的模块形态，后续新增或整理代码时遵循以下规则：

运行时类型统一使用 `class`，构造器、实例方法、访问器和静态方法都定义在类体内。模块内的普通辅助函数可以保留在类体外。

1. Cesium API 按实际源码位置导入：已迁移的 Core 模块从 `../../../../packages/core/Source` 导入，例如 `import Rectangle from "../../../../packages/core/Source/Rectangle.js"`；仍在 engine 中的模块从 `../../../../packages/engine/Source` 导入，例如 `Resource` 从 `Core/Resource.js`、`ImageryState` 从 `Scene/ImageryState.js` 导入。不要使用 `import * as Cesium`、`CesiumModule` 或 `globalThis.Cesium` 兜底。
2. 优先复用 Cesium 已有工具方法。值是否存在使用 `defined`，开发期参数错误使用 `DeveloperError`。对于需要在销毁后禁止调用实例方法的矢量瓦片类，使用 `destroyVectorTileObject` 调用 Cesium 的 `destroyObject`。
3. 跨文件复用的通用 helper 放到默认导出的工具类静态方法中，例如 `CommonUtils.isPlainObject()`、`CommonUtils.cloneValue()`、`CommonUtils.isNonEmptyString()`；不要在多个文件重复定义等价函数。
4. 每个 `src` 文件都必须提供 `export default`，默认导出表达该文件的主要职责：主类文件导出主类，单一工厂函数文件导出该函数，工具集合文件导出工具类。`export default`放置在文件末尾，内部方法定义放置在主类之后，`export default`之前。
5. 仅导出一个普通函数的文件使用小写开头命名，例如 `createVectorTilePrimitiveBucket.js`、`createVectorTileBenchmark.js`、`decodeVectorTile.js`。如果文件包含一组工具方法，则使用工具类默认导出，而不是保留一组裸函数作为唯一导出形态。
6. `src` 文件不得使用命名导出。需要被其他文件引用的枚举、错误类型、子类等常量或类型拆分为独立文件默认导出，例如 `VectorTileCoverageState.js`、`TileType.js`、`VectorTileStyleUpdateType.js`、`VectorTileTaskCancelledError.js`、`VectorTileFeatureStateStore.js`、`XYZVectorTileProvider.js`、`WMTSVectorTileProvider.js`、`WMTSGeoVectorTileProvider.js`；宿主文件与外部消费方都直接从该文件导入，不要再通过宿主类的静态成员转发。
7. 代码结构规范化不得夹带运行逻辑变化。导入、导出、工具函数复用和文档调整完成后，需要运行 `Apps/Demos/LoadVectorTile/test` 下相关单元测试或记录无法运行的原因。
8. 不得使用空值赋值运算符 `??=`；使用显式 `if` 判断并赋值。根据实际需求选择判断条件：`if (!value)` 会同时匹配 `0`、`false` 和空字符串，仅在这些值也需要重新赋值时使用。

## 1. 整体架构

```text
index.html
        │
        ▼
VectorTileLayerManager
        ├── _createProvider()
        ├── VectorTilePbfCache（所有 source 共享原始 PBF）
        ├── VectorTileLayerCollection
        │       ├── VectorTileLayer
        │       │       ├── VectorTileProvider
        │       │       │       ├── TileType / MVTLoader
        │       │       │       └── XYZ / WMTS / WMTSGeo
        │       │       ├── VectorTileCache
        │       │       └── network/decode/build 调度器
        │
        └── VectorTileQuadtreePrimitive
                └── VectorTileQuadtreeProvider
                        └── VectorSurfaceTile
                                └── TileVectorTile
                                        └── VectorTile

网络请求
  → VectorTileProvider.requestTile()
  → VectorTilePbfCache（ready hit / pending join / MVTLoader miss）
  → VectorTileDecoder
  → createDecodeVectorTileTask
  → decodeVectorTile
  → TypedArray 几何桶
  → Cesium Primitive
```

框架的核心边界如下：

1. Cesium 四叉树负责决定当前视角需要哪些 `(x, y, level)`。
2. Provider 负责把瓦片坐标转换成实际请求地址。
3. Worker 负责解码 PBF、裁剪 buffer 并生成紧凑 TypedArray。
4. Layer 负责把 TypedArray 转换为 Cesium 几何和 Primitive。
5. QuadtreePrimitive 每帧只提交当前 LOD 应显示的 Primitive。

## 2. 加载时序

```text
相机变化
  ↓
Cesium QuadtreePrimitive 遍历可见瓦片
  ↓
VectorTileQuadtreeProvider.loadTile()
  ↓
VectorSurfaceTile 为每个可见图层绑定 VectorTile
  ↓
PBF cache 查询：ready 复制 / pending 合并 / network 请求
  ↓
decode 队列将 ArrayBuffer 转交 Web Worker
  ↓
Worker 仅解析 style document 中启用的 source layer
  ↓
裁剪到 [0, extent]，投影为经纬度，返回 TypedArray
  ↓
build 队列创建 GeometryInstance/packed Geometry
  ↓
VectorTile 进入 READY
  ↓
VectorTileQuadtreePrimitive.renderTiles() 提交 Primitive
```

### VectorTile 状态机

```text
UNLOADED
   │ 发起网络任务
   ▼
TRANSITIONING
   │ 下载完成
   ▼
RECEIVED
   │ Worker 解码与 Primitive 建模
   ▼
TRANSITIONING
   │
   ▼
READY
```

终止分支：

- `UNAVAILABLE`：层级不在 `minimumLevel/maximumLevel` 范围内；
- `EMPTY`：服务返回空瓦片；
- `FAILED`：网络请求失败；
- `DECODE_FAILED`：PBF 解码或几何构建失败；
- `CANCELLED`：瓦片离开视野或缓存被清理，任务被取消。

这些原因记录在 `VectorTile.terminalReason`，Cesium 状态使用 `ImageryState.INVALID/FAILED` 表示终止。

## 3. 核心模块职责

| 模块                                   | 职责                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `VectorTileLayerManager.js`            | 创建四叉树、图层集合、任务调度器、共享 PBF cache 和诊断器，对外提供图层、场景及缓存管理 API。             |
| `VectorTileLayerCollection.js`         | 管理图层顺序、增删、显隐和样式变化事件。                                                                  |
| `VectorTileLayer.js`                   | 单个 source 对应的请求、解码、建桶、缓存和后端选择，并持有该图层的 style document、内容代和样式快照。     |
| `VectorTileStyleUtils.js`              | 解析、校验 style document，并集中样式热更新计划和相机 style zoom 计算。                                   |
| `VectorTileStyleRule.js`               | 封装单个外部 `layers[]` 配置，包含 type、sourceLayer、filter、paint、layout、terrain。                    |
| `VectorTileStyleExpressionUtils.js`    | 统一执行和校验样式表达式与可序列化 filter 表达式。                                                        |
| `VectorTileBucketUtils.js`             | bucket 共享 helper，包含样式值求值、贴地判断、primitive 工厂和几何转换工具。                              |
| `VectorTileGeometryPlacementUtils.js`  | 管理 `symbol-placement`、样式规则到源几何类型的映射、polygon center 派生和主线程过滤共享逻辑。            |
| `VectorTilePrimitiveBucket.js`         | 单条 style rule 在单个瓦片上的基础渲染桶，管理 primitives、点集合描述、拾取和 feature-state 绑定。        |
| `createVectorTilePrimitiveBucket.js`   | 按样式类型把 style rule 路由到 fill/line/circle/symbol bucket，并处理瓦片裁剪边界与 polygon center 输入。 |
| `VectorTileFillBucket.js`              | 基于面要素创建填充和 outline primitive，并支持将线绘制为强制闭合的单环面。                                |
| `VectorTileLineBucket.js`              | 基于线要素创建普通线、贴地线和 packed 线 primitive，并支持将 polygon 自动绘制为 outline。                 |
| `VectorTileCircleBucket.js`            | 基于点位输入创建 circle billboard 描述，支持圆形颜色、描边、半径、偏移与贴地。                            |
| `VectorTileSymbolBucket.js`            | 基于点位输入创建 `BillboardCollection` 和 `LabelCollection`，可复用 polygon center 派生点。               |
| `SharedPointCollections.js`            | 统一管理 symbol/circle 共享点集合条目，按版本化瓦片 key 隔离跨代 billboard/label。                        |
| `VectorTileQuadtreePrimitive.js`       | 扩展 Cesium `QuadtreePrimitive`，收集并提交当前帧 Primitive。                                             |
| `VectorTileQuadtreeProvider.js`        | 实现 Cesium 四叉树要求的可见性、误差、距离、层级细分和加载接口。                                          |
| `VectorSurfaceTile.js`                 | 对标 Cesium `GlobeSurfaceTile`，挂载到四叉树瓦片上的矢量数据容器。                                        |
| `TileVectorTile.js`                    | 对标 Cesium `TileImagery`，连接四叉树瓦片和矢量瓦片，管理加载对象、就绪对象和父级回退。                   |
| `VectorTile.js`                        | 对标 Cesium `Imagery`，保存一个 `(x, y, level)` 矢量瓦片的状态、任务、Primitive 和引用计数。              |
| `VectorTileProvider.js`                | Provider 基类和内部 `MVTLoader`，负责数据源配置、层级范围、PBF cache 对接与瓦片请求入口。                 |
| `XYZVectorTileProvider.js`             | 基于 XYZ/TMS URL 模板生成瓦片请求资源。                                                                   |
| `WMTSVectorTileProvider.js`            | 基于 WMTS 矩阵集生成 MVT 瓦片请求资源。                                                                   |
| `WMTSGeoVectorTileProvider.js`         | 遗留 WMTS GeoJSON provider 分支。                                                                         |
| `TileType.js`                          | provider 类型枚举。                                                                                       |
| `VectorTileTaskScheduler.js`           | 有界优先级任务队列，支持排队、调整优先级和取消。                                                          |
| `VectorTileDecoder.js`                 | 管理 Worker 请求和异步响应。                                                                              |
| `createDecodeVectorTileTask.js`        | Cesium `TaskProcessor` worker 入口，调用解码函数并收集 Transferable buffers。                             |
| `decodeVectorTile.js`                  | 解码指定 source layer，并输出点、线、面 TypedArray 几何桶。                                               |
| `VectorTileGeometryUtils.js`           | MVT 环分类、WebMercator 投影、线段和面环矩形裁剪，并识别 fill-outline 的瓦片裁剪边。                      |
| `VectorTilePropertyProjectionUtils.js` | 为拾取和样式热更新预投影要素属性，减少驻留 feature table 体积。                                           |
| `VectorTilePickRegistry.js`            | 管理 Cesium pick id 与矢量瓦片 feature 信息之间的映射。                                                   |
| `VectorTileCache.js`                   | 引用计数配合字节预算 LRU，负责确定性资源销毁。                                                            |
| `VectorTilePbfCache.js`                | 按 manager 总预算保存原始 PBF master、为 Worker 创建副本，并合并同 key 的在途网络请求。                   |
| `VectorTileCoverageState.js`           | 瓦片覆盖状态枚举。                                                                                        |
| `VectorTileLodSelectionUtils.js`       | 在父子瓦片同时就绪时选择不重叠的 LOD 集合。                                                               |
| `VectorTileFeatureStateStore.js`       | 保存 runtime feature-state，并提供按 revision 的状态读取。                                                |
| `VectorTileFeatureStateUtils.js`       | 校验 feature-state 目标和 id，生成稳定 feature-state key。                                                |
| `VectorTileBucketFallbackReason.js`    | bucket 局部重建的原因枚举。                                                                               |
| `VectorTileStyleUpdateType.js`         | 样式更新计划类型枚举。                                                                                    |
| `VectorTileTaskCancelledError.js`      | 任务取消的专用错误类型。                                                                                  |
| `CommonUtils.js`                       | 通用值判断、克隆和字符串校验 helper。                                                                     |
| `VectorTileDiagnostics.js`             | 收集帧耗时、请求、解码、Primitive、缓存和裁剪指标。                                                       |
| `createVectorTileBenchmark.js`         | 固定视角采样，以及 instances/packed A/B 测试。                                                            |

## 4. 快速使用

```js
import VectorTileLayerManager from "./src/VectorTileLayerManager.js";

const manager = new VectorTileLayerManager({
  maximumNetworkTasks: 8,
  maximumDecodeTasks: 2,
  maximumBuildTasks: 1,
  tileCacheSize: 100,
  pbfCacheBytes: 64 * 1024 * 1024,
  diagnostics: { enabled: true },
});

manager.addToScene(viewer.scene);

manager.setStyle({
  version: 1,
  sources: {
    land: {
      type: "vector",
      url: "http://localhost:10101/tiles/{z}/{x}/{-y}.pbf",
      minimumLevel: 0,
      maximumLevel: 10,
      tileType: "XYZ",
      clipToTile: true,
      allowPicking: true,
      // 未配置时拾取返回全部 properties；数组可裁剪公开拾取字段，[] 表示不公开属性。
      pickProperties: ["name", "kind"],
      renderBackend: "instances",
      cacheBytes: 64 * 1024 * 1024,
    },
  },
  layers: [
    {
      id: "countries-fill",
      type: "fill",
      source: "land",
      sourceLayer: "countries",
      paint: {
        "fill-color": "#ff000077",
      },
    },
  ],
});

manager.addLayer("land", {
  id: "coastlines-line",
  type: "line",
  sourceLayer: "coastlines",
  paint: {
    "line-color": "#0000ffcc",
    "line-width": 2,
  },
});
```

注意：`manager.addLayer(sourceId, layerOptions)` 不会创建新的 provider；它会找到 `sourceId` 对应的 runtime layer，把 `{ ...layerOptions, source: sourceId }` 作为一个新的样式图层追加进该 layer 的 style document（样式由 layer 持有，provider 只提供数据源），并刷新渲染。也就是说，`addLayer()` 一次只追加一个 layer；如果要一次性初始化整套 `sources + layers`，请使用 `manager.setStyle(styleDocument)`。`sourceLayer` 必须与 PBF 内部 source-layer 名完全一致，请求成功但名称不匹配时，不会生成任何 Primitive。

### 新 style document 配置

推荐入口是：

- `manager.setStyle(styleDocument)`：一次性创建或替换整套 source/provider 和 layers
- `manager.addLayer(sourceId, layerOptions)`：向现有 source/provider 追加单个 style layer
- `manager.addLayerProvider(provider)`：高级场景下直接注入自定义 provider

外部配置沿用易理解的 `sources + layers` 结构，但内部会映射到 Cesium 风格的 `VectorTileProvider`、`VectorTileStyleRule` 和 `PrimitiveBucket`。

完整字段、`pickProperties`、热更新矩阵、`symbol-placement`、polygon center、polygon outline line、`circle`、symbol 文字/图标配置、锚点映射、terrain 语义、表达式和完整示例，请直接查看 [STYLE.md](./STYLE.md)。

```js
manager.setStyle({
  version: 1,
  sources: {
    land: {
      type: "vector",
      url: "http://localhost:10101/tiles/{z}/{x}/{-y}.pbf",
      minimumLevel: 0,
      maximumLevel: 10,
      tileType: "XYZ",
      renderBackend: "instances",
    },
  },
  layers: [
    {
      id: "land-fill",
      type: "fill",
      source: "land",
      sourceLayer: "countries",
      filter: ["==", ["get", "kind"], "land"],
      paint: {
        "fill-color": [
          "match",
          ["get", "type"],
          "park",
          "#00ff0044",
          "#0088ff33",
        ],
        "fill-outline-color": "#ffffffaa",
        "fill-outline-width": 1,
      },
      terrain: {
        clampToGround: false,
        heightOffset: 1,
      },
    },
    {
      id: "coastline-line",
      type: "line",
      source: "land",
      sourceLayer: "coastlines",
      paint: {
        "line-color": "#0000ffcc",
        "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1, 6, 4],
      },
    },
    {
      id: "place-label",
      type: "symbol",
      source: "land",
      sourceLayer: "populated_places",
      layout: {
        "text-field": ["get", "name"],
        "text-size": 14,
      },
      paint: {
        "text-color": "#ffffffff",
        "text-halo-color": "#000000cc",
        "text-halo-width": 2,
      },
      terrain: {
        clampToGround: true,
        heightOffset: 10,
      },
    },
  ],
});
```

关键关系：

- `sources` 只描述数据源、URL、层级、切片类型和渲染选项。
- `layers[]` 描述可见样式图层，一个 source 可以被多个 layer 复用。
- 内部实现中，同一个 `source` 的所有 `layers` 会合并到该 source 的一个 `VectorTileProvider` 和一个 `VectorTileLayer` 上；provider 负责 source 级 URL/tilingScheme/level/request，runtime layer 负责样式、解码、建桶与共享缓存。实现上 provider 构造期仍会携带一份单 source `styleDocument` 作为初始化参数，但运行时样式真源是 `VectorTileLayer` 的 `styleDocument`，样式增删改只作用在 layer 上。
- `sourceLayer` 指向 PBF 内部 source-layer 名称；名称不匹配时当前 layer 合法但为空。
- `filter` 在 worker 或建桶前尽早剔除不需要的要素。
- `minzoom/maxzoom` 使用相机离地高度估算出的全局 style zoom 控制 layer 可见性，语义为 `minzoom <= zoom < maxzoom`，同一帧内所有瓦片一致。
- `paint/layout/terrain` 按 style rule 独立生效，因此同一份 PBF 可以同时画面、画 polygon outline 线、画点标注，或通过 `symbol-placement: "polygon-center"` 在面中心画文字/图标。

### 为什么不照搬 Cesium 的 `ImageryProvider` / `ImageryLayer` 完整拆分

结论：当前不必为了“更像 Cesium”而把矢量瓦片设计强行改成 `1 provider -> N layer`。

- 这套设计按 `source` 合并，本质上更接近 Mapbox GL/MapLibre 的矢量样式模型：一个 source 可以派生多个 style layer，它们共享同一次瓦片请求和解码结果。
- 对 MVT 来说，最贵的是同一瓦片的 `ArrayBuffer` 拉取和 Worker 解码；当前实现把同一 `source` 的多个样式图层合并到一个 runtime layer 中，正好让这些成本只发生一次，然后由不同 style rule 分别建各自的 primitives。
- Cesium 影像层那种“多个 `ImageryLayer` 复用一个 `ImageryProvider`”的主要收益，是让多层共享同一张 GPU 纹理，只在渲染阶段做 alpha、brightness 之类的廉价显示变换。矢量瓦片没有这类共享纹理红利，因为每个 style layer 仍然要各自建桶、各自生成 primitives。
- 因此，如果把当前实现硬拆成 Cesium 式完整 `provider/layer` 1:N 关系，理论上最多也只是把 fetch/decode 复用显式化；而这一点现在已经通过“按 source 合并 + 共享缓存”拿到了，额外抽象收益有限。
- 真正值得保留的是“source 与样式解耦”的方向：`VectorTileProvider.requestTile()` 只按瓦片坐标取数，不参与样式判断；解码阶段读取的 `styledLayerNames/styleRules`、以及建桶阶段读取的 style rule，都来自 `VectorTileLayer` 的 `styleDocument`。
- 当前代码可以视为已经部分收敛到这个方向：provider 中那份单 source `styleDocument` 主要用于构造期初始化 runtime layer，而不应被视为运行时样式所有权；后续若继续轻量整理，可以进一步减少这份初始化副本带来的认知负担。
- 只有当产品明确需要“同一个数据源在同一场景里用两套完全独立的样式各画一遍”时，才值得再引入完整的 `provider -> 多个 runtime layer` 抽象。现阶段 API `addLayer(sourceId, layerOptions)` 的语义仍然是“向现有 source 追加 style layer”，不是“复制一份 source 再独立渲染一遍”。

旧版 `styles` 入口已移除，示例和调用方都应使用 `sources/layers` style document。

## 5. Manager 配置

| 参数                  |                    默认值 | 说明                                                                                       |
| --------------------- | ------------------------: | ------------------------------------------------------------------------------------------ |
| `tilingScheme`        | `WebMercatorTilingScheme` | Cesium 瓦片坐标系统类名。                                                                  |
| `maximumNetworkTasks` |                       `8` | 同时执行的网络任务上限。                                                                   |
| `maximumDecodeTasks`  |                       `2` | 同时进入 Worker 解码流程的任务上限。当前 Decoder 使用单 Worker，消息在 Worker 内顺序执行。 |
| `maximumBuildTasks`   |                       `1` | 主线程 Primitive 建模任务上限。                                                            |
| `tileCacheSize`       |                     `100` | Cesium 四叉树保留的 surface tile 数量。                                                    |
| `pbfCacheBytes`       |                  `64 MiB` | 所有 source 共用的 ready 原始 PBF master payload 字节预算；`0` 禁用 ready 驻留。           |
| `diagnostics`         |                      关闭 | `{ enabled: true }` 时收集性能指标。                                                       |

`tileCacheSize`、source `cacheBytes` 和 `pbfCacheBytes` 不可互换：前者按数量控制 Cesium surface tile 保留，`cacheBytes` 是单 runtime layer 的渲染缓存估算预算，`pbfCacheBytes` 是 manager 下所有 source 共用的压缩 PBF payload 严格预算。

## 6. Source / Provider 配置

这些字段写在 `styleDocument.sources[sourceId]` 中，或者直接作为自定义 `VectorTileProvider` 的构造参数传入。`manager.addLayer(sourceId, layerOptions)` 只追加样式图层，不负责配置 source/provider 本身。

| 参数                     |                默认值 | 说明                                                                                                                                        |
| ------------------------ | --------------------: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`                    |              空字符串 | PBF 地址模板。                                                                                                                              |
| `tileType`               |                 `XYZ` | `XYZ` 或 `WMTS`。                                                                                                                           |
| `minimumLevel`           |                   `0` | 最低请求层级。                                                                                                                              |
| `maximumLevel`           |                  `20` | 最高请求和四叉树细分层级。设为 `0` 时只请求 `0/0/0`。                                                                                       |
| `clipToTile`             |                `true` | 将 MVT buffer 几何裁剪到 `[0, extent]`，避免相邻瓦片面重叠。                                                                                |
| `allowPicking`           |               `false` | 是否保留逐要素 ID 和属性用于 `scene.pick()`。                                                                                               |
| `pickProperties`         |                未配置 | `allowPicking: true` 时公开拾取属性。未配置返回全部属性；字符串数组只返回指定字段；空数组只返回 feature id、source/style layer 和瓦片定位。 |
| `promoteId`              |                未配置 | 将属性提升为稳定 feature id。字符串应用于全部 source-layer；对象按 source-layer 映射属性名，未映射图层继续使用 PBF 原生 id。                |
| `renderBackend`          |           `instances` | 线渲染后端：`instances` 或实验性 `packed`。                                                                                                 |
| `packedMinimumInstances` |                 `200` | packed 后端启用所需的最少线段/路径数量。                                                                                                    |
| `cacheBytes`             |              `64 MiB` | 单 runtime layer 的渲染瓦片缓存预算估算值，不包含原始 PBF。                                                                                 |
| `polygonHeight`          |                 `1.0` | 面相对椭球面的高度，减少与地球表面共面闪烁。                                                                                                |
| `asynchronous`           |                `true` | instances 后端是否使用 Cesium 异步 Primitive 构建。                                                                                         |
| `shadows`                | `ShadowMode.DISABLED` | 是否参与阴影。                                                                                                                              |

### Feature State 交互样式

`VectorTileLayerManager` 提供类似 Mapbox `feature-state` 的运行时逐要素状态 API，用于点击选中、悬浮高亮等交互：

```js
const target = {
  source: picked.sourceId,
  sourceLayer: picked.sourceLayer,
  id: picked.id,
};

manager.setFeatureState(target, { hover: true });
manager.getFeatureState(target);
manager.removeFeatureState(target, "hover");
manager.removeFeatureState(target);
```

target 使用 `source + sourceLayer + id` 寻址，`id` 支持 string 和 number，且两种类型不会互相冲突。`setFeatureState` 对顶层键做浅合并，值没有变化时返回 `false` 且不触发颜色更新；`getFeatureState` 返回浅拷贝；`removeFeatureState` 可删除单个 key 或整个要素状态。未知 source 的 set/remove 返回 `false`，get 返回空对象；非法 target、state 或 key 会抛出 `DeveloperError`。

样式表达式支持 `["feature-state", key]` 和 `["boolean", value, fallback]`：

```js
paint: {
  "fill-color": [
    "case",
    ["boolean", ["feature-state", "selected"], false],
    "#00ffffff",
    ["boolean", ["feature-state", "hover"], false],
    "#ffff00cc",
    "#33669977",
  ],
}
```

首期只允许 `feature-state` 出现在 `line-color`、`fill-color` 和已有 `fill-outline-color` 颜色表达式中。它不能用于 filter、layout、线宽、轮廓宽度、高度、显隐、circle 或 symbol 字段。包含状态颜色表达式的线要素会使用 instances 路径，不使用 packed line；首次热更新从 packed 切到状态颜色时可能触发一次 bucket 重建，之后 set/remove 状态只做目标实例的 per-instance color 原地更新。

状态属于 runtime source：清瓦片缓存、瓦片驱逐重载和样式图层热更新会保留状态；替换 source、移除 source 或销毁 manager 会清空状态。没有稳定 PBF id 的数据应配置 `promoteId`，例如：

```js
sources: {
  parcels: {
    type: "vector",
    url: ".../{z}/{x}/{y}.pbf",
    allowPicking: true,
    pickProperties: [],
    promoteId: { parcel: "parcel_id" },
  },
}
```

配置了提升属性但要素缺失该属性，或属性值不是 string/number 时，该要素不可由 feature-state 寻址；运行时不会退回 `sourceFeatureIndex` 这类瓦片局部序号。只做 hover/selected 时可以设置 `pickProperties: []`，拾取结果仍保留 id、source、sourceLayer、layer 和瓦片定位。

`promoteId` 必须选择当前 source-layer 内能唯一标识一个可交互要素的字段。不要给地块、宗地这类细粒度面图层使用上级行政区字段，例如多个地块共享同一个 `org_code` 时，一次 hover 会按设计更新这些同 id 要素的全部驻留实例。遇到这种数据应按 source-layer 映射到更细粒度字段：

```js
promoteId: {
  res_org_gr: "org_code",
  res_parent_plot: "plot_no",
}
```

### `terrain` 贴地与高度偏移

新 style document 的每个 layer 可以配置 Cesium 三维扩展字段：

```js
terrain: {
  clampToGround: true,
  heightOffset: 0,
}
```

语义如下：

| 几何类型 | `clampToGround: false`                                                  | `clampToGround: true, heightOffset: 0`                    | `clampToGround: true, heightOffset != 0`                                            |
| -------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `fill`   | 使用普通 `Primitive + PolygonGeometry`，高度为 `heightOffset`。         | 使用 `GroundPrimitive` 贴地绘制面。                       | Cesium 没有“贴地后再抬高”的 polygon primitive，降级为普通高度面并记录诊断。         |
| `line`   | 使用普通 `Primitive + PolylineGeometry`，高度为 `heightOffset`。        | 使用 `GroundPolylinePrimitive + GroundPolylineGeometry`。 | Cesium 没有“贴地后再抬高”的 ground polyline primitive，降级为普通高度线并记录诊断。 |
| `symbol` | 使用 `BillboardCollection` / `LabelCollection`，高度为 `heightOffset`。 | 使用 `HeightReference.CLAMP_TO_GROUND`。                  | 使用 `HeightReference.RELATIVE_TO_GROUND`，位置高度作为相对地面偏移。               |

诊断指标：

- `createdGroundPrimitives`：创建的贴地面 primitive 数；
- `createdGroundPolylinePrimitives`：创建的贴地线 primitive 数；
- `groundHeightOffsetFallbacks`：请求贴地且设置非零高度偏移时，线/面降级到普通高度渲染的次数。

### XYZ/TMS 模板变量

`XYZVectorTileProvider.js` 支持：

- `{z}`：层级；
- `{x}`：列号；
- `{y}`：XYZ 行号；
- `{-y}`：反转后的 TMS 行号；
- `{s}`：子域名；
- `{layer}`、`{workspace}`：自定义模板值。

`{-y}` 的计算方式：

```js
reverseY = numberOfYTilesAtLevel - y - 1;
```

## 7. Worker 解码和瓦片裁剪

主线程把以下信息发给 Worker：

- PBF `ArrayBuffer`；
- 当前瓦片 `(x, y, level)`；
- 当前样式引用的 source-layer 名称；
- 是否需要属性和拾取 ID；
- 是否启用 `[0, extent]` 裁剪。

Worker 返回按类型组织的数据：

```text
points.positions: Float64Array

lines.positions: Float64Array
lines.offsets:   Uint32Array

polygons.positions:      Float64Array
polygons.ringOffsets:    Uint32Array
polygons.polygonOffsets: Uint32Array
```

这些 ArrayBuffer 通过 Transferable 传回主线程，避免复制大坐标数组。

MVT 服务通常会在瓦片边界外保留 buffer。框架会在投影前执行：

- 点：过滤 `[0, extent]` 外的坐标；
- 线：逐线段裁剪，出入瓦片时拆分路径；
- 面：裁剪每个环，再重新归组外环和洞。

如果关闭 `clipToTile`，相邻瓦片可能同时绘制彼此的 buffer，半透明大面会出现明显的宽重叠带。

## 8. 渲染后端

fill 和 line 图层显式设置 `useBufferPrimitive: true` 时优先使用 BufferPolygon 或 BufferPolyline。以下 `renderBackend` 规则适用于使用默认图元的图层。

### instances

默认后端。

- 每条独立线或每个 Polygon 创建一个 `GeometryInstance`；
- 同一 source layer、同一几何类型进入一个 Cesium `Primitive`；
- Cesium 可在内部 Worker 中完成 Geometry 创建和合批；
- `allowPicking: true` 时可以返回 feature ID 和属性；
- 线和面都使用此后端。

### packed

实验性线后端。

- 先创建每条 `PolylineGeometry` 的原始 Geometry；
- 使用 `GeometryPipeline.combineInstances()` 合并为少量 Geometry；
- 使用统一 `PolylineMaterialAppearance`，减少 per-instance batch table 开销；
- 当前不支持逐要素拾取；
- 当前只优化具有统一 `lineColor` 的大量线；
- 面仍然使用 instances 后端。

满足以下条件才会真正启用 packed：

```text
renderBackend === "packed"
allowPicking === false
line-color 和 line-width 均为常量或使用默认值
当前 bucket 无需贴地，也没有要绘制为线的 polygon
线数量 >= packedMinimumInstances
```

否则自动回退到 instances。

切换后端：

```js
layer.setRenderBackend("packed");
layer.setRenderBackend("instances");
```

## 9. LOD、父级回退和重叠控制

子瓦片加载期间，`TileVectorTile` 会寻找已就绪的父级 `VectorTile` 作为临时回退。

由于父级 Primitive 表示完整父瓦片区域，不能同时绘制父级和它的局部子级。渲染前会按图层执行非重叠 LOD 选择：

1. 按层级从低到高排序候选瓦片；
2. 如果某候选已有被选中的祖先，则压制该候选；
3. 每个共享 Primitive 每帧最多提交一次。

这解决父子瓦片重复绘制。相邻同级瓦片的 buffer 重叠由 Worker 裁剪解决。

### 样式热更新和显隐切换

`manager.setLayerStyle(layerId, stylePatch)` 会先比较规范化后的 style layer，再选择不同路径：

| 更新类型                                                                                            | 路径                                                                                                         |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 无变化                                                                                              | 返回成功，不推进 `contentRevision`，不请求、不解码、不建桶。                                                 |
| 支持的颜色和 `visibility`                                                                           | 原地更新已有 Primitive attribute、material uniform、Billboard 或 Label，并请求下一帧渲染。                   |
| 新颜色表达式缺少驻留属性、fill alpha render state 不兼容、显示从未构建或已驱逐的 bucket             | 只通过 PBF cache/request 路径重建目标 style layer 的 bucket；旧 bucket 继续绘制到 replacement 可用后再替换。 |
| `filter`、`sourceLayer`、几何类型、线宽、高度、layout、图标资源、scene 或 render backend 等结构变化 | 继续走 source 级 rebuild，推进 `contentRevision`。                                                           |

当前支持原地更新的字段包括 `line-color`、`fill-color`、`fill-outline-color`、`circle-color`、`circle-outline-color`、`text-color`、`text-halo-color`、`text-background-color` 和顶层 `visibility`。`layout.visibility` 也可作为兼容输入；如果顶层和 layout 同时设置，以顶层为准。

**一次性换色用 `setLayerStyle`。** 兼容的颜色补丁会在调用期间同步更新当前已提交且就绪的目标图元，下一次渲染即可显示新色。BufferPolygon 会逐个面实例写色，大视野下单次调用可能占用一帧以上。将 `fill-color` 从表达式改为常量会替换整个表达式，包括其中的悬浮、选中和名单判断。

**频繁变化的颜色或名单用 `setConfigProperty`。** 在颜色表达式中预先引用配置键，后续只传新值。例如，将填充色设为 `["coalesce", ["config", "plotFillColor"], "#00ffff77"]` 后，可调用 `manager.setConfigProperty("plotFillColor", "#ff8040")` 换色。需要保留交互优先级时，可把配置表达式放在已有 `case` 的相应颜色分支中。支持的颜色字段见 [运行时配置](./STYLE.md#113-运行时配置)。

配置变化只标记引用该键的颜色字段。绘制时优先处理已提交瓦片，每批最多 32 个实例，共享每帧约 4 ms 的颜色更新软预算，颜色相同会跳过写入。大图层可能经过多帧才全部换色。传入大数组仍有同步的校验、快照和成员索引构建成本。

目标 bucket rebuild 会复用现有 provider 与 manager 级 PBF cache。PBF ready hit 只复制 master buffer 给 Worker，不产生真实下载；PBF miss 才发起请求。同一瓦片旧 revision 的 replacement 结果会被丢弃，瓦片销毁或请求过期会取消对应 replacement 消费者。

`VectorTileLayer.setStyle()`、`VectorTileLayer.clearCache()` 和切换 `renderBackend` 会推进该运行时图层的 `contentRevision`。刷新期间旧瓦片可继续提供覆盖，待新瓦片可绘制后接管对应区域。完整的 `manager.setStyle()` 会移除已有运行时图层，再按新文档创建有样式规则的数据源和图层。

## 10. 任务调度和取消

network、decode、build 使用独立的 `VectorTileTaskScheduler`：

- 优先级较小的任务先执行；
- 四叉树根据相机距离设置加载优先级；
- 排队任务可重新排序；
- 瓦片离开视野、图层删除、样式变化和渲染缓存清理会取消对应消费者任务；
- 相同 PBF key 的消费者共享底层网络任务；单个消费者取消不会影响其他消费者，最后一个消费者取消时才调用 Cesium `Request.cancel()`；
- 已转交 Worker 的解码不能中断 Worker 当前函数，但每个瓦片使用创建时的样式快照；过期内容代的结果会被忽略，不会接管当前画面。

## 11. 缓存和资源释放

缓存分成两层：每个 `VectorTileLayer` 拥有独立的渲染 `VectorTileCache`，manager 持有所有 source 共享的原始 `VectorTilePbfCache`。

`VectorTile`、`VectorTileQuadtreeProvider` 和 `VectorTileLayerCollection` 在完成各自的清理后调用 `destroyVectorTileObject`。Cesium 的 `destroyObject` 通过枚举替换实例方法，而 `class` 方法默认不可枚举。兼容函数在销毁时把这些方法登记为当前实例的可枚举属性。销毁后，`isDestroyed()` 返回 `true`，误调用实例方法或重复销毁会在开发构建中抛出 `DeveloperError`。

在仓库根目录运行销毁回归测试。

```sh
node --test Apps/Demos/LoadVectorTile/test/VectorTile.test.js Apps/Demos/LoadVectorTile/test/VectorTileQuadtreeProvider.test.js Apps/Demos/LoadVectorTile/test/VectorTileLayerCollection.test.js
```

渲染缓存：

- key 为 `[contentRevision, x, y, level]`；
- 四叉树引用通过 `referenceCount` 维护；
- 未完成且引用归零的瓦片立即取消并销毁；
- READY 且引用归零的瓦片可以保留在 LRU 中复用；
- 超过 `cacheBytes` 后，从最久未使用且引用为零的瓦片开始淘汰；
- 淘汰时取消任务、释放父级引用并销毁所有 Primitive；
- 图层样式、后端变化和显式缓存刷新会先推进内容代，再把旧缓存标记为 stale，等引用释放后确定性销毁。

原始 PBF 缓存：

- key 包含 source namespace、解析后的资源身份和 `(level, x, y)`，不包含样式、filter 或 `contentRevision`；
- ready entry 私有保存不可变 master `ArrayBuffer`，每个解码消费者得到独立副本，只有副本会 transfer 给 Worker；
- 按 master `byteLength` 和 LRU 严格控制在 `pbfCacheBytes` 内；零字节不驻留，单个响应大于预算时直接服务消费者但不挤出已有小 entry；
- `pbfCacheBytes: 0` 只禁用 ready 驻留，同 key 的 pending 请求仍会合并；
- 同一 URL 背后的服务端数据原地更新时，应调用 `manager.clearPbfCache()` 或使用版本化 URL。

常用操作：

```js
layer.show = false;
layer.setStyle(newStyleDocument);
layer.clearCache();
manager.clearPbfCache(); // 只清 ready PBF，保留当前已绘制 Primitive
manager.clearCache();
manager.vectorTileLayers.remove(layer, true);
```

`manager.clearCache()` 会同时推进各 layer 的渲染内容代并清除 ready PBF，适用于冷启动测试。两种 manager 清理都会推进 PBF cache generation，清理前已在途的响应仍可服务既有消费者，但不会回填 ready cache。

`pbfCacheBytes` 只限制 ready master payload，不是浏览器进程总内存上限。样式切换期间可能同时存在 master、解码工作副本、Worker 输出及新旧渲染内容代，浏览器任务管理器也可能晚于 JS 引用释放才回落。

当前 Demo 显式使用更保守的驻留预算：`tileCacheSize: 50`，每个示例 vector source 的 `cacheBytes: 16 * 1024 * 1024`。公共默认值仍是 manager `tileCacheSize: 100`、source `cacheBytes: 64 MiB`。

## 12. 性能诊断

### 地块换色与名单高亮

“开始高亮测试”调用 `_test()`，每 5 秒生成一组 50 万个连续数字 ID。实际测试内容取决于定时器中启用的调用。启用 `setConfigProperty("highlightPlotIds", [...ids])` 时测试名单高亮，改为 `setLayerStyle` 写入随机填充色时测试整层换色。单独测量换色 API 时可以省去生成名单的循环。

重复启动会沿用同一个定时器。`_stopTest()` 停止定时器并清空名单。如果已用常量替换填充色，刷新页面恢复初始样式后，再用实际地块的 `plot_id` 验证名单。初始填充色依次判断选中、悬浮、名单命中和分公司配色，名单命中时显示红色。

```js
_vectorTileManager.setConfigProperty("highlightPlotIds", [plotId]);
_vectorTileManager.setConfigProperty("highlightPlotIds", []);
```

同步换色可查看 `styleInPlaceUpdates`、`styleInPlaceInstanceUpdates` 和 `styleBucketRebuilds` 的增量，确认本次是否原地更新以及涉及多少实例。名单测试可比较 `configFillColorEvaluations` 和 `configFillColorWrites`，分别表示重新求色和实际写入的面实例数。

### 诊断数据

Demo 创建 manager 时已启用诊断，可直接在浏览器控制台读取快照。

```js
const result = window._vectorTileManager.diagnostics.snapshot();
```

常用指标：

```js
result.durations.frameCpu.p95Ms;
result.durations.request;
result.durations.workerDecodeRoundTrip;
result.durations.primitiveBuild;
result.durations.packedGeometryBuild;

result.gauges.residentCacheBytes;
result.gauges.residentPbfCacheBytes;
result.gauges.residentPbfCacheEntries;
result.gauges.residentStyleBuckets;
result.gauges.residentRenderPrimitives;
result.gauges.residentFeatureTableEntries;
result.gauges.residentPickPropertyValues;
result.gauges.offscreenResidentVectorTiles;
result.gauges.queuedNetworkTasks;
result.gauges.queuedDecodeTasks;
result.gauges.queuedBuildTasks;
result.gauges.currentContentRevision;
result.gauges.refreshRetainedTiles;
result.gauges.retiredResidentTiles;
result.gauges.staleResidentTiles;

result.counters.clippedFeatures;
result.counters.outOfBoundsPositions;
result.counters.cacheHits;
result.counters.cacheEvictions;
result.counters.pbfCacheHits;
result.counters.pbfCacheMisses;
result.counters.pbfCacheEvictions;
result.counters.pbfCacheCopies;
result.counters.pbfCacheOversizeSkips;
result.counters.pbfRequestJoins;
result.counters.downloadedBytes; // 仅真实 fetch，PBF hit 不重复累计
result.counters.suppressedLodVectorTiles;
result.counters.packedLineBuckets;
result.counters.styleNoopUpdates;
result.counters.styleInPlaceUpdates;
result.counters.styleInPlaceInstanceUpdates;
result.counters.styleInPlacePointUpdates;
result.counters.styleBucketRebuilds;
result.counters.styleBucketPropertyFallbacks;
result.counters.styleBucketRenderStateFallbacks;
result.counters.styleBucketReplacementCommits;
result.counters.styleSourceRebuilds;
```

## 13. 基准测试

固定视角冷/热采样：

```js
await window._vectorTileBenchmark.capture("world", {
  cold: true,
  sampleMs: 5000,
});

await window._vectorTileBenchmark.capture("regional", {
  warmupMs: 1000,
  sampleMs: 5000,
});
```

可用场景：`world`、`regional`、`close`。

instances/packed A/B 测试需要传入待比较的运行时图层。当前地块填充图层使用 BufferPolygon。测 packed 收益时，应选择满足第 8 节条件的线图层所在的数据源。

```js
const layer = window._vectorTileManager.vectorTileLayers.get(0); // 按实际数据源选择索引
const result = await window._vectorTileBenchmark.compareBackends(
  layer,
  "world",
  { sampleMs: 5000 },
);

console.table(result.frameCpuP95);
```

下面的示例在固定近景测一次同步换色。`measureStyleUpdate()` 会保留更新后的样式，示例先保存原规则，采样结束后恢复，便于继续测试名单高亮。

```js
const layerId = "res_parent_plot-fill";
const original = window._vectorTileManager.getLayerStyle(layerId);
try {
  const result = await window._vectorTileBenchmark.measureStyleUpdate(
    layerId,
    { paint: { "fill-color": "#ff8040" } },
    "close",
  );
  console.table(result.update.counters);
  console.table(result.update.gauges);
} finally {
  window._vectorTileManager.setLayerStyle(layerId, original, false);
}
```

摘要会直接列出 PBF hit/miss、真实下载字节、decode/build 计数、style no-op/in-place/bucket/source rebuild 计数、`currentContentRevision`、Primitive 数、feature/pick 属性驻留和离屏瓦片驻留。稳定视角下，纯颜色或显隐原地更新应保持 `downloadedBytes`、`pbfCacheMisses`、`decodedFeatures` 和 `styleSourceRebuilds` 为 `0`。

`compareBackends()` 的 `result.frameCpuP95` 包含以下字段。

```text
instancesMs
packedMs
improvementPercent
packedActivated
passesAdoptionThreshold
```

只有 `packedActivated === true` 且提升达到 20%，才建议将 packed 设为默认。

## 14. 当前 Demo

`index.html` 提供 style document 示例：

- `instances（可拾取）`：创建允许 picking 的图层；
- `packed（不可拾取）`：创建 packed 实验图层；
- style document 示例：演示同一 source 下的 fill、line、symbol、filter、表达式和 terrain 配置；
- 点击地图后，右侧面板显示拾取属性；
- 控制台可通过 `window._viewer`、`window._vectorTileManager` 和 `window._vectorTileBenchmark` 访问场景、图层管理器和基准测试。

运行前需要：

1. 已构建 `Build/CesiumUnminified`；
2. PBF 服务允许浏览器跨域访问；
3. 修改 Demo 中的 URL 模板和 `sourceLayer` 为实际服务；
4. 使用 HTTP 服务打开页面，不要直接通过 `file://` 打开；
5. Worker 文件更新后强制刷新浏览器，避免旧模块缓存。

## 15. 已知限制

- symbol 已支持图标和文字，并补齐了图标锚点、图标宽高、文字锚点、文字背景和背景 padding；同时支持 `symbol-placement: "polygon-center"` 在面中心绘制标注，但当前仍未实现碰撞避让、沿线文字、图标旋转对齐和完整字体栈管理；
- `symbol-placement: "polygon-center"` 当前按瓦片内 polygon 片段计算中心，跨瓦片大面可能出现重复标注；
- `circle` 图层当前使用 Billboard + canvas 圆形纹理，支持颜色、描边、半径、offset 与贴地；尚未实现 `circle-opacity`、`circle-blur` 等附加字段；
- `clampToGround: true` 与非零 `heightOffset` 在线/面上不能同时严格满足，当前会降级为普通高度渲染；
- packed 当前只优化大量同色线，不支持逐要素拾取；当 `line` 图层同时需要绘制 polygon outline 时会自动回退到 instances；
- Worker 当前为单实例，`maximumDecodeTasks` 限制提交链路，但 Worker 内仍串行执行消息；
- 面裁剪按单环执行，不能修复源数据中的自相交、重复面或复杂拓扑错误；
- 源数据本身重叠时，客户端不会自动 dissolve；
- `WMTSGeoVectorTileProvider` 属于遗留实验分支，没有完整接入当前 MVT Worker/Primitive 主链；
- `@mapbox/vector-tile` 和 `pbf` 当前从 jsDelivr ESM 加载，离线部署应改为本地依赖并固定版本；
- 本目录使用 Cesium 内部四叉树类，升级 Cesium 时需要回归验证内部接口变化。

## 16. 推荐后续工作

1. 为线、面裁剪和状态机补充正式自动化测试；
2. 将 MVT/PBF 依赖本地化并固定版本；
3. 根据真实 A/B 数据决定是否保留 packed 后端；
4. 如 packed 确有收益，将宽线展开和 Geometry 合并进一步迁移到专用 Worker；
5. 增加 symbol 碰撞避让、沿线文字、图标旋转对齐和字体栈管理；
6. 完善 WMTS GeoJSON 分支或将其移出当前主框架。
