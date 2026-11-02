## Purpose

定义矢量瓦片 line 图层和 Buffer fill 轮廓的 BufferPolyline 渲染、更新、拾取及验证要求。

## Requirements

### Requirement: 独立线 bucket 直接构建 BufferPolyline

启用 Buffer 的 line 图层 MUST 使用独立 bucket，消费既有解码 Worker 准备的线数组和共享 feature table 构建 BufferPolylineCollection，不经过 GLB、Model 或 Cesium3DTileset。系统 SHALL 保留原有 line/fill bucket 实现文件、请求、PBF 缓存、任务调度和四叉树 coverage 算法。

#### Scenario: 同源新旧线图层并存

- **WHEN** 同一 source 的两个 line 图层分别启用和关闭 useBufferPrimitive
- **THEN** 前者构建独立 BufferPolyline bucket，后者沿用旧 instances/packed 规则，两者复用现有加载体系并保持各自配置

### Requirement: 线几何保持多片段和 Polygon 环语义

Buffer line SHALL 保留既有 LineString、多片段线、Polygon 外环及洞边界、filter、zoom、裁剪和 geometry-to-feature 映射语义。每个有效片段 MUST 至少包含两个有效且不重合的点，不同线、环或要素 SHALL NOT 被串接。集合 SHALL 按实际片段数和顶点数分配容量；无有效几何 SHALL 沿用 READY_EMPTY，不创建空集合和拾取记录。

#### Scenario: 一个 line 图层同时匹配线和面

- **WHEN** packed layer 包含匹配的多片段线和带洞 Polygon
- **THEN** 各线片段、Polygon 外环与洞边界分别绘制，每片解析到其所属 feature，不跨环连接

#### Scenario: 空几何和超出默认容量

- **WHEN** 过滤后没有有效片段，或有效片段/顶点数量超过集合默认容量
- **THEN** 前者保持 READY_EMPTY，后者按实际容量完整构建，不截断或越界

### Requirement: 轮廓保留现有瓦片边界剔除规则

BufferPolyline 轮廓 SHALL 保留现有 tileBounds 与 isTileBoundarySegment 的判定及拆段语义。完整环 SHALL 正常闭合；剔除瓦片边界段产生的片段 MUST 保持断开，不得再次首尾闭合或跨片段连接。该要求 SHALL 同时适用于 line 图层的 Polygon 边界及 Buffer fill outline。

#### Scenario: 跨瓦片的带洞面

- **WHEN** Polygon 被裁剪到相邻瓦片且配置轮廓
- **THEN** 系统绘制原有可绘轮廓和洞边界，继续剔除落在瓦片边界上的线段，不因迁移新增瓦片边框网格线

#### Scenario: 未裁剪的闭环

- **WHEN** 输入是未被边界拆断的完整外环或洞环
- **THEN** 系统正常闭合该环，不将闭合操作本身视为错误或跳过原有边界

### Requirement: 曲线高度及闭合接头保持兼容

线准备 SHALL 保留现有 arcType 的 GEODESIC、RHUMB 和 NONE 语义及高度偏移。BufferPolyline 不自动承担的曲线插值 SHALL 在准备阶段完成，非贴地稀疏长线不得仅以端点弦段替代原有曲线。clampToGround 与非零 heightOffset 的组合 SHALL 沿用当前非贴地回退。闭环接头 SHALL 无迁移新增的可见缺口或异常重叠，裁剪片段端点 SHALL 保持开放。

#### Scenario: 低层级稀疏长线

- **WHEN** 同一条低层级长线分别使用 GEODESIC、RHUMB 或 NONE
- **THEN** 新路径分别保持对应旧路径的轨迹与高度，GEODESIC/RHUMB 不因遗漏插值而变成端点弦段

#### Scenario: 锐角闭环和开放片段

- **WHEN** 绘制带锐角的完整闭环及裁剪后开放片段
- **THEN** 完整闭环接头连续，开放片段不被连接回起点，普通与贴地结果均进行实际视觉验收

### Requirement: 线准备在现有 Worker 内执行并复用

