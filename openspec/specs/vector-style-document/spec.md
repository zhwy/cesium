## Purpose

定义矢量瓦片样式文档的图层配置、样式表达式和属性依赖规则，约束配置校验、表达式序列化，以及主线程与 Worker 对受支持表达式的求值行为。

## Requirements

### Requirement: Symbol layers support Cesium label presentation options

`symbol` 样式图层 SHALL 在现有 `text-field`、`text-size`、`text-color` 和文字描边字段之外，支持面向 Cesium 的文字表现配置。

#### Scenario: 使用配置字体渲染文字

- **WHEN** 一个匹配的点要素通过包含 `layout["text-field"]` 和 `layout["text-font"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 创建使用该 CSS 字体字符串的 Cesium label

#### Scenario: 按字号和字体族生成字体

- **WHEN** 规则同时设置 `layout["text-size"]` 和 `layout["text-font-family"]`
- **THEN** 系统 SHALL 优先使用显式 `layout["text-font"]`，省略时由字号和字体族生成 CSS 字体，默认使用 `16px sans-serif`

#### Scenario: 渲染文字背景

- **WHEN** 一个匹配的点要素通过包含 `paint["text-background-color"]` 的 `symbol` 图层进行渲染，且没有显式关闭背景
- **THEN** 系统 SHALL 创建开启背景渲染并使用该背景颜色的 Cesium label

#### Scenario: 渲染文字背景内边距

- **WHEN** 一个匹配的点要素通过包含 `layout["text-background-padding"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将配置的横向和纵向内边距应用到 Cesium label 背景上

### Requirement: Symbol layers support text anchor and offset

`symbol` 样式图层 SHALL 支持点文字的锚点和像素偏移配置。

#### Scenario: 使用文字锚点渲染 label

- **WHEN** 一个匹配的点要素通过包含 `layout["text-anchor"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该锚点映射为 Cesium label 的水平和垂直 origin

#### Scenario: 使用文字偏移渲染 label

- **WHEN** 一个匹配的点要素通过包含 `layout["text-offset"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该偏移作为 Cesium label 的像素偏移应用

#### Scenario: 未配置文字锚点时使用稳定默认值

- **WHEN** 一个匹配的点要素通过未包含 `layout["text-anchor"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用与当前 symbol 渲染兼容的稳定默认 label origin

### Requirement: Symbol layers support icon anchor, offset, width, and height

`symbol` 样式图层 SHALL 支持点图标的位置和尺寸配置。

#### Scenario: 使用图标锚点渲染 icon

- **WHEN** 一个匹配的点要素通过包含 `layout["icon-image"]` 和 `layout["icon-anchor"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该锚点映射为 Cesium billboard 的水平和垂直 origin

#### Scenario: 使用图标偏移渲染 icon

- **WHEN** 一个匹配的点要素通过包含 `layout["icon-offset"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该偏移作为 Cesium billboard 的像素偏移应用

#### Scenario: 使用图标宽度和高度

- **WHEN** 一个匹配的点要素通过包含 `layout["icon-width"]`、`layout["icon-height"]` 或 `layout["icon-size"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将宽高配置应用到 Billboard 的宽高，将 `icon-size` 应用到其统一缩放倍率

### Requirement: Symbol layers support text rotation and alignment

`symbol` 样式图层 SHALL 支持文字旋转和对齐配置。

#### Scenario: 使用文字旋转角度

- **WHEN** 一个匹配的点要素通过包含 `layout["text-rotation"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该旋转角度作为 Cesium label 的旋转角度应用

#### Scenario: 使用文字对齐方式

- **WHEN** 一个匹配的点要素通过包含 `layout["text-justify"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该对齐方式映射为 Cesium label 的水平对齐

#### Scenario: 使用文字方向

- **WHEN** 一个匹配的点要素通过包含 `layout["text-writing-mode"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将该方向映射为 Cesium label 的垂直对齐

### Requirement: Symbol layers support text halo and fade

`symbol` 样式图层 SHALL 支持文字描边和淡入淡出效果。

#### Scenario: 使用文字描边颜色

- **WHEN** 一个匹配的点要素通过包含 `paint["text-halo-color"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 创建使用该描边颜色的 Cesium label

#### Scenario: 使用文字描边宽度

- **WHEN** 一个匹配的点要素通过包含 `paint["text-halo-width"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用该描边宽度创建 Cesium label

#### Scenario: 使用文字描边模糊

- **WHEN** 一个匹配的点要素通过包含 `paint["text-halo-blur"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用该模糊值创建 Cesium label

#### Scenario: 使用文字淡入淡出

- **WHEN** 一个匹配的点要素通过包含 `paint["text-opacity"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用该透明度创建 Cesium label

### Requirement: Symbol layers support icon rotation and opacity

`symbol` 样式图层 SHALL 支持图标旋转和透明度配置。

#### Scenario: 使用顺时针角度

- **WHEN** `layout["icon-rotate"]` 的常量或表达式求值为 `90`
- **THEN** 系统 SHALL 按 `-degrees × π / 180` 转换，将 `-π / 2` 写入 Billboard 的 `rotation`

#### Scenario: 使用图标旋转角度

- **WHEN** 原样式使用 `paint["icon-rotation"]` 或 `layout["icon-rotation"]` 设置弧度或返回弧度的表达式
- **THEN** 系统 SHALL 仅导出 `layout["icon-rotation"]`，将求值结果直接用作 Billboard 的旋转弧度

#### Scenario: 切换或清除旋转字段

- **WHEN** 同一次输入同时提供 `icon-rotate` 和 `icon-rotation`，或后续补丁单独提供任一键
- **THEN** 同一次输入 SHALL 优先使用 `icon-rotate`。后续补丁 SHALL 用提交的键替换上一种写法，清除时恢复零旋转

#### Scenario: 使用图标透明度

- **WHEN** 一个匹配的点要素通过包含 `paint["icon-opacity"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 将 `[0, 1]` 范围的透明度乘到图标颜色的 alpha 上，未设置时使用 `1`

#### Scenario: 使用图标淡入淡出

- **WHEN** 一个匹配的点要素通过包含 `paint["icon-halo-color"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 创建使用该描边颜色的 Cesium billboard

### Requirement: Symbol layers support text-field expressions

`symbol` 样式图层 SHALL 支持基于表达式的文字字段配置。

#### Scenario: 使用简单文字表达式

- **WHEN** 一个匹配的点要素通过包含 `layout["text-field"]` 表达式的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 解析表达式并应用相应的文字内容

#### Scenario: 使用文字颜色表达式

- **WHEN** 一个匹配的点要素通过包含 `paint["text-color"]` 表达式的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 解析表达式并应用相应的文字颜色

#### Scenario: 使用文字大小表达式

- **WHEN** 一个匹配的点要素通过包含 `layout["text-size"]` 表达式的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 解析表达式并应用相应的文字大小

### Requirement: Symbol layers support icon-field expressions

`symbol` 样式图层 SHALL 支持基于表达式的图标字段配置。

#### Scenario: 使用图标表达式

- **WHEN** 一个匹配的点要素通过包含 `layout["icon-image"]` 表达式的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 解析表达式并应用相应的图标

#### Scenario: 使用图标大小表达式

- **WHEN** 一个匹配的点要素通过包含 `layout["icon-size"]` 表达式的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 解析表达式并应用相应的图标大小

#### Scenario: 使用图标颜色表达式

- **WHEN** 一个匹配的点要素通过包含 `paint["icon-color"]` 表达式的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 解析表达式，将结果作为该图标的纹理乘色

### Requirement: Symbol layers support visibility based on zoom

`symbol` 样式图层 SHALL 支持基于缩放级别的可见性控制。

#### Scenario: 使用缩放级别可见性

- **WHEN** 一个匹配的点要素通过包含 `minzoom` 和 `maxzoom` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 根据当前缩放级别决定是否渲染该要素

#### Scenario: 使用缩放级别过渡

- **WHEN** 一个匹配的点要素通过包含 `transition` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 在缩放级别变化时平滑过渡

### Requirement: Symbol layers support symbol placement strategies

`symbol` 样式图层 SHALL 支持多种符号放置策略。

#### Scenario: 使用点放置

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-placement"]` 为 "point" 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 在点位置放置符号

#### Scenario: 使用线放置

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-placement"]` 为 "line" 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 在线位置放置符号

#### Scenario: 使用自动放置

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-placement"]` 为 "auto" 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 自动选择最佳放置位置

### Requirement: Symbol layers support symbol avoid edges

`symbol` 样式图层 SHALL 支持避免边缘放置的策略。

#### Scenario: 使用避免边缘

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-avoid-edges"]` 为 true 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 避免在地图边缘放置符号

#### Scenario: 不使用避免边缘

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-avoid-edges"]` 为 false 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 允许在地图边缘放置符号

### Requirement: Symbol layers support symbol sort key

`symbol` 样式图层 SHALL 支持符号排序键配置。

#### Scenario: 使用排序键

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-sort-key"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用该键对符号进行排序

#### Scenario: 不使用排序键

- **WHEN** 一个匹配的点要素通过未包含 `layout["symbol-sort-key"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用默认排序方式

### Requirement: Symbol layers support symbol z-order

`symbol` 样式图层 SHALL 支持符号 z-order 配置。

#### Scenario: 使用 z-order

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-z-order"]` 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 使用该 z-order 控制符号的渲染顺序

#### Scenario: 使用自动 z-order

- **WHEN** 一个匹配的点要素通过包含 `layout["symbol-z-order"]` 为 "auto" 的 `symbol` 图层进行渲染
- **THEN** 系统 SHALL 自动计算 z-order

### Requirement: Style document layers are removable by layer id

The vector tile manager SHALL remove a single style document layer by matching the layer id against provider style rules instead of removing the source-backed runtime layer unconditionally.

#### Scenario: Remove one layer from a multi-layer source

- **WHEN** a style document contains two or more layers that reference the same source and `removeLayer(layerId)` is called with one of those layer ids
- **THEN** the manager SHALL remove only the matching style rule from that source provider and keep the provider and runtime vector tile layer active for the remaining style rules

#### Scenario: Remove the final layer from a source

- **WHEN** `removeLayer(layerId)` removes the last style rule owned by a source provider
- **THEN** the manager SHALL remove that provider's runtime vector tile layer from the collection and delete the source provider entry

#### Scenario: Remove an unknown layer

- **WHEN** `removeLayer(layerId)` is called with an id that does not match any provider style rule
- **THEN** the manager SHALL return `false` and leave all providers, style rules, and runtime layers unchanged

### Requirement: Style state is sourced from normalized style documents

The vector tile style system SHALL use normalized style documents as the source of style layer state and SHALL NOT require legacy `styles` option conversion for manager-managed style layers.

#### Scenario: Apply a style document

- **WHEN** `setStyle(styleDocument)` is called with valid sources and layers
- **THEN** the manager SHALL create source providers with style rules derived from the normalized style document layers

#### Scenario: Read a style document after layer removal

- **WHEN** a style layer has been removed from a provider and `getStyle()` is called
- **THEN** the returned style document SHALL include the provider's source and only its remaining style rules

### Requirement: Style expressions support logical negation and membership

矢量瓦片样式系统 SHALL 支持 `!` 和 `in`，并允许它们用于可序列化样式值和 filter 表达式。

#### Scenario: 对布尔表达式取反

- **WHEN** 样式表达式为 `["!", ["has", "name"]]` 且当前 feature 不包含 `name`
- **THEN** 系统 SHALL 将表达式求值为 `true`

#### Scenario: 逻辑取反收到非布尔值

- **WHEN** `!` 的动态输入不是 boolean
- **THEN** 系统 SHALL 返回 `undefined` 并由现有样式 fallback 或 filter 结果处理该值

#### Scenario: 判断数组成员

- **WHEN** 表达式使用 `in` 在 feature property 返回的数组中查找 string、number 或 boolean 值
- **THEN** 系统 SHALL 使用严格成员匹配返回 boolean 结果

#### Scenario: 判断字符串子串

- **WHEN** 表达式使用 `in` 在字符串容器中查找字符串
- **THEN** 系统 SHALL 返回该字符串是否包含查询子串

#### Scenario: 成员判断收到错误动态类型

- **WHEN** `in` 的容器既不是字符串也不是数组，或字符串容器的查询值不是字符串
- **THEN** 系统 SHALL 返回 `undefined` 并由现有样式 fallback 或 filter 结果处理该值

### Requirement: Style expressions support string and array lookup

矢量瓦片样式系统 SHALL 支持 `index-of`、`slice`、`length` 和 `at`，并保持字符串与数组输入的结果语义明确。

#### Scenario: 查找字符串或数组中的位置

- **WHEN** `index-of` 在字符串或数组中找到查询值
- **THEN** 系统 SHALL 返回从可选起始索引开始的首个匹配位置

#### Scenario: 合法输入中未找到查询值

- **WHEN** `index-of` 的输入类型合法但没有匹配值
- **THEN** 系统 SHALL 返回 `-1`

#### Scenario: 截取字符串或数组

- **WHEN** `slice` 接收字符串或数组以及合法的起始索引和可选结束索引
- **THEN** 系统 SHALL 返回左闭右开的截取结果并支持 JavaScript 负索引语义

#### Scenario: 读取字符串或数组长度

- **WHEN** `length` 接收字符串或数组
- **THEN** 系统 SHALL 返回其元素或字符数量

#### Scenario: 按索引读取数组元素

- **WHEN** `at` 接收数组和范围内的非负整数索引
- **THEN** 系统 SHALL 返回对应数组元素

#### Scenario: 查找操作收到错误动态类型或索引

- **WHEN** 查找操作收到不支持的容器类型、非整数索引或 `at` 越界索引
- **THEN** 系统 SHALL 返回 `undefined` 而不是中断 feature 或瓦片处理

### Requirement: Style expressions support string construction and case conversion

矢量瓦片样式系统 SHALL 支持 `concat`、`to-string`、`upcase` 和 `downcase` 构造动态字符串。

#### Scenario: 拼接不同类型的表达式结果

- **WHEN** `concat` 接收一个或多个 string、number、boolean、null、数组或普通对象结果
- **THEN** 系统 SHALL 按 `to-string` 语义转换每项并按顺序拼接为字符串

#### Scenario: 转换基础值为字符串

- **WHEN** `to-string` 接收 string、number、boolean、null 或 `undefined`
- **THEN** 系统 SHALL 分别返回原字符串、稳定数字/布尔字符串或空字符串

#### Scenario: 转换可序列化复合值为字符串

- **WHEN** `to-string` 接收数组或普通对象
- **THEN** 系统 SHALL 返回该值的 JSON 字符串表示

#### Scenario: 转换字符串大小写

- **WHEN** `upcase` 或 `downcase` 接收字符串
- **THEN** 系统 SHALL 使用 locale-insensitive Unicode 大小写转换返回结果

#### Scenario: 大小写操作收到非字符串

- **WHEN** `upcase` 或 `downcase` 的动态输入不是字符串
- **THEN** 系统 SHALL 返回 `undefined` 并触发现有样式 fallback 或 filter 处理

### Requirement: Style expressions support missing-value fallback and feature id

矢量瓦片样式系统 SHALL 支持 `coalesce` 和 `id`，以组合缺失属性并访问 feature 身份。

#### Scenario: 选择首个存在的候选值

- **WHEN** `coalesce` 的候选值依次包含 `null`、`undefined` 和有效值
- **THEN** 系统 SHALL 返回首个既非 `null` 也非 `undefined` 的值

#### Scenario: 所有候选值均缺失

- **WHEN** `coalesce` 的所有候选值都是 `null` 或 `undefined`
- **THEN** 系统 SHALL 返回 `undefined` 并允许外层样式值使用既有 fallback

#### Scenario: 读取 feature id

- **WHEN** 表达式为 `["id"]` 且求值上下文包含 string 或 number feature id
- **THEN** 系统 SHALL 返回保持原类型的 feature id

#### Scenario: feature id 缺失

- **WHEN** 表达式为 `["id"]` 且求值上下文没有 feature id
- **THEN** 系统 SHALL 返回 `undefined`

### Requirement: Style expression grammar is strictly validated

矢量瓦片样式系统 MUST 在样式规范化和 worker 支持判断中使用同一套操作符与参数结构校验，并拒绝无法按已实现语义求值的表达式形状。

#### Scenario: 校验固定参数操作符

- **WHEN** 新增或既有固定参数操作符缺少参数或包含多余参数
- **THEN** 系统 MUST 抛出包含表达式路径和操作符名称的校验错误

#### Scenario: 校验可变参数操作符

- **WHEN** `all`、`any`、`concat` 或 `coalesce` 少于各自要求的最小操作数数量
- **THEN** 系统 MUST 在求值前拒绝该表达式

#### Scenario: 校验条件和匹配结构

- **WHEN** `case`、`match` 或 `interpolate` 缺少成对参数、最终 fallback 或要求数量的 stop/output 对
- **THEN** 系统 MUST 在求值前拒绝该表达式

#### Scenario: 禁止独立 linear 表达式

- **WHEN** `linear` 出现在 `interpolate` 第二项 `['linear']` 之外
- **THEN** 系统 MUST 将其视为不受支持的顶层表达式操作符

#### Scenario: 校验 literal 结构

- **WHEN** `literal` 未恰好包含一个可序列化常量
- **THEN** 系统 MUST 拒绝该表达式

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

### Requirement: 样式图层支持 useBufferPrimitive 开关

系统 SHALL 在 `layers[]` 每条样式图层的顶层接受可选 boolean 字段 `useBufferPrimitive`，省略时默认 `false`。该字段 SHALL 与 `paint`、`terrain` 同级，不属于 source 配置。显式非 boolean 值 MUST 被拒绝并提供包含图层 id 的配置错误。样式规范化、运行时 rule、`toJSON()`、`getStyle()` 及合并/替换更新 MUST 保留该值。

#### Scenario: 配置字段完整往返

- **WHEN** 一个 fill 图层设置 `useBufferPrimitive: true` 并经过规范化和运行时样式序列化
- **THEN** 该图层输出仍包含 `useBufferPrimitive: true`，其他图层值保持独立

#### Scenario: 省略开关保持兼容

- **WHEN** 现有图层未配置 useBufferPrimitive
- **THEN** 规范化结果为 false，继续使用原有 bucket

#### Scenario: 非法类型

- **WHEN** 任意图层显式配置字符串、数字、null、数组或对象作为 useBufferPrimitive
- **THEN** 系统拒绝该文档并指明对应图层字段，不按真值隐式启用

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

### Requirement: 样式图层可独立声明分屏方向

系统 SHALL 在 `layers[]` 的每个图层顶层接受可选的 `splitDirection` 字段，与 `visibility`、`useBufferPrimitive` 同级。仅允许小写字符串 `none`、`left`、`right`，省略时规范化为 `none`。该字段不支持表达式。非法值 MUST 在应用样式前被拒绝，错误应包含图层 id 和字段名。

#### Scenario: 旧样式兼容

- **WHEN** 加载省略 `splitDirection` 的已有样式
- **THEN** 每个图层的分屏方向均为 `none`，画面及拾取保持原状，不改变场景比例

#### Scenario: 非法方向被拒绝

- **WHEN** 设置 `"LEFT"`、`"both"`、空字符串、数字、布尔值、null、对象、数组或样式表达式作为方向
- **THEN** 样式校验失败并指出对应图层 id 和 `splitDirection`，已有样式及场景比例保持不变

### Requirement: 样式往返保留方向并独立于分隔线位置

规范化、运行时规则、`toJSON()`、`getStyle()` 及样式更新 SHALL 保留每个图层的方向字符串，包括当前没有可分屏内容的图层。分隔线位置属于场景状态，MUST NOT 随图层方向导出或由样式修改。该字段属于 LoadVectorTile 扩展。

#### Scenario: 同源图层独立往返

- **WHEN** 同源的圆点、图标、纯文字、线和面配置不同合法方向，导出样式后重新加载
- **THEN** 各图层分别保留自己的字符串方向，圆点、图标、实际非贴地的普通和 Buffer 线面及轮廓、packed 线按各自方向受裁剪，其他内容不受分屏影响，导出的图层中没有场景比例或引擎数值枚举

#### Scenario: 合并与替换更新

- **WHEN** 为方向为 `left` 的图层合并不包含方向的颜色补丁，再用省略方向的完整图层定义替换
- **THEN** 合并后方向仍为 `left`，替换后恢复为 `none`，其他图层方向及场景比例不变

#### Scenario: 旧样式已有显式方向

- **WHEN** 加载此前保存过 `left` 或 `right` 的非贴地普通或 Buffer 线面图层、packed 线图层，随后把方向改为 `none`
- **THEN** 首次显示执行已保存方向的裁剪，改为 `none` 后恢复两侧显示，期间场景比例保持不变

### Requirement: symbol 布局字段支持规范导出和兼容输入

`symbol` 图层 SHALL 在 `layout` 中保存 `symbol-placement`、`icon-image`、`icon-image-sub-region`、`icon-size`、`icon-width`、`icon-height`、`icon-size-in-meters`、`icon-anchor`、`icon-offset`、`icon-rotate` 或兼容字段 `icon-rotation`、`icon-aligned-axis`、`text-field`、`text-font`、`text-font-family`、`text-size`、`text-anchor`、`text-offset`、`text-scale` 和 `text-background-padding`。公开样式 SHALL 在 `layout.visibility` 表示图层显隐。

#### Scenario: 加载或替换后读取规范样式

- **WHEN** 整份样式或整条替换规则在 `paint` 中使用原有图标或文字布局字段，并设置 `layout["symbol-placement"]`
- **THEN** `getStyle()` 和 `getLayerStyle()` SHALL 仅在 `layout` 中返回对应布局字段，保留绘制字段及表达式。导出后再次加载 SHALL 得到相同结果，默认使用 `point`，显式指定 `polygon-center` 时使用面片段中心

#### Scenario: 跨次提交以最新补丁为准

- **WHEN** 当前 `layout["text-size"]` 为 `16`，先提交 `paint["text-size"]: 20`，再提交 `layout["text-size"]: 24`
- **THEN** 系统 SHALL 在合并前按当前图层类型转换补丁中实际提供的字段，依次读回 `layout["text-size"]` 为 `20` 和 `24`，并保留其他已有字段

#### Scenario: 同一输入提供同名字段

- **WHEN** 同一份文档、替换规则或补丁同时在两个分区提供同名的兼容布局字段
- **THEN** 系统 SHALL 按键是否存在选择 `paint` 中的值，包括 `0`、`false` 和用于清除的 `null`，仅在 `layout` 中保留选定值

### Requirement: symbol 绘制字段保留在 paint

`paint` SHALL 保存 `icon-color`、`icon-opacity`、`text-color`、`text-halo-color`、`text-halo-width`、`text-background-color`、`text-show-background`、`text-style`、`text-opacity` 以及图标和文字各自的距离控制与相机坐标偏移。

#### Scenario: 导出包含布局和绘制字段的文字样式

- **WHEN** 规则同时设置文字背景内边距、背景颜色和显示距离
- **THEN** 公开样式 SHALL 在 `layout` 中保留 `text-background-padding`，在 `paint` 中保留 `text-background-color` 和 `text-distance-display-condition`

### Requirement: symbol 图层显隐支持兼容输入和统一导出

系统 SHALL 接受顶层 `visibility` 和 `layout.visibility` 的布尔值、`"visible"` 和 `"none"`，默认可见。运行时 SHALL 使用单一布尔状态，公开样式 SHALL 只导出字符串形式的 `layout.visibility`。

#### Scenario: 同一输入包含两种显隐写法

- **WHEN** 同一次输入包含顶层 `visibility: false` 和 `layout.visibility: "visible"`
- **THEN** 系统 SHALL 采用顶层值，两个公开读取接口均返回 `layout.visibility: "none"`

#### Scenario: 单独提交布局显隐补丁

- **WHEN** 已有图层使用顶层 `visibility: false`，随后提交仅含 `layout.visibility: "visible"` 的补丁
- **THEN** 系统 SHALL 将运行时显隐更新为 `true`，图标和文字仍各自受缩放级别和距离条件约束

### Requirement: 图标和文字支持相机距离控制

`symbol` 图层 SHALL 在 `paint` 中分别支持带 `icon-` 和 `text-` 前缀的 `distance-display-condition`、`scale-by-distance`、`translucency-by-distance`、`pixel-offset-scale-by-distance` 和 `eye-offset`。距离值以米为单位。距离显隐使用 `[near, far]`，距离插值使用 `[near, nearValue, far, farValue]`，相机坐标偏移使用 `[x, y, z]`。

#### Scenario: 独立控制图标和文字的显示距离

- **WHEN** 同一规则提供 `icon-distance-display-condition: [0, 80000]` 和 `text-distance-display-condition: [0, 15000]`
- **THEN** 图标和文字 SHALL 各自在自己的相机距离区间内显示，包含区间端点，并共同遵守该图层的显隐配置和缩放级别范围

#### Scenario: 计算随距离变化的表现

- **WHEN** 样式配置距离缩放、距离透明度或距离像素偏移缩放
- **THEN** 相应图元 SHALL 使用 Cesium 的近远距离插值，区间外取对应端点值。缩放和像素偏移缩放 SHALL 分别作用于已设置的基础缩放和像素偏移

#### Scenario: 配置相机坐标偏移

- **WHEN** 样式给图标或文字设置 `eye-offset`
- **THEN** 对应图元 SHALL 使用该三维相机坐标偏移，保留原有像素偏移和地形高度配置

#### Scenario: 清除与校验距离参数

- **WHEN** 调用方用 `null` 清除已有的距离控制或相机坐标偏移
- **THEN** 对应图元 SHALL 恢复未配置该字段时的表现

#### Scenario: 拒绝无效距离常量

- **WHEN** 某个新增距离字段的数组长度不符、存在非有限数值、距离未满足 `0 <= near < far`、缩放倍率为负，或透明度端点超出 `[0, 1]`
- **THEN** 样式校验 SHALL 报告包含图层 ID 和字段名的错误，并保持已生效的样式

### Requirement: 图标支持 Cesium 尺寸与图像表现配置

`symbol` 图层 SHALL 从 `layout` 读取 `icon-aligned-axis`、`icon-size-in-meters` 和 `icon-image-sub-region`。对齐轴使用世界坐标 `[x, y, z]`。图像子区域使用自图片左下角起算的像素矩形 `[x, y, width, height]`。

#### Scenario: 用米制尺寸绘制图标

- **WHEN** 样式设置 `icon-size-in-meters: true`
- **THEN** 图标的 `icon-width` 和 `icon-height` SHALL 以米解释。省略此开关时宽高仍以像素解释

#### Scenario: 裁取已配置图像的一部分

- **WHEN** 样式设置合法的图标图像子区域
- **THEN** 对应 Billboard SHALL 绘制指定区域，未配置或清除该字段时 SHALL 使用整张图像

### Requirement: 文字支持独立缩放与绘制模式

`symbol` 图层 SHALL 从 `layout` 读取 `text-scale`，从 `paint` 读取 `text-style`、`text-show-background` 和 `text-opacity`。绘制模式接受 `fill`、`outline` 和 `fill-and-outline`。显式模式与背景开关优先于原有的描边宽度和背景色推导。

#### Scenario: 在字体设置之外缩放整条标注

- **WHEN** 文字同时设置基础字体和 `text-scale`
- **THEN** Label SHALL 在该字体的基础上按指定倍率缩放。省略倍率时使用 `1`

#### Scenario: 显式控制文字背景

- **WHEN** 样式显式关闭文字背景但仍保留背景色，或显式开启背景却没有设置颜色
- **THEN** 系统 SHALL 分别隐藏背景或使用 Cesium Label 的默认背景色。省略开关时沿用由背景颜色推导是否开启背景的行为

#### Scenario: 将透明度应用于整条标注

- **WHEN** `text-opacity` 取 `[0, 1]` 范围内的值
- **THEN** Label 的填充色、描边色和背景色的原始 alpha SHALL 分别乘以该值，未设置时使用 `1`

### Requirement: 新增 symbol 表现字段支持样式表达式

两个分区中新增的图标和文字表现字段 SHALL 接受现有样式表达式及可序列化的常量。新增字段的无效常量 MUST 在样式生效前拒绝。表达式的结果无效、缺失或为 `null` 时 SHALL 对当前要素按字段未配置处理。

#### Scenario: 数据驱动距离和颜色

- **WHEN** `icon-distance-display-condition` 或 `icon-color` 通过现有表达式按要素属性求值
- **THEN** 对应图标 SHALL 使用该要素的有效值，结果缺失时按字段默认行为渲染

#### Scenario: 布局与绘制表达式共同使用要素属性

- **WHEN** `layout["text-field"]` 和 `paint["text-opacity"]` 分别引用要素的名称与透明度
- **THEN** 系统 SHALL 收集两个字段的属性依赖，在首次建桶和热更新时使用同一求值与回退规则，并沿用既有的 `config` 和 `feature-state` 使用范围

#### Scenario: 新字段的非法常量

- **WHEN** 调用方在新增字段提供非法枚举、错误元组长度、非法颜色或不满足该字段范围的常量
- **THEN** 系统 SHALL 报告图层 ID 和字段路径，正在使用的样式 SHALL 保持原状
