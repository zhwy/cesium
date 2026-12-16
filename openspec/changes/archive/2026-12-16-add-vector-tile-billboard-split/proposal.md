# 矢量瓦片图层分屏与 Billboard 首期支持

## Why

LoadVectorTile 的多个样式图层复用同一数据源和点集合，目前无法在一个场景中左右对比圆点或图标。Cesium 已经支持逐 Billboard 裁剪，可以先用这条路径确定统一的方向配置、热更新和拾取行为，后续再接入其他图元。

## What Changes

- 在样式图层顶层增加 `splitDirection`，取值为 `none`、`left`、`right`，默认 `none`。同源图层可独立选择方向，共用场景的 `scene.splitPosition`。
- 在 LoadVectorTile 内建立统一分屏处理器。首期使用原生 Billboard 属性，覆盖 `circle` 和 `symbol` 的图标，保留现有共享集合。
- 图文共存时仅裁剪图标。文字、描边和背景在两侧照常显示并遵循原有拾取规则。线、面、轮廓和 Label 分屏留到后续变更。
- 支持通过 `setLayerStyle()` 原地切换方向。拖动分隔线只更新场景比例并请求渲染。验证重叠要素、边界拾取和缓存瓦片重新提交。
- 提供可选的左右对比示例和样式文档，标明本期支持范围。

## Capabilities

### New Capabilities

- `vector-tile-split` 定义场景分隔线、按图元应用方向、可见片元与拾取的一致性。

### Modified Capabilities

- `vector-style-document` 定义方向字段、校验、默认值及样式往返。
- `vector-tile-style-hot-update` 定义方向的原地切换、组合更新和缓存同步。

## Impact

实现范围限于 `Apps/Demos/LoadVectorTile` 的样式规则、点 bucket、共享点提交、Demo、文档和测试。沿用现有 manager、拾取注册表和 feature-state 身份。无需修改引擎、Worker 协议或渲染后端，也不引入第二个 Viewer、派生绘制命令或新的 ShaderProgram。