系统 SHALL 在现有解码 Worker 内执行 Buffer 线和所需轮廓的数值准备，首次加载和 replacement SHALL 使用同一契约。准备结果 MUST 使用可转移 TypedArray，包含局部三维顶点、片段偏移、几何来源和共享 feature 索引；相同实际输入、sourceLayer、贴地模式、高度、arcType 及轮廓拆段参数 SHALL 复用准备结果。颜色、宽度和 feature-state SHALL 不导致相同数值几何重复准备。主线程 SHALL 不重复进行整批坐标转换和曲线插值。

#### Scenario: 多样式共用同一几何

- **WHEN** 多个 Buffer 图层使用相同输入和几何参数，但颜色、宽度或 filter 不同
- **THEN** Worker 复用相同候选几何，各 bucket 独立筛选实例并求值材质

#### Scenario: 不需要 Buffer 线

- **WHEN** 当前解码任务仅包含旧后端、circle/symbol 或未配置 outline 的 Buffer fill
- **THEN** 系统不执行新增线准备、不分配或返回新增线准备数组，原有面准备按需保留

#### Scenario: 重建请求和转移列表

- **WHEN** 初次加载或 replacement 请求 Buffer 线，且分组共享底层 ArrayBuffer
- **THEN** 两种入口均返回完整准备结果，transfer list 和内存核算按底层 ArrayBuffer 去重

### Requirement: 主线程过滤同步重映射准备结果

Worker filter 不支持导致主线程回退时，系统 SHALL 同步筛选 Buffer 线/轮廓准备数据，并重映射原几何索引和压缩后的 feature 索引。多片段、Polygon 洞边界及 fill outline SHALL 保留对应源要素身份，不引用过滤前的错误索引。

#### Scenario: 过滤后只保留部分要素

- **WHEN** 主线程过滤移除部分线和 Polygon，随后压缩 feature table
- **THEN** 准备结果仅保留正确片段，材质、feature-state 和拾取均访问最终 feature table

### Requirement: 线面共享分帧填充和完整就绪契约

BufferPolyline 适配对象 SHALL 提供 show、ready、update、submitForFrame、isDestroyed 和 destroy。线与 Buffer 面填充 MUST 共享同一 manager 按 frameNumber 重置的每帧 4 ms 软预算，不得为 line、outline 和 fill 各分配独立完整预算。每片完整写入后 SHALL 检查预算；同帧重复 update/pick 不得重置预算。填充或必要初始化未完成时 ready MUST 为 false；需要后续工作时 SHALL requestRender。单片填充、GPU 上传和贴地打包不属于严格 4 ms 保证。

#### Scenario: 面先完成而轮廓尚未完成

- **WHEN** 新 fill bucket 的面已填完，但轮廓仍在分帧填充
- **THEN** bucket 不得接替旧覆盖或提交部分新结果，直至其所有所需对象完整就绪

#### Scenario: 静态场景中的混合填充

- **WHEN** 同一 manager 同时存在待填充的 line、fill 和 outline，且相机不动
- **THEN** 三者共用本帧预算并请求后续帧推进，不能每个对象重获完整预算或永久停在 not-ready

### Requirement: 普通与贴地线沿用实际提交集合

普通 Buffer 线 SHALL 经当前实际提交链 update 绘制。贴地线 SHALL 仅在瓦片被实际选择、图层可见且对象已就绪时，以真正的 BufferPolylineCollection 调用 scene.vectorProvider.markForFrame。隐藏预热 SHALL 仅推进资源准备，不产生绘制或贴地标记。缺少所需 provider MUST 明确报错或诊断；ready SHALL 不表示地表纹理烘焙完成。

#### Scenario: LOD 切换与隐藏恢复

- **WHEN** 贴地线由父瓦片切换到子瓦片，或图层隐藏后恢复
- **THEN** 仅实际提交的可见集合继续逐帧标记，隐藏期间停止标记，驻留对象恢复时重新提交且不无故下载或解码

#### Scenario: 非零偏移与能力缺失

