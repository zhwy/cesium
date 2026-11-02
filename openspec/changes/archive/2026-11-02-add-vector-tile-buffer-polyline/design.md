## Context

当前 `createVectorTilePrimitiveBucket.js` 只对 `fill + useBufferPrimitive` 选择独立 BufferPolygon bucket，line 始终构建 `VectorTileLineBucket`。line bucket 同时消费 packed lines 和 polygons，后者用于绘制 Polygon 的外环和洞边界。

BufferPolygon 已通过现有解码 Worker 返回局部三维几何，在主线程共享 4 ms 软预算内分帧写入集合，并通过 Primitive 适配对象接入预热、就绪和逐帧贴地提交。它的 outline 仍由继承的旧 fill 工具构建 `Primitive/GroundPolylinePrimitive`。

`createOutlineCartesianLines()` 已在有 tileBounds 时剔除瓦片边界线段；环闭合本身不是当前网格线缺陷。`BufferPolylineCollection` 接受三维顶点，支持像素线宽、材质更新和拾取；`VectorProvider` 已登记该集合的贴地能力。普通 Buffer 线渲染器按输入顶点连接线段，首尾采用端点邻接处理，不能据此直接认定闭合拐角的视觉效果与旧路径完全一致。

当前样式更新仅将颜色和 visibility 列入原地更新，线宽、arcType、heightOffset 和 Buffer 开关均沿用结构重建。本次不扩展这套分类。

## Goals / Non-Goals

**Goals:**

- 独立 line 和启用 Buffer 的 fill outline 均使用 BufferPolyline，保留旧后端作为图层级对照与回退。
- 保留普通/贴地线、Polygon 外环和洞、成面线的既有轮廓结果、裁剪接缝处理、曲线与高度、过滤、feature-state 和拾取契约。
- 线几何在现有 Worker 准备，主线程填充与 Buffer 面共享单个 manager 的帧预算，保持旧覆盖直至新 bucket 完整就绪。
- 提供实际激活计数和可复现的线/轮廓验证，性能结论以相同工作量的浏览器测量为依据。

**Non-Goals:**

- 不引入 GLB、Model、Cesium3DTileset，不替换请求、PBF 缓存、Worker 调度、四叉树或 coverage 算法。
- 不修改旧 `VectorTileLineBucket.js`、`VectorTileFillBucket.js` 实现，不迁移 circle/symbol，不增加线型、虚线、额外宽度单位或新的 feature-state 字段。
- 不新增 outline 专用公开开关，不使未启用 Buffer 的 fill 使用新轮廓后端，不保证宽度修改可以原地更新。
- 不预设闭环存在引擎缺陷，不承诺渲染路径替换必然提升 FPS，不顺手重构现有 BufferPolygon 或引擎集合体系。

## Decisions

### 1. 保留现有开关并增加独立线 bucket

工厂按下表选择实现，`source.renderBackend` 在开关关闭时保持当前 instances/packed 行为，开关开启时优先选择对应 Buffer bucket。

| 样式类型 | 开关关闭或省略 | 开关开启 |
| --- | --- | --- |
| line | 旧 line bucket | 新 BufferPolyline bucket，消费 lines 和 Polygon 环 |
| fill | 旧 fill 及旧 outline | 现有 BufferPolygon bucket，配置的 outline 使用 BufferPolyline |
| circle/symbol | 现有路径 | 现有路径 |

新增 `VectorTileBufferPolylineBucket` 继承公共 `VectorTilePrimitiveBucket`；新增 `VectorTileBufferPolylinePrimitive` 适配集合生命周期。BufferPolygon bucket 直接使用新的线准备结果和适配器承载 outline，不创建伪造 line 样式或嵌套子 bucket。

共用几何准备、线集合及适配器，分别处理样式字段：line 使用 `line-color`、`line-width`（默认 2）；outline 使用 `fill-outline-color`、`fill-outline-width`（默认 1）。这两个宽度均写入 `BufferPolylineMaterial.width`，不使用材质的 `outlineWidth`。

替代方案是直接修改旧 line bucket，或分别复制两套 Buffer 线实现；前者使回退与对照难以隔离，后者重复几何和生命周期逻辑，均不采用。共享范围限定在两处实际消费的能力，不新增通用渲染框架。

### 2. 在既有 Worker 内准备可复用的线几何

新增 `VectorTileBufferPolylineGeometry`，参照现有面准备契约，在解码与裁剪结束后追加线准备：

