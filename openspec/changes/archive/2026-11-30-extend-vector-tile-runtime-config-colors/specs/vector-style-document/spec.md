# 矢量瓦片样式文档增量规格

## RENAMED Requirements

- FROM: `### Requirement: 填充色可以读取运行时样式配置`
- TO: `### Requirement: 图层颜色可以读取运行时样式配置`

## MODIFIED Requirements

### Requirement: 图层颜色可以读取运行时样式配置

下列 `paint` 字段 SHALL 支持 `["config", "key"]` 作为独立值或嵌套表达式：

- `fill` 的 `fill-color`、`fill-outline-color`
- `line` 的 `line-color`
- `circle` 的 `circle-color`、`circle-outline-color`
- `symbol` 的 `text-color`、`text-halo-color`、`text-background-color`

表达式 SHALL 从当前 manager 的运行时配置读取原类型值，缺失时返回 `null`。配置键 MUST 是非空字符串字面量。样式快照和序列化结果 SHALL 只包含取值表达式。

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

- **WHEN** `config` 缺少参数、包含多余参数、使用空键或动态键，或者出现在上述颜色字段以外的位置
- **THEN** 样式校验 SHALL 拒绝输入并指出表达式所在路径

#### Scenario: 多类图层在建桶时读取同一个配置

- **WHEN** 调用方在加载样式前设置主题色，面轮廓、线、圆点和文字颜色表达式均引用该键
- **THEN** 各图层的首次建桶 SHALL 使用该主题色以及各字段原有的回退规则

#### Scenario: 线颜色表达式遵循渲染后端选择

- **WHEN** 一个未启用 `useBufferPrimitive` 的线图层所在 source 使用 `renderBackend: "packed"`，且 `line-color` 使用 `config` 表达式
- **THEN** 系统 SHALL 沿用表达式线的实例后端回退规则
