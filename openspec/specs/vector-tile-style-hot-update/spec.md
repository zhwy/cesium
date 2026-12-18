## Purpose

定义矢量瓦片样式和运行时配置的热更新规则，明确颜色与显隐更新、瓦片及图元资源复用、目标 bucket 重建回退，以及新瓦片和缓存瓦片提交时的状态同步要求。

## Requirements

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

### Requirement: 支持颜色原地热更新

系统 SHALL 对当前已实现的 `line-color`、`fill-color`、`fill-outline-color`、`circle-color`、`circle-outline-color`、`text-color`、`text-halo-color` 和 `text-background-color` 执行细粒度热更新。instances line/fill SHALL 更新 Cesium per-instance color attribute，packed line SHALL 更新 material color uniform，circle/symbol SHALL 更新现有 Billboard、Label 或其图像资源。成功原地更新时系统 MUST 保持目标 VectorTile 和无关 style layer 的 Primitive 身份不变，并 SHALL NOT 推进整个 runtime source 的 content revision。

#### Scenario: 更新 instances line 常量颜色

- **WHEN** `setLayerStyle()` 只把 instances line 的 `line-color` 从一个常量颜色改为另一个兼容颜色
- **THEN** 系统 SHALL 更新现有 GeometryInstance color attributes，且不请求、解码或重建 source 瓦片

#### Scenario: 更新 fill 与 outline 颜色

- **WHEN** 更新只改变 `fill-color` 或 `fill-outline-color`
- **THEN** 系统 SHALL 只更新 bucket 中对应角色的 Primitive attributes，不得把 fill 颜色错误应用到 outline 或反之

#### Scenario: 更新 packed line 颜色

- **WHEN** packed line bucket 的常量 `line-color` 改变
- **THEN** 系统 SHALL 更新现有 material uniform 并保留 combined geometry

#### Scenario: 更新 circle 或 symbol 颜色

- **WHEN** circle 或当前支持的 symbol 文字颜色字段改变
- **THEN** 系统 SHALL 更新已经提交的共享点对象，并使尚未提交的缓存条目在下次提交前应用最新样式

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

### Requirement: 数据驱动颜色更新检查属性依赖

当颜色从常量或旧表达式更新为数据驱动表达式时，系统 MUST 在更新前检查新表达式的静态属性依赖。所有依赖都已驻留时 SHALL 按 feature 重新求值并原地更新；缺少依赖或存在无法静态解析的新增依赖时 SHALL 通过 PBF 路径重建目标 bucket，不得使用缺失属性产生错误颜色。

#### Scenario: 新表达式依赖已经驻留

- **WHEN** 新颜色表达式只引用当前 feature table 已驻留的字段
- **THEN** 系统 SHALL 对目标 bucket 的每个 feature 求值并原地更新颜色

#### Scenario: 新表达式依赖未驻留

- **WHEN** 新颜色表达式引用一个当前 feature table 未保存的字段
- **THEN** 系统 SHALL 从正常 PBF cache/request 路径重新解码并替换目标 bucket，且不重建同 source 的其他 bucket

### Requirement: 热更新保持渲染状态正确

系统 MUST 检查颜色变化是否跨越现有 Appearance 的不透明/透明渲染状态能力。无法通过当前 Appearance 正确表达的新 alpha 状态 SHALL 触发目标 bucket 重建。尚未 ready 的 Primitive 或尚未提交的离屏 bucket SHALL 记录待应用样式版本，并在首次可修改或提交前同步到最新版本。

#### Scenario: fill 从不透明变为透明

- **WHEN** 一个以不透明 render state 创建的 fill bucket 更新为带透明度的颜色
- **THEN** 系统 SHALL 重建目标 bucket 或创建兼容 render state，不得只修改 color attribute 后继续以错误 pass 绘制

#### Scenario: Primitive 尚未 ready 时更新颜色

- **WHEN** style 更新发生在 Cesium Primitive 完成异步构建之前
- **THEN** 系统 SHALL 保留最新样式版本，并在 Primitive ready 后、首次实际绘制前应用该版本

#### Scenario: 离屏缓存瓦片重新进入视野

- **WHEN** 一个未被立即遍历更新的离屏 bucket 以后重新进入 committed render set
- **THEN** 系统 SHALL 在提交前惰性应用该 layer 的最新颜色与显隐版本

### Requirement: 热更新具有独立诊断

系统 SHALL 分别记录无变化更新、成功原地更新、更新的 instance/点对象数量、bucket 重建回退和 source 全量重建次数。颜色或显隐原地更新 SHALL 不增加 PBF cache miss、真实下载字节、decode 或 primitive build 计数。

#### Scenario: 观测成功颜色热更新

- **WHEN** 一次兼容颜色更新完成
- **THEN** diagnostics SHALL 增加原地更新相关计数，且请求、解码和 bucket build 相关计数保持不变

### Requirement: 目标 bucket 重建回退

当样式更新无法原地执行时，系统 SHALL 通过重建目标 bucket 来回退。重建 SHALL 只解码和构建目标 source-layer/style rule，不重建整个 source。重建 SHALL 支持并发、优先级和取消，并在完成后原子替换现有 bucket。

#### Scenario: 只重建目标 bucket

- **WHEN** 某个 style layer 需要重建但其他 layer 不需要
- **THEN** 系统 SHALL 只重建目标 style layer 的 bucket，保持其他 layer 不变

#### Scenario: 并发重建合并

- **WHEN** 同一瓦片的多个 layer 同时需要重建
- **THEN** 系统 SHALL 合并并发请求，避免重复解码同一瓦片

#### Scenario: 重建完成后原子替换

- **WHEN** replacement bucket 构建完成
- **THEN** 系统 SHALL 原子交换 Primitive 和拾取上下文，确保无闪烁切换

