# 运行时配置与填充色热更设计

## Context

`VectorTileStyleExpressionUtils` 集中维护操作符校验、求值和属性依赖分析，`VectorTileBucketUtils` 负责把结果解析为 Cesium 颜色。普通 fill 和 BufferPolygon fill 均在主线程求填充色，四叉树已有当前绘制集和缓存瓦片提交前的样式更新入口。

## Goals / Non-Goals

首期接入普通 fill 和 BufferPolygon 的 `paint.fill-color`，复用现有属性投影、图元改色、透明状态回退及瓦片提交机制。Mapbox 导入样式的 scope 与 schema、其他样式字段和运行时过滤属于后续能力。

## Decisions

### 采用单键配置取值

`["config", "key"]` 沿用 Mapbox 单键取值和缺失返回 `null` 的语义。LoadVectorTile 的配置空间由 manager 管理，所有引用同一个键的填充色共享该值。表达式求值通过只读上下文访问配置。样式文档与 Worker 任务携带原有的可序列化规则，其中 `config` 节点只含字符串键。首期校验在 `fill-color` 允许嵌套 `config`，对其他位置给出带字段路径的错误。配置依赖收集跳过 `literal`，属性依赖收集仍能识别同一表达式里的 `["get", "plot_id"]`。 [Mapbox config 表达式](https://docs.mapbox.com/style-spec/reference/expressions/#config)

```js
["in", ["get", "plot_id"], ["config", "highlightPlotIds"]]

manager.setConfigProperty("highlightPlotIds", ids);
```

### 每次替换只生成一份数组快照和查询索引

`setConfigProperty()` 在发布配置前校验键与可序列化值，按原类型及内容判断是否变化。有效的新配置由 manager 持有不可变快照，可在加载样式前写入，在 manager 生命周期内可读，随 manager 销毁释放。应用代码修改提交的输入数组时，已发布值继续保持快照内容。

对配置数组，在发布时为快照建立一次 `Set` 查询索引，通过数组身份关联给 `in`。命中该索引时直接使用 `Set.has()`。原始数组保持顺序与重复项，让 `at`、`index-of`、`length` 等操作继续使用各自的数组语义。普通数组和字符串继续走现有 `in` 分支。旧快照和索引随引用释放，bucket 仅记录已应用的版本。

### 通过已有渲染入口更新依赖配置的填充

在样式规则建立、更新或移除时更新填充色的配置依赖。配置变化只推进引用该键的图层的配置版本，并合并渲染请求。样式文档 revision、内容代和 PBF 缓存沿用原有生命周期。通过四叉树绘制集消费版本差异，按 bucket 的实例与 feature 映射重新求色，比较最终颜色后才写入当前图元。普通填充如果遇到不兼容透明状态，复用目标 bucket 重建回退。初次建桶及替换建桶也使用同一配置读取方式。

可见 bucket 使用共享的每帧软预算推进改色，在预算内保存遍历进度。保留已完成的 bucket 版本和正在处理的版本，更新过程中收到新版本时，从头对该 bucket 的实例重新求值并比较当前颜色。这样能覆盖上一批已经写过和尚未写过的实例。现行 `feature-state` 仍参与每次求值，Demo 保持选中、悬浮、名单命中、默认色的分支顺序。

新实例创建时读取最新配置。缓存 bucket、分帧填充的 bucket 和 replacement 在首次提交前核对版本，若版本落后则先补齐颜色。同步期间复用现有祖先或旧 bucket 覆盖机制。离屏 bucket 可以等到将要绘制时再消费版本差异。bucket 移除或重建时丢弃已销毁图元的待更新工作。

## Risks / Trade-offs

- 仍需遍历当前绘制的实例。用相同视角和名单记录重算、实际写色和帧时间，确认剩余开销后再评估按 `plot_id` 建立倒排索引。
- 普通渲染路径的透明 pass 和 BufferPolygon 的材质更新机制不同。分别覆盖兼容颜色原地更新及不透明到半透明的结果，确保旧覆盖正确接管。
- PBF 数字与字符串 ID 使用各自类型。测试同时包含数值 ID、字符串 ID 和缺失属性，确认名单与输入类型按现有成员匹配规则处理。

## Migration Plan

先实现表达式和配置存储，再接入填充色更新。Demo 将固定表达式放进初始化样式，`_test()` 只提交离散名单，并使用单一定时器进行固定视角对照。现有调用方可以继续使用 `setLayerStyle()`，需要名单热更的调用方可以逐图层切换到 `config` 表达式。
