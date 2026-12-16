# 非贴地 Buffer 线面分屏设计

## Context

当前分屏规范限定 Billboard 生效，样式规范的往返场景也有相同限制。本变更同时修订这两处及热更新要求。已有 `VectorTileSplitter` 负责方向校验、枚举映射和拾取窗口选择。与跨样式层共享的 Billboard 集合不同，每个 Buffer 集合在一个瓦片内只属于一个样式图层。一个 fill 可以包含面和轮廓两个集合。

两个 Buffer 渲染器自行创建着色程序和绘制命令。实际贴地集合由 `BufferPrimitiveCollection._isRendered()` 排除，交给地表合成。当前 Demo 的分屏入口只加载圆点源，普通模式中的 `res_parent_plot-fill` 已有非贴地面和轮廓，可供示例复用。

## Goals / Non-Goals

- 方向随集合变化，位置随场景变化。避免把分屏状态写入几何、Worker 载荷、要素材质和缓存键。
- 保留线面各自的顶点输入、透明度、深度和拾取逻辑。避免干预全局命令队列、共享点集合和贴地烘焙。
- 不增加逐要素方向、任意 GLSL 注入接口、特效框架或新渲染后端。普通 Primitive 和贴地合成留待独立变更。

## Decisions

### 1. 用集合属性驱动已有 Splitter

两个集合分别提供可读写的 `splitDirection` 及同名构造选项，使用 `SplitDirection` 枚举，默认 NONE。限定在这两个类型，避免 BufferPoint 等其他集合暴露未实现的属性。每集合一个方向足以区分同源图层，逐顶点存储会增加缓冲和更新成本。

```text
layer.splitDirection --> VectorTileSplitter --> collection.splitDirection
                                                       |
                                                       v
scene.splitPosition --> czm_splitPosition       czm_splitDirection
                                |                      |
                                +--------> Splitter <--+
                                              |
                                  original fragment shader
                                              |
                                        render / pick
```

在两个 `renderBuffer*Collection` 的程序创建处用 `Splitter.modifyFragmentShader` 包装各自原始 FS 一次。可在模块级缓存包装后的源码。每次创建 DrawCommand 都用 `Splitter.addUniforms` 将当前集合绑定到该命令的 uniformMap，覆盖 blendOption 改变引起的命令重建。程序可缓存共享，读取方向的闭包必须绑定到正确集合。NONE、LEFT、RIGHT 使用同一份程序源码，不按方向设置宏或标记顶点脏区。

`czm_splitPosition` 已由 UniformState 按绘图缓冲区宽度换算。复用原生严格大于和小于比较，保留阴影分支例外。原 FS 继续处理 alpha 小于 0.005 的丢弃、Gamma 和对数深度。派生拾取程序执行原片元逻辑后输出拾取颜色。事后过滤拾取结果无法恢复被上层遮挡的目标。边界交互沿用 `pickWidth` 的单像素采样，大范围直接拾取仍可能包含两侧像素。

### 2. 在共用的登记和样式同步处应用方向

在 `VectorTileSplitter` 复用字符串到引擎枚举的映射。在 `VectorTilePrimitiveBucket.addPrimitive` 和成功应用样式的记录遍历中，限定 `buffer-line`、`buffer-fill`、`buffer-fill-outline` 三种角色，按集合实际高度模式为自绘集合写入方向，包含恢复 NONE。这样可覆盖独立线与面轮廓，避免在各自逐要素填充循环中增加逻辑。非零高度偏移沿用现有非贴地回退。

按最新完整规则同步方向，避免离屏期间最后一次补丁仅修改颜色而漏掉前一版方向。沿用原有版本、替换、就绪及可见性检查。仅当相对该桶已应用版本的全部有效差异只有方向时，跳过重建 feature-state 绑定及不必要的颜色更新，保留待处理状态和配置更新。跨版本不能确认时沿用完整同步。拖动仅改场景比例、清理失效悬浮并请求渲染。

### 3. 保留后续 Shader 扩展边界

当前两个 Buffer FS 内容相同，线的顶点阶段另有接头和扩宽处理。共享裁剪包装即可，避免为分屏合并源文件。未来普通 Primitive 可在 Appearance 的片元源上复用包装，通过 `appearance.uniforms` 提供数值，由 Primitive 转成读取函数。packed 线须保留原材质求值。

后续屏幕扫描、着色和呼吸可在裁剪通过后、最终颜色输出前组合，动态参数使用 uniform。线的 `v_st.s` 目前按顶点序号归一化，跨瓦片匀速流光需另补距离和相位。面贴图需明确投影或 UV。会改变透明度的效果还需设计渲染通道与拾取语义，本期不增加这些数据和代码。

## Risks / Trade-offs

- [全屏集合增加一次方向判断] → 以程序稳定复用为优先，验证 NONE 路径、程序身份及固定视角拖动计数，避免把裁剪等同于减少绘制调用。
- [首帧方向过期或轮廓遗漏] → 以带洞面、部分填充、离屏多次更新、异步替换和显隐恢复覆盖三个角色。
- [旧样式中已存方向开始生效] → 在样式说明和迁移章节写明影响，需保留全屏的图层显式恢复 none。
- [外部瓦片不可达] → 引擎用确定性几何测试，Demo 可用本地 MVT 验证。分别记录真实 WebGL 与未运行项。

## Migration Plan

源码和测试调整完成后，在 `Apps/Demos/LoadVectorTile/src/MIGRATION.md` 增补本变更专节。沿用原指南的目标路径约定，同时明确标注源仓库相对路径。以下仅为预计范围，最终逐项按本次实际差异填写。

| 源目录 | 预计文件或核对范围 | bdh-cesium 处理 |
| --- | --- | --- |
| `packages/engine/Source/Scene/` | `BufferPolygonCollection.js`、`BufferPolylineCollection.js`、`renderBufferPolygonCollection.js`、`renderBufferPolylineCollection.js` | 在同路径合并集合属性和命令绑定，核对目标已有 Splitter、SplitDirection 和场景 uniform |
| `Apps/Demos/LoadVectorTile/src/` | `VectorTileSplitter.js`、`VectorTilePrimitiveBucket.js` 及实际涉及的运行时文件 | 对应 `packages/engine/Source/Scene/VectorTile/`，按已有指南调整 import |
| `packages/engine/Specs/Scene/` | 实际改动的集合和渲染测试 | 列出可同步的同路径回归测试 |
| `Apps/Demos/LoadVectorTile/` 及 `test/` | 示例、文档及 Demo 测试 | 标注留在源仓库，逐文件列明 |

以实施起点和最终差异核对新增、修改、删除和重命名，包含未跟踪的新源码，排除无关改动。每项写明源目录、文件名、变更类型、用途、目标路径或留源原因。若实际改动涉及其他目录或 GLSL，逐文件补齐，并说明生成文件如何重建。未改动依赖单列核对，避免当作覆盖清单。

迁移时先合并引擎再接入图层，按目标构建流程重新生成入口和资源，验证左右拖动、方向复原、拾取和贴地回归。需快速停用时将方向改为 none。回退源码时一并撤回适配和引擎改动并重新构建。本次只提供迁移说明。
