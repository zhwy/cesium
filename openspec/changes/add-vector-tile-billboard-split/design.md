# LoadVectorTile 分屏设计

## Context

一个 source 由多个样式规则消费。圆点和图标分别由 `VectorTileCircleBucket`、`VectorTileSymbolBucket` 生成，最终通过 `VectorTilePrimitiveBucket.addBillboardDescriptor()` 登记。四叉树将已提交瓦片的点交给 `SharedPointCollections`，同源规则共用 BillboardCollection。文字使用独立的 Label 描述和集合。

Cesium 的 `UniformState` 将场景比例乘以绘图缓冲区宽度。原生 Billboard 片元着色器按每个对象的方向与这个像素位置比较，拾取派生着色器也执行原片元逻辑。现有样式更新只把显隐和指定颜色识别为可原地更新，新增字段需显式纳入分类。

## Goals / Non-Goals

- 统一定义方向和图元接入位置，让初次构建、热更新和重新提交使用同一规则。分屏线只由场景持有，点集合继续按现有生命周期共享。
- 首期仅支持竖直分隔线和原生 Billboard。Label 及其背景、线、面、轮廓均不接入。保留现有贴地定位、缩放和 feature-state 行为。
- 不修改引擎或 Worker 协议，不接管全局绘制命令，不预建派生着色器、裁剪矩形或其他后端的空实现。

## Decisions

### 1. 样式决定方向，场景决定位置

`VectorTileStyleUtils` 规范化图层顶层字段，`VectorTileStyleRule` 保存并序列化字符串。图层可省略该字段，省略等同于 `none`。与 `useBufferPrimitive` 一样，各类图层都能保存合法值，当前仅 Billboard 消费它。文档要列明生效范围，尤其是同一个 symbol 的图标会被切开，文字和背景依旧完整显示。保留方向便于一个样式模板用于多类图层。

| 样式值 | Cesium 枚举 | 圆点和图标 |
| --- | --- | --- |
| `none` | `SplitDirection.NONE` | 不裁剪 |
| `left` | `SplitDirection.LEFT` | 保留左侧 |
| `right` | `SplitDirection.RIGHT` | 保留右侧 |

例如两个样式图层可以共用同一份点数据，仅用不同颜色和方向比较。下面是样式的 `layers` 片段，假设已声明 `places` 数据源。

```json
[
  {
    "id": "places-left",
    "type": "circle",
    "source": "places",
    "sourceLayer": "poi",
    "splitDirection": "left",
    "paint": { "circle-color": "#008f96", "circle-radius": 10 }
  },
  {
    "id": "places-right",
    "type": "circle",
    "source": "places",
    "sourceLayer": "poi",
    "splitDirection": "right",
    "paint": { "circle-color": "#d46023", "circle-radius": 10 }
  }
]
```

将方向放在 source 上会限制同源对比。将比例放在样式中会导致拖动频繁触发样式更新，还可能与已有影像分屏冲突。应用负责设置 `scene.splitPosition`，manager 加载样式时保持场景当前值。只有显式启用的示例可将分隔线初始化到中间，退出时恢复原场景比例。

### 2. 统一处理器负责映射和应用，按绘制内容接入

在 `src/VectorTileSplitter.js` 内集中维护合法方向、缺省值、到引擎枚举的映射与应用到 Billboard 描述的操作。方向校验可接受图层 id 以产生字段级错误。使用无状态操作，不持有场景、瓦片、集合或逐要素注册表。保持样式规范化可在无浏览器环境运行。

```text
layers[].splitDirection --> VectorTileStyleRule
                                    |
                                    v
                            VectorTileSplitter
                                    |
circle / symbol icon --> Billboard descriptor --> SharedPointCollections
                                                           |
scene.splitPosition --> czm_splitPosition --> Billboard render / pick

symbol text ---------> Label descriptor ----> LabelCollection
```

- 首次构建在公共的 Billboard 描述登记处写入枚举，避免两个 bucket 分别解释方向。Label 描述不包含该属性。
- 热更新复用相同的映射和写入逻辑，恢复 `none` 时显式写入 `SplitDirection.NONE`，防止旧值残留。共享集合只将实际存在于描述上的字段同步到对应句柄。
- 逐对象原生属性允许同一集合混合三个方向。按方向拆集合会重复管理图集和拾取登记。按锚点设置 `show` 无法裁掉跨线图标的一部分。
- 后续可在处理器中增加独立的图元适配逻辑。若需派生绘制命令，可从 `VectorTileQuadtreePrimitive.renderTiles()` 的单图元提交边界评估。贴地 Buffer 由地表合成，需另行设计。本期不选择其后端或回退方式。

### 3. 通过已有样式版本传播方向

`createVectorTileStyleUpdatePlan()` 对相同方向保持 `NO_OP`，仅方向变化归入 `IN_PLACE_APPEARANCE`。在 `refineStyleLayerUpdatePlan()` 中避免仅改方向触发 `MISSING_BUCKET`。混合补丁继续执行颜色属性依赖、显隐和结构变更的检查。

通过 `applyStyle()` 同步描述和 `pointBucket.updateProperties`，让 `_syncLayerPointCollections()` 依据版本更新既有句柄。两个点 bucket 的属性列表和提前返回条件都要覆盖方向。特别注意 symbol 的默认更新范围取自 labels 数量，图标可能更多，甚至完全没有文字。将方向同步放在独立的 Billboard 遍历中，避免按文字下标关联图标。纯颜色配置的分帧循环不重复执行方向更新。

离屏期间可能跨过多次样式更新。恢复、异步完成或替换时，在共享集合首次同步前获取最新方向，不能只依赖最后一次补丁的字段列表。保持原有拾取登记、点图像和 feature-state 标识。方向变化允许更新目标图层的 Billboard 属性，拖动比例没有这项开销。

### 4. 示例交互与拾取

提供可选的同源对比示例，包含方向相反的圆点、图标及带文字的图标。使用画布客户区计算水平比例并限制到 0 至 1，更新 `scene.splitPosition` 后调用 `requestRender()`。不写入样式、不遍历点。拖动时隔离相机操作，清除失效 hover，结束后在下一次有效指针事件重新拾取。退出时解绑交互并恢复相机和原有展示。

使用原生 GPU 裁剪隐藏片元，再由 `resolvePickedFeature()` 解析正常命中。禁止根据图层方向事后丢弃整个要素，这会漏掉下层目标，也会误伤同一 symbol 的全屏文字。示例的点击与悬浮共用边界判断。将指针横坐标和分隔线换到同一绘图缓冲区单位，默认 3 × 3 拾取窗口可能跨线时改用 1 × 1，其他区域保留原有容差。精确落在片元中心的等值情况沿用 Cesium 原生比较。应用直接调用较大范围拾取时仍可能包含两侧的有效像素，文档需说明。

## Risks / Trade-offs

- [同源同 id 的两个表示可能同时高亮] → 保留共享状态语义，用拾取结果的图层 id 验证实际命中。重叠验收另选不同 id 排除干扰。
- [仅用 mock 无法证明 GPU 裁剪与拾取一致] → 在真实 WebGL 下测试边缘、叠放、图文分离、缩放与按需渲染。记录未运行项和数据源限制。
- [非 Billboard 方向被保存但暂不生效] → 在样式文档和示例中标注支持矩阵。未来扩大支持范围时评估既有样式的行为变化。

## Migration Plan

旧样式无需迁移。先在可选示例启用对比，验证后再由业务样式设置方向。将方向恢复为 `none` 即可停用裁剪，退出示例恢复原比例。回滚代码时移除新增配置即可，无持久化数据变更。