### Requirement: 热更新性能优化

系统 SHALL 优化热更新路径，减少不必要的计算和内存分配。对于可原地更新的样式变化，系统 SHALL 尽可能复用现有资源。

#### Scenario: 最小化内存分配

- **WHEN** 执行颜色原地更新
- **THEN** 系统 SHALL 尽可能复用现有 attribute buffers，避免重新分配

#### Scenario: 避免不必要的同步

- **WHEN** 样式更新不涉及渲染状态变化
- **THEN** 系统 SHALL 跳过不必要的 GPU 同步操作

### Requirement: 热更新兼容性保证

热更新 SHALL 保持与现有 API 的完全兼容，现有代码 SHALL 不需要任何修改即可获得热更新带来的性能提升。

#### Scenario: 现有代码继续工作

- **WHEN** 用户使用现有的 setLayerStyle() API
- **THEN** 所有现有功能 SHALL 继续正常工作，同时获得热更新优化

#### Scenario: 渐进式性能提升

- **WHEN** 用户逐步更新样式
- **THEN** 系统 SHALL 自动应用热优化，无需用户额外配置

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

### Requirement: 分屏方向可按图层原地切换

`setLayerStyle()` 仅改变 `splitDirection` 时 SHALL 在下一次渲染前应用目标图层的新方向，复用已提交的点对象、图像、普通图元与外观、packed 线及材质、Buffer 集合、几何缓冲、着色程序和拾取登记。方向变化本身 MUST NOT 推进 source 内容代、触发请求、解码、建桶或创建缺失的样式桶。规范化后相同的方向 SHALL 按无变化处理。

#### Scenario: 圆点方向切换和复原

- **WHEN** 同一图层的方向依次从 `none` 切换到 `left`、`right` 并恢复 `none`
- **THEN** 每次更新后裁剪和拾取均跟随方向，圆点对象、圆点图像和其他图层保持不变

#### Scenario: 纯图标与图文混合

- **WHEN** 对纯图标图层和图标数多于文字数的混合图层分别修改方向
- **THEN** 两个图层的所有图标均更新，文字对象及其外观保持原状，已有有效拾取结果仍能解析到相同要素

#### Scenario: 重复设置方向

- **WHEN** 对省略方向的图层显式设置 `none`，或重复设置当前方向
- **THEN** 返回成功且不推进样式版本、不改写点对象、不重建资源

#### Scenario: 尚未构建的图层

- **WHEN** 仅修改某隐藏或不在构建缩放范围内的图层方向，该图层尚无可提交内容
- **THEN** 更新只保存方向，该图层在之后按原有规则首次构建并显示时使用最新方向

#### Scenario: 仅修改 Buffer 图层方向

- **WHEN** 已显示并应用要素状态的非贴地 Buffer 线或含轮廓的面依次从 `none` 切换到 `left`、`right` 再恢复 `none`
- **THEN** 下一帧显示与拾取同步切换，面和轮廓方向相同，已有高亮不变，其他图层不受影响，无逐要素材质写入、几何上传或因方向变化产生的程序重编译

#### Scenario: 普通线面与 packed 线连续切换

- **WHEN** 仅对一个已提交的非贴地普通或 packed 图层依次切换 left、right、none
- **THEN** 下一帧所有批次和已有轮廓一致更新，保留原有高亮及拾取身份，packed 保持不可拾取，无逐实例颜色写入、几何上传或着色程序重编译

### Requirement: 分屏方向与其他样式变化共同生效

系统 SHALL 在新建、缓存恢复和替换内容首次显示前同步最新方向。方向与其他字段同时变化时 MUST 保留其他字段的依赖检查、原地更新能力及必要的重建规则。

#### Scenario: 离屏或异步期间连续变更

- **WHEN** 瓦片离屏、加载中或等待替换期间，方向从 `left` 改为 `right`，随后又修改颜色
- **THEN** 对应的点、非贴地普通和 Buffer 线面及轮廓、packed 线再次或首次可见时已同时应用最新方向和颜色，不出现使用旧方向的首帧

#### Scenario: 与兼容更新合并

- **WHEN** 同一补丁同时修改圆点方向和兼容颜色，或修改混合图层的图标方向和文字颜色
- **THEN** 两项变化均原地生效，方向不引发额外图像生成或文字修改，后续显隐切换仍保留方向

#### Scenario: 与结构更新合并

- **WHEN** 同一补丁同时修改方向和过滤条件
- **THEN** 过滤变化沿用既有的重建流程，新建内容首次提交即使用最新方向

#### Scenario: 分帧填充或替换期间连续修改方向

- **WHEN** Buffer 面及其轮廓正在分帧填充或等待替换时，方向变更后又更新颜色或显隐
- **THEN** 旧覆盖按原有生命周期保留，新集合完整就绪后首次可见即采用最新方向、颜色和显隐，无部分集合提前显示

#### Scenario: 方向与颜色同时变化

- **WHEN** 同一补丁修改 Buffer 图层方向与填充、轮廓或线颜色
- **THEN** 对驻留属性足够的兼容颜色原地更新，缺少依赖时仍执行原有回退，替换后的首帧使用最新方向

#### Scenario: 普通线面或 packed 线颜色与方向连续变化

- **WHEN** 普通图元尚未就绪时更新颜色再切换方向，或对 packed 线同时修改方向和兼容的材质颜色
- **THEN** 首次可见时方向和颜色均为最新值，普通图元的待处理颜色更新不会丢失，packed 线保留材质和几何身份，非目标图层不受影响

#### Scenario: 切换后端

- **WHEN** 同一图层改变方向并切换是否使用 Buffer
- **THEN** 后端选择按原有结构更新执行，新内容首次显示即使用最新方向，实际贴地的线面保持全屏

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
