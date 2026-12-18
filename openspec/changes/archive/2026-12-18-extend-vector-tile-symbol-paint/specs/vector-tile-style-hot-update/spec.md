# 矢量瓦片样式热更新规格变更

## ADDED Requirements

### Requirement: 图标和文字属性可原地热更新

`symbol` 图层中兼容的 `layout`、`paint` 及跨分区混合改动 SHALL 更新现有 Billboard 和 Label，保留对象身份和拾取绑定。系统 SHALL 复用已驻留的属性，且 SHALL NOT 为兼容更新增加 source 内容版本、PBF 请求、解码或建桶次数。

#### Scenario: 仅修改布局属性

- **WHEN** 调用方仅修改 `layout["icon-size"]`、`layout["text-offset"]` 或 `layout["text-size"]`，所需属性已驻留且图标和文字成员相同
- **THEN** 系统 SHALL 通过 setter 更新受影响的图元，保留当前 bucket、图元及拾取绑定

#### Scenario: 同一补丁更新布局和绘制

- **WHEN** 同一补丁调整 `layout["icon-size"]`、`layout["text-size"]`、`paint["text-color"]` 和 `paint["text-distance-display-condition"]`，且依赖已驻留
- **THEN** 系统 SHALL 在一次原地更新中应用全部变化，结果与使用完整新规则首次建桶一致

#### Scenario: 调整或清除图标和文字的距离属性

- **WHEN** 调用方修改或清除图标或文字的距离显隐、距离缩放、距离透明度或距离像素偏移缩放
- **THEN** 已提交的对象 SHALL 原地反映新配置，未受影响的对象保持原值，清除时恢复无距离限制或无距离修正

#### Scenario: 调整图标与文字表现

- **WHEN** 新旧规则使用相同的图标资源及点对象集合，且只更改锚点、偏移、尺寸、字体、图标旋转、对齐轴、文字描边宽度、绘制模式、背景或颜色透明度
- **THEN** 系统 SHALL 更新相关属性。由描边宽度推导绘制模式、由背景色推导背景开关时，两个结果 SHALL 与按新样式首次建桶一致

#### Scenario: 更新已有对象的文字内容

- **WHEN** 文字内容变化且可用驻留数据确认依赖完整，新旧规则下有文字的要素集合也相同
- **THEN** 系统 SHALL 更新现有 Label 的文字，复用其点对象和拾取绑定

#### Scenario: 新旧写法产生相同配置

- **WHEN** 调用方使用旧 `paint` 写法提交与当前 `layout` 相同的布局值，或将同一显隐状态改用另一种兼容写法提交
- **THEN** 系统 SHALL 返回 `NO_OP` 更新计划，保留对象、缓存和内容版本

#### Scenario: 离屏或异步构建期间连续更新

- **WHEN** 瓦片离屏、正在解码或建桶、尚未提交，或等待替换期间收到同一图层的多次样式更新
- **THEN** 对象在首次或再次可见之前 SHALL 应用最新版本，图标和文字配置相互独立，并保留图层显隐、分屏和已有的运行时颜色配置行为

### Requirement: 图标和文字更新只回退到目标 bucket

在没有结构变更的前提下，当新表达式缺少驻留属性、点对象成员发生变化或无法确认成员是否相同、图像资源或子区域变化时，系统 SHALL 只替换目标样式图层的 bucket，并保留 source 的内容版本及同源其他图层的对象。

#### Scenario: 新表达式缺少所需属性

- **WHEN** 新的距离、外观或内容表达式依赖当前瓦片未保留或无法静态解析的新增属性
- **THEN** 系统 SHALL 从正常 PBF cache/request 路径重新取得必要信息，更新目标 bucket，避免用缺失属性将有效表现错误重置为默认值

#### Scenario: 解码或建桶期间新增布局依赖

- **WHEN** 正在解码或建桶的瓦片收到 `layout["text-field"]` 补丁，新表达式依赖当前属性投影未保留的字段
- **THEN** 系统 SHALL 在写入图元前检查两个分区的变更依赖，为目标 bucket 补齐所需属性，并在首次提交前应用最新规则