```text
PBF → 既有解码 / 过滤 / 裁剪
    ├─ BufferPolygon 准备 → 面集合
    └─ BufferPolyline 准备
        ├─ line：LineString + Polygon 环
        └─ fill outline：与实际 Buffer 面匹配的清理后环
             ↓
       原有 build / warmup → 分帧填充 → 完整就绪 → 实际提交
```

返回 `bufferPolylines` 分组，包含模式参数、局部原点、Float64 三维 positions、Uint32 offsets、原始 geometry type/index 和共享 feature table 索引。一个来源几何拆成多个轮廓片段时，每片保留同一 feature 身份。成面线的 outline 仍按旧 fill 的匹配语义处理，不借此次迁移改变过滤结果。

分组按 sourceLayer、实际贴地模式、高度、arcType、几何来源/准备模式及适用的 tileBounds 去重。line 和 fill outline 只有在实际输入及几何处理完全相同时才共享准备数据；颜色、宽度和 feature-state 不进入几何键。同组多个样式可共享 TypedArray，各 bucket 保留独立的过滤、材质和拾取映射。没有配置 `fill-outline-color` 的 fill 不触发轮廓准备。

首次加载及 replacement 解码均传递线准备请求。主线程 filter 回退须同步筛选新分组，先映射原 geometry index，再压缩 feature index；内存估算、transfer list 和诊断都纳入新数组并按底层 ArrayBuffer 去重。Worker 构建继续使用现有 `build-worker.mjs`，不改变输出位置或页面资源架构。

替代方案是在主线程同步转换全部线顶点；不采用，以免大量 outline 将面准备优化省下的工作重新堆积到主线程。

### 3. 保留轮廓断开、曲线和闭环语义

沿用现有 `isTileBoundarySegment` 判定和拆段规则。未被裁剪断开的完整环正常闭合；剔除边界段后的片段保持开放，不能将每个片段重新首尾连接。Polygon 的外环和每个洞分别生成线，不能跨环相连。

Worker 的数值准备优先复用当前文件和 core 中已有实现；若现有 Demo 工具依赖 Scene 图元，则仅将两条路径都需要的数值处理放到新几何模块，不搬迁或重构旧 bucket。以旧路径结果为基准覆盖 GEODESIC、RHUMB、NONE。普通路径使用现有 PolylinePipeline 能力进行对应曲线插值和高度处理，再转换为局部三维数组；贴地准备保留对应曲线的地表轨迹，最终高度由 VectorProvider 承担。非零 heightOffset 仍按当前规则转为非贴地。贴地的 GEODESIC/RHUMB 须在 Worker 内按现有粒度加密顶点，避免稀疏长线在投影空间退化为弦；单要素加密后的顶点数设上限，超出时降低加密密度而不丢弃要素。

集合 `modelMatrix` 取瓦片局部原点平移，positions 为相对该原点的局部坐标；实现时核对贴地烘焙使用的包围体是否覆盖像素/米线宽带来的外扩。线宽求值后须为有限正数，非有限值回退到默认宽度，0 宽度的要素跳过，避免负值被贴地打包误判为“米”单位。

先用小样本比较普通与贴地闭环、锐角、洞及裁剪片段。重复首点仅代表位置闭合，闭合接头仍须验证。若用例证明确有接头缺口，在不重连裁剪片段的前提下作最小修正；只有 Demo 输入适配无法满足契约时才局部修改引擎，并增加对应测试。该项是实现验证任务，不是已确认的现有缺陷。

### 4. 线与面共享填充预算和既有覆盖切换

线与面使用同一个 manager 传入的预算对象，合计每帧 4 ms，按 frameNumber 重置，不另给线和 outline 各 4 ms。若验证发现大线集合持续占满预算而使面迟迟不就绪，再以最小方式调整推进顺序，本次不预设调度策略。沿用现有预算传递方式，不新增调度器；新适配器按实际片段/顶点容量创建集合，用 flyweight 和复用材质分帧填充。

每条适配器在完成填充与必要集合初始化后才 ready。现有 bucket 的所有 Primitive 都 ready 后，才允许 replacement/子瓦片接替旧覆盖；不改变四叉树选择算法。隐藏预热推进填充和资源准备，不能实际绘制或调用 `markForFrame`。按需渲染时继续 requestRender，版本失效或销毁后停止推进。

普通线沿用实际提交时的 update；贴地线通过 `submitForFrame()` 只对当前可见、已就绪集合调用 `scene.vectorProvider.markForFrame()`。缺少 provider 明确失败，隐藏停止标记，销毁/替换在释放缓冲前 remove。ready 不代表贴地纹理已烘焙完成。

### 5. 样式、状态、拾取保持两种角色

