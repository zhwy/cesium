# 矢量瓦片样式热更新增量规格

## RENAMED Requirements

- FROM: `### Requirement: 配置更新仅使依赖它的填充颜色失效`
- TO: `### Requirement: 配置更新仅使依赖它的图层颜色失效`
- FROM: `### Requirement: 瓦片按配置版本同步填充颜色`
- TO: `### Requirement: 瓦片按配置版本同步图层颜色`

## MODIFIED Requirements

### Requirement: 配置更新仅使依赖它的图层颜色失效

运行时配置变化 SHALL 只使引用该键的受支持颜色字段待更新。对于现有渲染状态可表达的颜色，系统 SHALL 复用瓦片及已提交图元或点对象，只写入最终值发生变化的渲染属性。兼容更新 SHALL 保持 PBF 请求、解码、建桶和 source 内容代不变。

#### Scenario: 更新大片离散 ID 名单

- **WHEN** 一个已加载的 BufferPolygon fill 图层用 `in` 查询大名单，且调用方替换该配置
- **THEN** 系统 SHALL 在同一配置版本中复用名单和成员索引，并避免逐实例线性扫描、逐瓦片复制名单以及触发 PBF 请求、解码或建桶
- **AND** 与名单分支组合的选中和悬浮优先级 SHALL 由原表达式决定

#### Scenario: 更新未被当前样式引用的配置

- **WHEN** 调用方设置了当前图层未引用的键
- **THEN** 当前图层 SHALL 跳过重新求色，之后引用该键的样式 SHALL 能读取已存储的值

#### Scenario: 普通填充的透明度变化

- **WHEN** 配置变化使普通填充现有的不透明渲染状态无法正确绘制最新颜色
- **THEN** 系统 SHALL 使用目标 bucket 的现有重建回退，替换完成前继续使用旧覆盖

#### Scenario: 普通线或面轮廓的透明度变化

- **WHEN** 配置变化使普通线或普通面轮廓现有的渲染状态无法正确绘制最新颜色
- **THEN** 系统 SHALL 通过现有目标 bucket 重建回退恢复正确颜色，保持同源其他 bucket 不变

#### Scenario: 多类图层共用配置键

- **WHEN** 普通线、BufferPolyline 线、面轮廓、圆点和文字颜色表达式引用同一个键，且该键更新为兼容颜色
- **THEN** 系统 SHALL 更新这些表达式对应的颜色，并保持不依赖该键的字段和图层不变

#### Scenario: 已提交的共享点读到新颜色

- **WHEN** 配置变化使已提交的圆点颜色或文字颜色发生变化
- **THEN** 已提交的 Billboard 或 Label SHALL 在渲染时使用更新后的图像或对应颜色属性，保留共享点对象身份

### Requirement: 瓦片按配置版本同步图层颜色

系统 SHALL 优先更新正在绘制的颜色 bucket，允许将大量要素的更新分摊到多个渲染帧。新建、重新进入视野和替换的 bucket SHALL 在首次提交前应用最新值。滞后的 bucket SHALL 补齐自上次同步以来受配置变更影响的所有颜色。

#### Scenario: 配置更新后加载或重新显示瓦片

- **WHEN** 新瓦片结束构建，或离屏缓存瓦片重新进入视野
- **THEN** 其首次提交的颜色 SHALL 使用当前配置，已缓存的兼容 bucket SHALL 原地补齐颜色

#### Scenario: 分帧更新期间再次替换名单

- **WHEN** 部分实例已应用某一版本配置，其余实例仍待更新，且系统收到更新的版本
- **THEN** 系统 SHALL 优先执行最新版本，并确保已写入和未写入的实例均最终显示最新配置对应的颜色

#### Scenario: 离屏期间更新多个键

- **WHEN** 一个缓存 bucket 离屏期间，其填充色和轮廓色或两项文字颜色分别依赖的键先后发生变化
- **THEN** 该 bucket SHALL 在重新提交前同步两个字段的最新颜色

#### Scenario: 重建期间配置再次变化

- **WHEN** 目标 bucket 正在重建，且完成前再次收到配置变更
- **THEN** 新 bucket SHALL 在使用最新配置且可绘制后替换旧 bucket
