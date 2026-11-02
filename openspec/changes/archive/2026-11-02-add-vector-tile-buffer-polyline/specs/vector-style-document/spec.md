## RENAMED Requirements

- FROM: `### Requirement: Buffer 开关仅路由本期支持的 fill 图层`
- TO: `### Requirement: Buffer 开关路由支持的 fill 和 line 图层`

## MODIFIED Requirements

### Requirement: Buffer 开关路由支持的 fill 和 line 图层

系统 SHALL 在 `type === "fill"` 或 `type === "line"` 且 `useBufferPrimitive === true` 时选择对应 Buffer bucket：fill 使用 BufferPolygon，其已配置 outline 使用 BufferPolyline；line 使用独立 BufferPolyline bucket。显式 false 或省略时 MUST 继续选择原有 fill/line bucket。circle/symbol SHALL 保持原有渲染，即使配置为 true；该支持范围 MUST 在样式文档中说明。source.renderBackend SHALL 保留现有 instances/packed 语义，已启用 Buffer 的 fill/line SHALL 优先按图层开关路由。

#### Scenario: 同源新旧 fill 并存

- **WHEN** 同 source 的两个 fill 图层分别配置 true 和 false
- **THEN** 前者构建 BufferPolygon bucket 并以 BufferPolyline 绘制已配置轮廓，后者构建原有 fill bucket，双方不改变对方配置

#### Scenario: line 配置为 true

- **WHEN** line 图层配置 useBufferPrimitive 为 true
- **THEN** 系统构建独立 BufferPolyline bucket，保留原有线及 Polygon 环边界的绘制能力

#### Scenario: 其他图层配置为 true

- **WHEN** circle 或 symbol 图层配置 useBufferPrimitive 为 true
- **THEN** 字段被保留但仍构建该类型原有 bucket，不创建 Buffer 线面集合

### Requirement: 开关变化沿用结构样式重建

系统 SHALL 将规范化后 true/false 的变化视为结构样式变化，沿用现有 source 重建和资源清理流程；省略与 false SHALL 视为同值。初次建桶及后续 replacement bucket MUST 根据最新图层配置选择路径。开关配置本身 SHALL NOT 引入第二套加载或调度体系。

#### Scenario: 运行时启用和关闭

- **WHEN** 通过 setLayerStyle 将已有 fill 或 line 的 useBufferPrimitive 从 false 改为 true，之后改回 false
- **THEN** 两次更新分别按现有结构重建流程选择对应 Buffer 和原有 bucket，fill 的已配置轮廓随填充后端一起切换，清理被替换资源并保持原有请求、解码、缓存和调度接口

#### Scenario: 默认值变化不造成重建

- **WHEN** 图层从省略 useBufferPrimitive 更新为显式 false 且其他字段不变
- **THEN** 系统按规范化后的相同样式处理，不触发额外重建