使用 `buffer-line` 和 `buffer-fill-outline` 角色区别属性来源，线适配器通过 getMaterial/setMaterial 更新颜色。两种 bucket 分别接入现有颜色依赖检查、applyStyle 与 feature-state 索引，不让公共旧 Primitive 属性接口直接访问 Buffer 实例。

透明实例仍保留，支持后续 hover/selected 显色。分帧期间仅更新已填入实例，未填入部分在实际填充时取最新颜色；缺少新表达式依赖仍按既有 bucket 重建机制处理。线宽、arcType、terrain 和开关变化保留当前结构重建分类。

每片采用紧凑局部 id，经 `instanceFeatureIndices` 解析共享 feature table。Polygon 的多个环和裁剪片段均保留同一业务身份；fill 与其 outline 分别可拾取但解析到同一源要素。`allowPicking=false` 跳过登记，销毁后旧拾取对象不可继续解析。透明片元是否可命中以实际渲染为准，不扩大现有契约。

### 6. 验证入口和指标按实际工作量扩展

在现有紧凑 HTML 面板中支持选择 line 或 fill，fill 的比较同时包含已配置 outline；保留现有面 benchmark 入口与结果字段，线指标采用追加方式。不得覆盖当前 `index.html` 的用户改动。

新增线 bucket/片段/顶点/字节、待填充数量、Worker 准备、主线程填充 CPU、到 ready 墙钟时长及实际提交计数。按 line/outline 角色归因，说明提交计数为逐帧累计，不能视为 GPU draw call 数。

比较固定相机、样式、zoom、可见图层、缓存条件和贴地方式，核对同一来源要素、有效片段和瓦片覆盖。Buffer 细分后顶点数可能不同，应解释差异而不是强制相等。真实视觉验收包括闭环拐角、洞、无瓦片网格线、透明面可见轮廓、LOD、隐藏/恢复及清缓存；纯数据或 mock 测试不代表浏览器通过。

## Risks / Trade-offs

- [闭环首尾邻接与旧渲染不同] → 先验证普通/贴地锐角闭环，仅在复现缺口后作局部修正。
- [裁剪片段被误闭合导致额外边线] → 使用原有边界判定，测试完整环与断开片段，明确网格线是迁移回归风险。
- [面和轮廓分别准备增加临时内存] → 按需准备、组内共享、按 ArrayBuffer 去重核算，最后消费者释放时回退计数。
- [共享预算使线面首次就绪延后] → 报告填充 CPU 和墙钟时长，保留旧覆盖并请求后续帧；单条线、首次上传及贴地打包仍不构成严格 4 ms 上限。
- [BufferPolyline 贴地与 GroundPolylinePrimitive 的视觉差异] → 验证坡地、像素宽度、相同高度和透明度下的轮廓可见性，不能只凭 markForFrame 调用宣称等价。
- [贴地集合数量翻倍，hover/selected 的 setColor 触发整瓦片重烘焙] → 5.4 中测量贴地 hover 重烘焙耗时；若不可接受，仅将该结论记入验证结果并保留关闭开关回退旧路径，不在本次引入局部烘焙机制。
- [贴地绘制顺序由 VectorProvider 决定，跨图层/fill 与 outline 的叠放可能与旧 GroundPolylinePrimitive 不同] → 验收中检查 outline 叠在 fill 之上，其余差异记录为已知边界。
- [非贴地 outline 与 BufferPolygon 同高度共面，可能深度冲突或透明排序异常] → 浏览器验证透明/不透明面上的轮廓可见性，出现问题再做最小处理。
- [内存诊断混淆不同来源] → 诊断区分 Worker 临时数组与集合缓冲；provider 投影副本仅在需要时单独记录，不纳入新增机制。
- [用户已在非 fill 图层配置 true] → 此次 line 会开始实际启用 Buffer；在 README 说明支持范围变化，关闭开关可恢复旧路径。

## Migration Plan

1. 先完成几何契约、现有行为基线和独立线实现，再接入 fill outline，保留旧 bucket 和未启用时的零额外准备行为。
2. 运行针对性数据/生命周期测试、Worker 构建、lint 和格式检查，完成 HTML 验证入口后进行浏览器验收；分别记录既有失败和未完成项。
3. 用户按图层设置 `useBufferPrimitive: true` 启用；关闭后按现有结构重建回退，移除新集合与拾取记录，不切换 source/provider 架构。
4. 仅在实现和验证完成后同步主规格并归档；本次提案只新增 change 目录内文档。

## Open Questions

- 功能范围已确认：line 与 Buffer fill outline 同时纳入，无需新增公开开关。
- 闭合接头和坡地视觉差异尚需实现阶段的实际用例验证，不能在提案阶段标记通过。
