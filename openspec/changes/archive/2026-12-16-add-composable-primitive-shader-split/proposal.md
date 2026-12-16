# 非贴地线面的片元扩展与统一分屏

## Why

同一条线或同一个面切换渲染后端时，已保存的左右方向只在非贴地 Buffer 路径生效。普通 Primitive、packed 线和 Buffer 的片元程序入口不同，重复实现裁剪会让显示、拾取和热更新规则逐渐产生差异。

## What Changes

- 提供引擎内部的片元扩展组合机制，按顺序组合裁剪和原始着色前后的处理。首个生产扩展仅实现分屏。
- **BREAKING** 已配置 `left` 或 `right` 的 LoadVectorTile 非贴地普通线、面、轮廓及 packed 线将从全屏变为按方向显示。省略或设为 `none` 可保持全屏。实际贴地线面与文字维持原行为。
- 非贴地 Buffer 线面及轮廓通过同一扩展执行分屏，保留直接使用集合时的 API、透明度处理、拾取和资源复用。
- 方向可原地切换，拖动仅更新场景分隔线。保留 packed 的材质、后端选择及不参与拾取的限制。

## Capabilities

### New Capabilities

- `fragment-shader-composition` 规定片元扩展顺序、参数隔离、兼容性及程序复用。

### Modified Capabilities

- `vector-tile-split` 扩大线面覆盖范围，明确实际贴地例外、跨后端边界和拾取行为。
- `vector-style-document` 更新方向往返和旧样式生效范围。
- `vector-tile-style-hot-update` 覆盖普通和 packed 图元的方向更新、混合补丁与异步恢复。

## Impact

涉及引擎 Scene 下的共享扩展和两个 Buffer 渲染器、LoadVectorTile 图元登记与样式同步、样式说明及测试。沿用现有几何、Worker、缓存和样式字段。无新增外部依赖，不向样式开放 GLSL。

实施时须在 `Apps/Demos/LoadVectorTile/src/MIGRATION.md` 新增独立增量章节，按实际差异逐文件列出全部引擎源码变更、bdh-cesium 目标路径与迁移步骤，并记录验证和回退方法。
