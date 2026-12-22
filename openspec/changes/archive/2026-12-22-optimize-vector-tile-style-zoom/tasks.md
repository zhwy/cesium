# Tasks

以下路径均相对于 `Apps/Demos/LoadVectorTile/`。

## 1. 按需采样与缩放计算

- [x] 1.1 修改 `src/VectorTileStyleUtils.js`，在透视分支按需读取地形，支持调用方传入本轮采样记录。扩展 `test/VectorTileStyleZoom.test.js`，验证独立调用沿用原结果，正交跨度和无相机时查询次数为零。
- [x] 1.2 在 `test/VectorTileStyleZoom.test.js` 对照原公式，覆盖低空 1 米下限、负高程、零值、未就绪及非有限值、不同纬度和视口。验证本轮无效值仅查询一次，下轮可恢复，256 与 512 宽度在未触及缩放下限时相差一级。

## 2. 覆盖选择、绘制和拾取

- [x] 2.1 在 `src/VectorTileQuadtreePrimitive.js` 的一次 `renderTiles` 内共享采样记录，经 `src/VectorTileLayer.js` 传入样式计算并说明参数生命周期。用 `test/VectorTileQuadtreePrimitive.test.js` 串联内置缩放计算，验证四层经过覆盖选择和提交合计查询一次，空集合零次，仅参加提交的图层也能得到本轮缩放值。
- [x] 2.2 扩展 `test/VectorTileQuadtreePrimitive.test.js`，验证同帧号下视角变化、无帧号连续拾取、多场景、切换地形和静止相机地形就绪时，结果按调用隔离。保留自定义图层单参数调用的回归用例。
- [x] 2.3 在 `test/VectorTileQuadtreePrimitive.test.js` 和现有点集合验收路径中检查 13.99 → 14 → 17 → 14 的阈值往返，核对点、面显示和实际拾取结果。运行 `node --test test/VectorTileStyleZoom.test.js test/VectorTileQuadtreePrimitive.test.js test/SharedPointCollections.test.js test/VectorTileLodSelection.test.js test/VectorTileQuadtreeProvider.test.js`，确认缩放、回退覆盖与请求选级用例均通过。

## 3. 真实场景性能验收

- [x] 3.1 在 `index.html` 的测试会话中加载真实高密度地形和四个 MVT 图层，确认实际网格、瓦片和图元已就绪。对修改前后使用同一路径、分辨率和缓存条件，分别采集平移进入新瓦片与稳定期的样式高程调用数、耗时、帧间隔 P95、超过 50 ms 的帧数和提交量。验证每轮同位置至多一次查询，并记录仍有长帧时的主要调用栈。

## 验收记录

在独立 Chrome 会话中用内存打包的 Demo 对照 HEAD 与工作区三份源码。沿用 SDK 天地图提供器、四个 MVT 源和地块 BufferPrimitive，关闭贴地。浏览器跨域限制下由 Playwright 直连原地址回填真实 PBF。两次均使用新浏览器上下文，禁用 HTTP 缓存，预热 5.5 秒。视口 1280 × 800，分辨率倍率 1.5，起点为东经 124.203974°、北纬 48.159784°，椭球高 19000 米，俯仰角 −89°。3.5 秒内经纬度分别增加 0.0045 和 0.001 弧度，再静止 2 秒。

复测开始时两组各收到 15 次地形和 186 次 PBF 成功响应，四层各提交 46 块瓦片。相机下方先后经过 4 块地形瓦片，观测到单块地形网格 45,594 个三角形。仅统计样式计算内的 getHeight，帧间隔取相邻渲染轮次的开始时间差。

| 阶段 | 版本 | 渲染轮数 | 查询总数 | 每轮最多 | 查询总耗时 ms | 帧间隔 P95 ms | 超过 50 ms | 图元提交总数 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 平移 | 原版 | 207 | 1656 | 8 | 310.6 | 17.3 | 0 | 31513 |
| 平移 | 优化后 | 210 | 210 | 1 | 34.2 | 17.1 | 0 | 31663 |
| 静止 | 原版 | 121 | 968 | 8 | 60.5 | 17.1 | 0 | 10043 |
| 静止 | 优化后 | 121 | 121 | 1 | 10.0 | 16.9 | 0 | 10043 |

首轮平移原版有 1 次超过 50 ms，优化后为 0 次。复测平移单轮查询累计峰值从 30.0 ms 降至 4.7 ms。CPU 采样仍可见 getCameraHeightAboveGround → Globe.getHeight → TerrainMesh.pick → rayIntersect → getClosestTriangleInNode。此次 Demo 的帧间隔 P95 变化较小，不能据此推断 SDK 端掉帧已解决。

拾取验收在独立会话中将地块面和标注区间设为 [14, 17)，固定真实画面，以正交跨度向样式计算输入 13.99、14、17、14。标注数依次为 0、60、0、60，同位置 scene.drillPick 仅在两次 14 同时命中地块面和标注。

指定的五文件测试命令直接运行通过四项。现有 VectorTileLodSelection.test.js 调用了已私有化的方法，首个报错为 tileKey。用 Node registerHooks 仅在测试进程中将源文件已有的 tileKey、getDirectChildCoords、isRegionFullyCovered 挂回类后五项通过。未修改 LOD 源码和测试。
