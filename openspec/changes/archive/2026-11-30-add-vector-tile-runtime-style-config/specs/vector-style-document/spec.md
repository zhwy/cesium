# 样式文档增量规格

## ADDED Requirements

### Requirement: 填充色可以读取运行时样式配置

`fill` 图层的 `paint.fill-color` SHALL 支持 `["config", "key"]` 作为独立值或嵌套表达式。它 SHALL 从当前 manager 的运行时配置读取原类型值，缺失时返回 `null`。配置键 MUST 是非空字符串字面量。样式快照和序列化结果 SHALL 只包含取值表达式。

#### Scenario: 组合属性读取与成员判断

- **WHEN** `fill-color` 使用 `["in", ["get", "plot_id"], ["config", "highlightPlotIds"]]`
- **THEN** 系统 SHALL 保留 `plot_id` 属性并按其原类型判断成员关系，即使关闭拾取也应得到相同结果

#### Scenario: 读取普通值与缺失配置

- **WHEN** 颜色表达式读取已设置的字符串、布尔值、数值或数组，或对缺失配置使用 `coalesce`
- **THEN** 系统 SHALL 保留已设置值的类型，并允许 `coalesce` 为缺失配置选取回退值

#### Scenario: 配置数组可供其他数组操作使用

- **WHEN** `length` 或 `at` 读取配置返回的数组
- **THEN** 结果 SHALL 保持数组的长度、顺序和重复项语义

#### Scenario: 拒绝无效语法和不支持的位置

- **WHEN** `config` 缺少参数、包含多余参数、使用空键或动态键，或者出现在 `fill-color` 之外的样式字段
- **THEN** 样式校验 SHALL 拒绝输入并指出表达式所在路径

## MODIFIED Requirements

### Requirement: Extended expressions preserve serialization and dependency behavior

允许用于 filter 的扩展表达式 SHALL 在主线程样式值、filter、worker filter 和属性投影中保持一致的可序列化求值与依赖分析行为。

#### Scenario: 在新增操作符中收集属性依赖

- **WHEN** 新增操作符的嵌套参数包含静态 `get` 或 `has`
- **THEN** 系统 SHALL 收集对应 property 名称供长期属性投影使用

#### Scenario: literal 数组不产生表达式依赖

- **WHEN** 字符串或数组操作接收 `["literal", [...]]` 数组常量
- **THEN** 系统 SHALL 将数组视为常量且 SHALL NOT 遍历其中形似表达式的内容

#### Scenario: id 不产生 property 依赖

- **WHEN** 样式值或 filter 使用 `["id"]`
- **THEN** 系统 SHALL NOT 为该表达式保留任何 feature property

#### Scenario: 新增表达式可前移到 worker

- **WHEN** filter 仅包含允许用于 filter 的可序列化操作符且通过统一校验
- **THEN** 系统 SHALL 将其视为 worker 支持的表达式并保持与主线程相同的求值结果
