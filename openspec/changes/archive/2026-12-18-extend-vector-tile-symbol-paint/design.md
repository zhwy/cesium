# Symbol 字段归属与热更新策略

## Context

当前实现将 12 个图标和文字字段从 `layout` 转入 `paint`，使这些字段可以复用热更新路径。调用方即使用 `layout` 修改字号，`getStyle()` 读回的也是 `paint["text-size"]`。差异分类、异步瓦片的依赖检查和点对象更新都依赖 `paint.*` 路径。

本次修订将字段位置和更新策略分开。样式文档按内容、布局和绘制语义组织字段。运行时根据字段影响的几何、资源、对象组成和驻留属性决定是否重建。下文描述修订后的目标行为。

## Goals / Non-Goals

- 在 `symbol` 图层中按 [Mapbox Symbol 的字段归属](https://docs.mapbox.com/style-spec/reference/layers/#symbol) 组织共有字段。Cesium 扩展字段按相同原则归类。保留现有 CSS 字体、像素偏移、`polygon-center` 和距离控制的取值语义。
- 首次构建、热更新和缓存瓦片重新提交使用相同的字段映射与求值规则。兼容的 `layout` 和 `paint` 改动可以在一次补丁中原地生效。
- 原地更新保持点对象和拾取绑定。需要替换图像时，保留旧图像直到新资源可绘制。
- 继续使用现有 Cesium API 和 source、bucket 生命周期。这次实现范围限于 vector tile 的 symbol，普通图标描边、文字旋转、文字对齐及描边模糊等现有规格中的独立事项留在原范围。

## Decisions

### 1. 按字段声明位置与更新策略

扩展 `VectorTileSymbolPaint.js` 中已有的字段映射，记录每个字段的规范路径、对应的 Cesium 属性和默认更新策略。规范化、差异分类、依赖检查和图元求值共用这份映射。只有明确登记且满足运行时条件的字段可以原地更新。

#### `layout` 管理内容、放置、尺寸与位置

| 字段 | 作用与取值 | 默认更新策略 |
| --- | --- | --- |
| `visibility` | `visible` / `none`，映射到图层布尔显隐和图元 `show` | 已建桶时原地切换，首次显示缺少对象时补建目标 bucket |
| `symbol-placement` | 默认 `point`，`polygon-center` 从面片段计算中心点 | 改变源几何选择，重建 source |
| `icon-image` | Billboard 图像资源 | 替换目标 bucket |
| `icon-image-sub-region` | `imageSubRegion`，左下角起算的像素矩形 `[x, y, width, height]`，坐标非负、宽高为正，默认整图 | 替换目标 bucket |
| `icon-size`、`icon-width`、`icon-height` | `scale` 默认 `1`，宽高默认使用图像尺寸 | 原地更新 |
| `icon-size-in-meters` | `sizeInMeters` 默认 `false`，开启时宽高以米为单位 | 原地更新 |
| `icon-anchor`、`text-anchor` | 各自的 `horizontalOrigin` 和 `verticalOrigin`，默认居中 | 原地更新 |
| `icon-offset`、`text-offset` | 各自的 `pixelOffset`，沿用现有像素偏移 | 原地更新 |
| `icon-rotate` | 顺时针角度，求值后以 `-degrees × π / 180` 写入 Billboard 的 `rotation`，默认 `0` | 原地更新 |
| `icon-aligned-axis` | `alignedAxis`，世界坐标方向 `[x, y, z]`，默认零向量 | 原地更新 |
| `text-field` | Label 的 `text`，空值或空字符串不生成 Label | 有文字的要素集合相同时原地更新，否则重建目标 bucket |
| `text-font`、`text-size`、`text-font-family` | 显式 CSS 字体优先，否则用字号和字体族组合 `font`，默认 `16px sans-serif` | 原地更新 |
| `text-scale` | Label 的 `scale`，非负倍率，默认 `1` | 原地更新 |
| `text-background-padding` | Label 的 `backgroundPadding`，像素值或 `[x, y]` | 原地更新 |

#### `paint` 管理颜色、绘制效果与相机距离控制

下表字段默认原地更新。常量校验在更新生效前执行，表达式返回值在构建和热更新时使用相同的校验和默认值。数字元组可直接写字面量。表达式中的元组常量继续使用 `["literal", [...]]`。

| `paint` 字段                                                                 | Cesium 属性或参数                                    | 取值与默认行为                                                                                            |
| ---------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `icon-distance-display-condition`、`text-distance-display-condition`         | `distanceDisplayCondition`                           | `[near, far]`，距离为米。省略时无额外显隐区间                                                             |
| `icon-scale-by-distance`、`text-scale-by-distance`                           | `scaleByDistance`                                    | `[near, nearValue, far, farValue]`，端点倍率非负                                                          |
| `icon-translucency-by-distance`、`text-translucency-by-distance`             | `translucencyByDistance`                             | 相同的四元组，透明度端点在 `[0, 1]`                                                                       |
| `icon-pixel-offset-scale-by-distance`、`text-pixel-offset-scale-by-distance` | `pixelOffsetScaleByDistance`                         | 相同的四元组，端点倍率非负                                                                                |
| `icon-eye-offset`、`text-eye-offset`                                         | `eyeOffset`                                          | 相机坐标系下的 `[x, y, z]`，默认零偏移                                                                    |
| `icon-color`、`icon-opacity`                                                 | Billboard `color`                                    | 沿用样式颜色格式，默认白色。颜色 alpha 乘以 `[0, 1]` 的透明度，默认乘以 `1`                               |
| `text-color`、`text-halo-color`、`text-halo-width` | Label `fillColor`、`outlineColor`、`outlineWidth` | 默认白色填充、黑色描边、描边宽度为零 |
| `text-background-color` | Label `backgroundColor`、`showBackground` | 省略显式开关时根据背景色推导背景显隐 |
| `text-opacity`                                                               | Label `fillColor`、`outlineColor`、`backgroundColor` | 三者各自的 alpha 乘以 `[0, 1]` 的透明度，默认乘以 `1`                                                     |
| `text-style`                                                                 | Label `style`                                        | `fill`、`outline`、`fill-and-outline`。省略时沿用原有规则，描边宽度大于零选填充加描边，否则选填充         |
| `text-show-background`                                                       | Label `showBackground`                               | 布尔值。省略时按现有背景色推导。显式开启但缺少背景色时使用 Cesium Label 默认背景色                        |

所有距离元组必须满足 `0 <= near < far`。元组各项和数值字段须为有限数。距离显隐转换为 `DistanceDisplayCondition`，三个插值字段转换为 `NearFarScalar`，偏移和轴转换为 Cesium 向量，图像区域转换为 `BoundingRectangle`。可选字段清除后从描述中显式写入对应的默认值，包括用于注销距离限制的 `undefined`。`SharedPointCollections` 只更新描述自身声明的属性，省略属性会保留旧值。

旧图标尺寸、字体优先级、锚点和像素偏移保留现有求值规则。重新求值颜色时始终用源颜色计算 alpha，颜色、透明度和现有 `config` 颜色更新都使用同一计算规则，避免连续更新反复衰减 alpha。距离透明度继续交给 Cesium 处理。

### 2. 在合并补丁前处理兼容写法

整份文档、整条规则替换和局部补丁使用相同的字段归属。局部补丁省略 `type` 时按当前图层类型识别。先规范化补丁中实际出现的字段，再与当前规则合并，最后补齐默认值、校验并比较差异。

- 对上表移入 `layout` 的图标和文字字段，继续接受原有 `paint` 写法。同一输入中两个分区提供同名字段时，沿用原有的 `paint` 优先级，选定的值只存入 `layout`。按键是否存在判断，保留 `0`、`false` 和用于清除的 `null`。跨次提交时以最新补丁为准。
- `getStyle()` 与 `getLayerStyle()` 对每个字段只导出一份。比如当前 `layout["text-size"]` 为 `16`，提交 `paint["text-size"]: 20` 后读回 `layout["text-size"]: 20`。再提交同值的 `layout` 补丁应判定为无变化。
- 旧 `paint["icon-rotation"]` 使用 Cesium 弧度。为保留旧表达式的单位，将其作为 `layout["icon-rotation"]` 扩展字段读写，求值后直接赋给 `rotation`。新写法 `layout["icon-rotate"]` 使用顺时针角度。两种键互斥，补丁提供任一键时移除旧规则中的另一键，同一次输入以 `icon-rotate` 为准。清除时恢复零旋转。
- 显隐沿用既有输入优先级，同一次输入中顶层 `visibility` 优先，单独提交的 `layout.visibility` 补丁也能覆盖当前状态。输入接受布尔值及 `visible` / `none`。运行时沿用顶层布尔值，差异只计算一次，公开样式将该值导出为 `layout.visibility`。距离条件与图层显隐、缩放级别共同生效。

### 3. 按规范路径分类，再检查瓦片状态

- `VectorTileStyleUtils.createVectorTileStyleUpdatePlan()` 比较规范化后的完整路径。差异为空时返回 `NO_OP`。混合补丁按 `REBUILD_SOURCE`、`REBUILD_BUCKET`、`IN_PLACE_APPEARANCE` 的优先级选择一次更新，统一应用完整的新规则。保留独立的颜色字段集合给 `config`，沿用已有的 `feature-state` 适用范围。
- `VectorTilePropertyProjectionUtils` 已收集两个分区的属性依赖。`VectorTileLayer.refineStyleLayerUpdatePlan()` 对解码中和建桶中的瓦片也按变更路径从两个分区取值，并按 `layout.text-field` 判断缺桶时是否需要补建。`VectorTileSymbolBucket` 用同一映射读取变更值、检查成员关系、生成描述和选择 setter。
- 对现有点对象的兼容变化，复用 `VectorTilePrimitiveBucket` 的样式版本和 `SharedPointCollections.updateTileEntries()`。分别更新 Billboard 与 Label 的描述。一次变动可能需要设置多个相关属性，例如描边宽度和推导的 Label 绘制模式。已有图标和文字数量可能不同，更新不能依赖两组对象按索引一一对应。
- 在写入任何对象前检查受影响字段的属性依赖。依赖已驻留时重算现有对象。文字内容在可确认 Label 成员不变时调用 `text` setter。发生对象增删、无法从驻留数据确认成员关系、或新表达式缺少需要的属性时，复用目标 bucket 重建路径。已构建点对象的字体更新由 Cesium 重新绑定字形。
- 图标图像资源和子区域走目标 bucket 替换。新图像和纹理准备期间，旧图标继续显示并响应拾取，新对象保持隐藏。纹理可绘制后一次切换显示与拾取。对失败、被后续版本覆盖或离屏取消的替换回收临时对象。
- 新瓦片、离屏缓存和异步替换在首次提交前核对最新样式版本。改动 `symbol-placement`、`sourceLayer`、`filter` 等结构字段时继续使用现有 source 级更新流程。

## Risks / Trade-offs

- 直接读取导出样式的调用方需要改用规范路径。尤其是显隐，读取 `layout.visibility` 时应显式判断 `"visible"`，因为 `"none"` 在 JavaScript 中也是真值。
- 字体、背景和描边宽度变更仍可能触发 Cesium 的局部字形更新。用对象身份与请求、解码、建桶计数验证更新范围，通过浏览器验证可见连续性。
- 图像替换需沿用现有 Billboard 纹理就绪检查。仅检查普通 Primitive 的就绪状态可能导致提前移除旧图标，出现空帧。

## Migration Plan

1. 同步提案、样式文档规格和热更新规格。按本设计更新字段映射、补丁合并、公开样式导出、差异分类及 bucket 求值。将 `STYLE.md` 和 Demo 示例改为规范写法。
2. 用文档往返、整条替换和局部补丁验证兼容性，覆盖同名冲突、清除、显隐、旋转单位与表达式。确认两次规范化结果一致，等值补丁返回 `NO_OP`。
3. 在固定视角同时修改 `layout.icon-size`、`layout.text-size`、`paint.text-color` 和 `paint.text-distance-display-condition`。确认图元和拾取绑定复用，source 内容版本、PBF 请求、解码和建桶计数保持稳定。
4. 分别验证文字成员变化、缺少驻留属性和延迟换图只影响目标 bucket。混合修改 `layout.symbol-placement` 与外观时验证 source 重建一次，新几何首次显示就使用最新样式。覆盖离屏、异步构建和连续提交补丁的情况。
