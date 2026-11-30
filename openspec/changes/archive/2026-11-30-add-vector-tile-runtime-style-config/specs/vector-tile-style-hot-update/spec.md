# 样式热更新增量规格

## ADDED Requirements

### Requirement: 可独立替换运行时样式配置

`VectorTileLayerManager.setConfigProperty(key, value)` SHALL 在当前 manager 中设置或替换一个运行时配置值。键 MUST 为非空字符串，值 MUST 为可序列化字面量。调用方修改原输入后，已设置的值 SHALL 保持不变。方法 SHALL 返回配置值是否变化。

#### Scenario: 替换和清空地块名单

- **WHEN** 调用方连续提交不同的 ID 数组，最后提交空数组
- **THEN** 系统 SHALL 依次使用完整的新名单，且空数组使所有地块均不命中名单

#### Scenario: 重复设置相同的值

- **WHEN** 提交的配置值与当前值内容相同
- **THEN** 方法 SHALL 返回 `false`，并跳过重新求色和渲染请求

#### Scenario: 输入无效

- **WHEN** 调用方传入空键或不可序列化的值
- **THEN** 方法 SHALL 拒绝该次更新，并保留先前的配置值

### Requirement: 配置更新仅使依赖它的填充颜色失效

运行时配置变化 SHALL 只使引用该键的填充色待更新。对于现有渲染状态可表达的颜色，系统 SHALL 复用瓦片及图元，仅写入最终颜色有变化的实例。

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

### Requirement: 瓦片按配置版本同步填充颜色

系统 SHALL 优先更新正在绘制的填充 bucket，允许将大量实例的更新分摊到多个渲染帧。新建和重新进入视野的 bucket SHALL 在首次提交前应用最新值，正在执行的旧版本更新 SHALL 收敛到最新配置。

#### Scenario: 配置更新后加载或重新显示瓦片

- **WHEN** 新瓦片结束构建，或离屏缓存瓦片重新进入视野
- **THEN** 其首次提交的颜色 SHALL 使用当前配置，已缓存的兼容 bucket SHALL 原地补齐颜色

#### Scenario: 分帧更新期间再次替换名单

- **WHEN** 部分实例已应用某一版本配置，其余实例仍待更新，且系统收到更新的版本
- **THEN** 系统 SHALL 优先执行最新版本，并确保已写入和未写入的实例均最终显示最新配置对应的颜色
