# 矢量瓦片样式文档规格变更

## ADDED Requirements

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

## MODIFIED Requirements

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