- **WHEN** clampToGround 配置非零 heightOffset，或实际贴地路径缺少 vectorProvider
- **THEN** 前者使用原有非贴地高度回退，后者明确暴露失败，不伪装贴地成功

### Requirement: 线与轮廓分别求值样式及 feature-state

line SHALL 使用 line-color/line-width，fill outline SHALL 使用 fill-outline-color/fill-outline-width，默认值保持旧路径一致。两种宽度 SHALL 使用像素单位并映射到 BufferPolylineMaterial.width。系统 SHALL 保留透明实例、原地颜色/visibility 更新、hover/selected 及清除状态行为，保持集合和几何身份且不新增请求/解码；新表达式缺少驻留依赖时 SHALL 沿用既有 bucket 重建。宽度、arcType、terrain 和开关修改 SHALL 保留现有结构重建分类，不新增宽度 feature-state 支持。

#### Scenario: 独立更新透明面的轮廓

- **WHEN** 面填充保持透明，feature-state 仅改变 fill-outline-color
- **THEN** outline 按自身表达式显色并恢复，面颜色不被覆盖，不重新准备几何或下载数据

#### Scenario: 颜色与宽度修改

- **WHEN** 用户分别修改已有 line 的颜色和宽度
- **THEN** 满足驻留依赖的颜色变化原地更新，宽度变化按现有结构重建处理，首次实际显示使用最新样式

#### Scenario: 填充期间更新状态

- **WHEN** 集合部分写入时发生颜色或 feature-state 变化
- **THEN** 已写入实例正确更新，未写入实例在后续填充时读取最新颜色，不访问不存在的条目

### Requirement: 保留紧凑拾取和异步清理

Buffer 线与 outline SHALL 通过局部片段 id 解析共享 feature table，保留现有 resolvePickedFeature 的身份、属性、sourceId、sourceLayer、layerId、tile、featureIndex、sourceFeatureIndex 以及 promoteId/pickProperties 契约。allowPicking=false MUST 跳过拾取登记。旧 Worker 结果、已释放 tile 或失效 rebuild SHALL 不继续填充或覆盖当前 bucket。销毁/替换 SHALL 先注销贴地集合和拾取，再释放准备数组与部分/完整集合，准确回退计数，重复清理安全。

#### Scenario: 同一要素多个轮廓片段

- **WHEN** 拾取 Polygon 外环、洞边界、裁剪片段或同一 fill 的可见面
- **THEN** 各部分解析为同一源要素身份及对应图层，片段不重复存储完整 properties

#### Scenario: 旧任务晚到与取消

- **WHEN** Worker 返回或分帧推进前 tile 已驱逐、开关已改变或 rebuild 已失效
- **THEN** 旧任务不提交、不覆盖新 bucket，部分集合和临时缓冲释放，旧拾取不可解析

### Requirement: 线和轮廓验证反映真实工作量

系统 SHALL 扩展现有 HTML 验证与 benchmark 入口以比较 line 和含 outline 的 fill，保留现有面比较调用及结果字段。诊断 SHALL 区分 line/outline 的激活片段、顶点、字节、待填充数、Worker 准备、主线程填充 CPU、到 ready 墙钟时长及实际提交次数。比较 MUST 固定视角、样式、可见层级、缓存条件、贴地方式及源要素/片段覆盖，并记录细分差异；提交次数 SHALL 明确为逐帧累计，不等同 GPU draw calls。验证结论 SHALL 区分纯数据/接口通过与真实普通/贴地视觉、拾取和性能结果。

#### Scenario: 公平比较两个后端

- **WHEN** 同一 line 或含 outline 的 fill 分别关闭和开启 Buffer 开关测量
- **THEN** 结果核对源要素及覆盖工作量，并分别输出加载和稳定帧指标，不把轮廓遗漏、少绘或较少调度量归为性能收益

#### Scenario: 浏览器视觉验收

- **WHEN** 验证完整环、洞、裁剪轮廓、坡地、透明面可见轮廓、LOD、显隐、拾取和清缓存
- **THEN** 报告记录真实可见输出和实际操作结果，透明不可命中限制如实说明，未运行项不标记通过