#### Scenario: 文字数量相同但所属要素改变

- **WHEN** 修改 `layout["text-field"]` 后有文字的要素从甲变为乙，或驻留数据无法确认成员是否相同
- **THEN** 系统 SHALL 重建目标 bucket，按最新要素关系创建 Label 并绑定拾取信息

#### Scenario: 图标或文字出现或消失

- **WHEN** `icon-image` 或 `text-field` 的变化导致要素由无图标或文字变为有图标或文字，或反向变化
- **THEN** 系统 SHALL 在目标 bucket 中按新规则创建或移除相应点对象，且其他样式图层保持原状

#### Scenario: 同时替换图标和调整颜色

- **WHEN** 同一补丁改变 `layout["icon-image"]` 或 `layout["icon-image-sub-region"]`，同时修改 `paint["icon-color"]`
- **THEN** 系统 SHALL 选择一次目标 bucket 替换，在新图标首次显示时应用新颜色

#### Scenario: 替换图标资源时旧图标继续绘制

- **WHEN** 原图标正在绘制，而新图标图像或图像子区域尚未准备好
- **THEN** 原图标 SHALL 继续绘制和响应拾取，新图标保持隐藏。新资源可绘制后 SHALL 同步切换显示和拾取。替换过期、失败或取消时 SHALL 释放临时对象，保留仍需显示的原图标

## MODIFIED Requirements

### Requirement: setLayerStyle 分类样式差异

`VectorTileLayerManager.setLayerStyle()` SHALL 在合并前规范化补丁，按完整字段路径比较新旧规则。无差异时 SHALL 返回成功并保留内容版本、缓存、PBF 请求、解码和建桶计数。混合变更 SHALL 按 `REBUILD_SOURCE`、`REBUILD_BUCKET`、`IN_PLACE_APPEARANCE` 的优先级选择一次更新，应用完整的新规则。

#### Scenario: 重复设置相同颜色

- **WHEN** 调用方把目标 layer 的颜色设置为其当前规范化值
- **THEN** manager SHALL 保持现有 Primitive、内容代和所有请求计数不变

#### Scenario: 更新包含不支持原地修改的结构字段

- **WHEN** 更新改变 filter、source-layer、几何类型、线宽、高度或影响源几何选择的字段
- **THEN** 系统 SHALL 选择安全重建路径

#### Scenario: 同时更改 symbol 放置与表现

- **WHEN** 同一补丁将 `layout["symbol-placement"]` 从 `point` 改为 `polygon-center`，同时修改 `layout["icon-image"]` 和 `paint["text-color"]`
- **THEN** 系统 SHALL 执行一次 source 级结构重建，并在新几何首次提交时使用补丁中的图像和文字颜色

### Requirement: 支持图层显隐原地热更新

style layer 的顶层 `visibility` 和 symbol 的 `layout.visibility` SHALL 归一为一次布尔显隐变化，立即更新已构建 bucket 的可见状态，保持 source 内容版本。线面 bucket SHALL 使用 Primitive 级 `show`，circle/symbol SHALL 使用共享点条目成员关系或对象 `show`。图层显隐 SHALL NOT 额外创建逐 GeometryInstance 的 show attribute。

#### Scenario: 隐藏已经构建的图层

- **WHEN** 可见图层的顶层 `visibility` 更新为 `false`，或 symbol 的 `layout.visibility` 更新为 `"none"`
- **THEN** 当前已提交的图层内容 SHALL 在下一渲染帧停止绘制，已有 bucket 保留，无关图层保持可见

#### Scenario: 重新显示仍驻留的 bucket

- **WHEN** 隐藏图层的 bucket 仍驻留，顶层 `visibility` 更新为 `true` 或 symbol 的 `layout.visibility` 更新为 `"visible"`
- **THEN** 系统 SHALL 直接恢复可见性，复用现有对象，保持请求和建桶计数

#### Scenario: 显示从未构建或已驱逐的 bucket

- **WHEN** 图层切换到可见状态，当前活动瓦片缺少对应 bucket
- **THEN** 系统 SHALL 只调度目标图层必要的 bucket 构建，保留同源其他图层的 Primitive
